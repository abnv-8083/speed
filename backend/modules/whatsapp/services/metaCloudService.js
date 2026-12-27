const { outboundRateLimiter } = require('../utils/rateLimiter');

const DEFAULT_GRAPH_VERSION = 'v21.0';
const TRANSIENT_META_CODES = new Set([1, 2, 4, 17, 130429, 131016, 131056, 80007]);

function getMetaConfig() {
  const graphVersion    = process.env.META_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
  const appId           = process.env.META_APP_ID || '';
  const appSecret       = process.env.META_APP_SECRET || '';
  const accessToken     = process.env.WHATSAPP_ACCESS_TOKEN || '';
  const phoneNumberId   = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
  const wabaId          = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '';
  const verifyToken     = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '';
  const coexistenceEnv  = process.env.WHATSAPP_COEXISTENCE_ENABLED !== 'false';

  const missing = [];
  if (!appSecret)     missing.push('META_APP_SECRET');
  if (!accessToken)   missing.push('WHATSAPP_ACCESS_TOKEN');
  if (!phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
  if (!verifyToken)   missing.push('WHATSAPP_WEBHOOK_VERIFY_TOKEN');

  return {
    graphVersion,
    appId,
    appSecretConfigured: Boolean(appSecret),
    tokenConfigured: Boolean(accessToken),
    phoneNumberId,
    wabaId,
    verifyTokenConfigured: Boolean(verifyToken),
    coexistenceEnabled: coexistenceEnv,
    configured: missing.length === 0,
    webhookConfigured: Boolean(appSecret && verifyToken),
    missingVars: missing,
    // Keep secrets private on the server
    _accessToken: accessToken,
    _appSecret: appSecret,
    _verifyToken: verifyToken,
  };
}

function maskId(val) {
  if (!val) return '';
  const s = String(val);
  if (s.length <= 6) return '***';
  return `${s.slice(0, 3)}***${s.slice(-4)}`;
}

function getSafePublicConfig() {
  const cfg = getMetaConfig();
  return {
    configured:              cfg.configured,
    webhook_configured:      cfg.webhookConfigured,
    graph_version:           cfg.graphVersion,
    app_id_configured:       Boolean(cfg.appId),
    app_secret_configured:   cfg.appSecretConfigured,
    access_token_configured: cfg.tokenConfigured,
    verify_token_configured: cfg.verifyTokenConfigured,
    phone_number_id_masked:  maskId(cfg.phoneNumberId),
    waba_id_masked:          maskId(cfg.wabaId),
    coexistence_enabled:     cfg.coexistenceEnabled,
    missing_env_vars:        cfg.missingVars,
  };
}

class MetaApiError extends Error {
  constructor(message, { statusCode = 500, metaCode = null, retryable = false, details = null } = {}) {
    super(message);
    this.name = 'MetaApiError';
    this.statusCode = statusCode;
    this.metaCode = metaCode;
    this.retryable = retryable;
    this.details = details;
  }
}

/**
 * Check Meta 24-hour customer service window and opt-out policy.
 */
function enforceMessagingPolicy({ contact, conversation, isTemplate = false, allowOptedOut = false }) {
  if (contact?.opt_out && !allowOptedOut) {
    throw new MetaApiError('Customer has opted out of WhatsApp messages', {
      statusCode: 403,
      metaCode: 'CUSTOMER_OPT_OUT',
      retryable: false,
    });
  }

  if (!isTemplate && conversation) {
    const expires = conversation.window_expires_at ? new Date(conversation.window_expires_at).getTime() : 0;
    if (!expires || expires <= Date.now()) {
      throw new MetaApiError(
        '24-hour customer service window has expired. Send an approved template message instead.',
        { statusCode: 400, metaCode: 'WINDOW_CLOSED', retryable: false }
      );
    }
  }
}

async function graphRequest(path, { method = 'GET', body = null, headers = {}, rawResponse = false } = {}) {
  const cfg = getMetaConfig();
  if (!cfg._accessToken) {
    throw new MetaApiError('WHATSAPP_ACCESS_TOKEN is not configured', {
      statusCode: 503,
      metaCode: 'NOT_CONFIGURED',
      retryable: false,
    });
  }

  const url = path.startsWith('http')
    ? path
    : `https://graph.facebook.com/${cfg.graphVersion}/${path.replace(/^\/+/, '')}`;

  const reqHeaders = {
    Authorization: `Bearer ${cfg._accessToken}`,
    ...headers,
  };
  let payloadBody = body;
  if (body && !(body instanceof FormData) && typeof body === 'object' && !Buffer.isBuffer(body)) {
    reqHeaders['Content-Type'] = 'application/json';
    payloadBody = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, { method, headers: reqHeaders, body: payloadBody });
  } catch (netErr) {
    throw new MetaApiError(`Network error calling Meta Graph API: ${netErr.message}`, {
      statusCode: 502,
      retryable: true,
    });
  }

  if (rawResponse) {
    if (!res.ok) {
      throw new MetaApiError(`Meta media download failed (${res.status})`, {
        statusCode: res.status,
        retryable: res.status === 429 || res.status >= 500,
      });
    }
    return res;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errObj = data?.error || {};
    const metaCode = errObj.code || null;
    const retryable = res.status === 429 || res.status >= 500 || TRANSIENT_META_CODES.has(Number(metaCode));
    throw new MetaApiError(errObj.message || `Meta Graph API error HTTP ${res.status}`, {
      statusCode: res.status,
      metaCode,
      retryable,
      details: errObj,
    });
  }
  return data;
}

async function sendRawPayload(toDigits, payload) {
  const cfg = getMetaConfig();
  if (!cfg.phoneNumberId || !cfg._accessToken) {
    throw new MetaApiError(
      'Meta WhatsApp Cloud API credentials are not configured (set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).',
      { statusCode: 503, metaCode: 'NOT_CONFIGURED', retryable: false }
    );
  }

  const rate = outboundRateLimiter.consume('wa:outbound');
  if (!rate.allowed) {
    throw new MetaApiError('Outgoing WhatsApp rate limit reached; queued for retry', {
      statusCode: 429,
      metaCode: 'RATE_LIMITED',
      retryable: true,
    });
  }

  return graphRequest(`${cfg.phoneNumberId}/messages`, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: toDigits,
      ...payload,
    },
  });
}

async function sendTextMessage(toDigits, text, { previewUrl = false, replyToWaId = '' } = {}) {
  const body = {
    type: 'text',
    text: { preview_url: previewUrl, body: text },
  };
  if (replyToWaId) body.context = { message_id: replyToWaId };
  return sendRawPayload(toDigits, body);
}

/**
 * Interactive Reply Buttons (up to 3 buttons per Meta policy)
 */
async function sendInteractiveButtons(toDigits, { headerText = '', bodyText, footerText = '', buttons = [] }) {
  const formattedButtons = buttons.slice(0, 3).map((b) => ({
    type: 'reply',
    reply: {
      id: String(b.id).slice(0, 256),
      title: String(b.title).slice(0, 20),
    },
  }));

  const interactive = {
    type: 'button',
    body: { text: bodyText },
    action: { buttons: formattedButtons },
  };
  if (headerText) interactive.header = { type: 'text', text: String(headerText).slice(0, 60) };
  if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };

  return sendRawPayload(toDigits, { type: 'interactive', interactive });
}

/**
 * Interactive List Message (up to 10 rows per Meta policy)
 */
async function sendInteractiveList(toDigits, { headerText = '', bodyText, footerText = '', buttonText = 'Select Option', sections = [] }) {
  const interactive = {
    type: 'list',
    body: { text: bodyText },
    action: {
      button: String(buttonText).slice(0, 20),
      sections: sections.slice(0, 10).map((sec) => ({
        title: String(sec.title || 'Options').slice(0, 24),
        rows: (sec.rows || []).slice(0, 10).map((r) => ({
          id: String(r.id).slice(0, 200),
          title: String(r.title).slice(0, 24),
          description: r.description ? String(r.description).slice(0, 72) : undefined,
        })),
      })),
    },
  };
  if (headerText) interactive.header = { type: 'text', text: String(headerText).slice(0, 60) };
  if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };

  return sendRawPayload(toDigits, { type: 'interactive', interactive });
}

async function sendMediaMessage(toDigits, { type, mediaId = '', link = '', caption = '', filename = '' }) {
  const mediaObj = {};
  if (mediaId) mediaObj.id = mediaId;
  else if (link) mediaObj.link = link;
  if (caption && ['image', 'document', 'video'].includes(type)) mediaObj.caption = caption;
  if (filename && type === 'document') mediaObj.filename = filename;

  return sendRawPayload(toDigits, { type, [type]: mediaObj });
}

async function sendTemplateMessage(toDigits, { templateName, languageCode = 'en', components = [] }) {
  return sendRawPayload(toDigits, {
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      components,
    },
  });
}

async function markMessageAsRead(waMessageId) {
  const cfg = getMetaConfig();
  if (!cfg.configured || !waMessageId) return null;
  return graphRequest(`${cfg.phoneNumberId}/messages`, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: waMessageId,
    },
  }).catch(() => null);
}

async function getMediaMetadata(mediaId) {
  return graphRequest(`${mediaId}`);
}

async function downloadMediaBuffer(mediaUrl) {
  const res = await graphRequest(mediaUrl, { rawResponse: true });
  const arrayBuffer = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

async function uploadMediaBuffer(buffer, { mimeType, filename = 'file' }) {
  const cfg = getMetaConfig();
  if (!cfg.phoneNumberId || !cfg._accessToken) {
    throw new MetaApiError('Meta WhatsApp credentials are not configured', {
      statusCode: 503,
      metaCode: 'NOT_CONFIGURED',
      retryable: false,
    });
  }

  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', new Blob([buffer], { type: mimeType }), filename);

  return graphRequest(`${cfg.phoneNumberId}/media`, {
    method: 'POST',
    body: form,
  });
}

async function fetchPhoneNumberProfile() {
  const cfg = getMetaConfig();
  if (!cfg.configured) return null;
  return graphRequest(
    `${cfg.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,code_verification_status,platform_type,throughput`
  );
}

async function fetchMessageTemplates() {
  const cfg = getMetaConfig();
  if (!cfg._accessToken || !cfg.wabaId) {
    throw new MetaApiError('WHATSAPP_BUSINESS_ACCOUNT_ID and WHATSAPP_ACCESS_TOKEN are required', {
      statusCode: 503,
      metaCode: 'NOT_CONFIGURED',
      retryable: false,
    });
  }
  return graphRequest(`${cfg.wabaId}/message_templates?limit=100`);
}

module.exports = {
  getMetaConfig,
  getSafePublicConfig,
  MetaApiError,
  enforceMessagingPolicy,
  sendTextMessage,
  sendInteractiveButtons,
  sendInteractiveList,
  sendMediaMessage,
  sendTemplateMessage,
  markMessageAsRead,
  getMediaMetadata,
  downloadMediaBuffer,
  uploadMediaBuffer,
  fetchPhoneNumberProfile,
  fetchMessageTemplates,
};
