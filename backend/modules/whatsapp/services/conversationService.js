const WhatsAppContact = require('../models/WhatsAppContact');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const WhatsAppSettings = require('../models/WhatsAppSettings');
const { normalizePhone } = require('../utils/phone');
const { enqueueJob } = require('../jobs/queue');
const { emitWhatsAppEvent } = require('../socket');
const { recordAuditLog } = require('./auditService');
const metaCloud = require('./metaCloudService');

const STATUS_RANK = {
  queued:   1,
  received: 1,
  sent:     2,
  delivered:3,
  read:     4,
  failed:   5,
};

const OPT_OUT_KEYWORDS = new Set(['stop', 'unsubscribe', 'optout', 'opt out', 'stop messages']);
const OPT_IN_KEYWORDS  = new Set(['start', 'subscribe', 'resume', 'unstop']);

// Extensible hooks registered by later phases (CRM customer linking, menus, AI, automation)
const hooks = {
  onContactCreatedOrInbound: null,
  onInboundMessage:          null,
};

function registerConversationHooks({ onContactCreatedOrInbound, onInboundMessage } = {}) {
  if (onContactCreatedOrInbound) hooks.onContactCreatedOrInbound = onContactCreatedOrInbound;
  if (onInboundMessage) hooks.onInboundMessage = onInboundMessage;
}

async function getSettings() {
  let settings = await WhatsAppSettings.findOne({ singleton_key: 'default' });
  if (!settings) {
    settings = await WhatsAppSettings.create({ singleton_key: 'default' });
  }
  return settings;
}

function extractMessageTextAndMedia(waMsg) {
  const type = waMsg.type || 'unknown';
  let text = '';
  let media = { fetch_status: 'none' };
  let interactive = null;

  switch (type) {
    case 'text':
      text = waMsg.text?.body || '';
      break;
    case 'image':
      text = waMsg.image?.caption || '';
      media = {
        meta_media_id: waMsg.image?.id || '',
        mime_type:     waMsg.image?.mime_type || 'image/jpeg',
        sha256:        waMsg.image?.sha256 || '',
        caption:       waMsg.image?.caption || '',
        fetch_status:  waMsg.image?.id ? 'pending' : 'none',
      };
      break;
    case 'document':
      text = waMsg.document?.caption || waMsg.document?.filename || '';
      media = {
        meta_media_id: waMsg.document?.id || '',
        mime_type:     waMsg.document?.mime_type || 'application/pdf',
        filename:      waMsg.document?.filename || 'document',
        sha256:        waMsg.document?.sha256 || '',
        caption:       waMsg.document?.caption || '',
        fetch_status:  waMsg.document?.id ? 'pending' : 'none',
      };
      break;
    case 'audio':
      text = '[Voice / Audio message]';
      media = {
        meta_media_id: waMsg.audio?.id || '',
        mime_type:     waMsg.audio?.mime_type || 'audio/ogg',
        sha256:        waMsg.audio?.sha256 || '',
        fetch_status:  waMsg.audio?.id ? 'pending' : 'none',
      };
      break;
    case 'video':
      text = waMsg.video?.caption || '[Video message]';
      media = {
        meta_media_id: waMsg.video?.id || '',
        mime_type:     waMsg.video?.mime_type || 'video/mp4',
        sha256:        waMsg.video?.sha256 || '',
        caption:       waMsg.video?.caption || '',
        fetch_status:  waMsg.video?.id ? 'pending' : 'none',
      };
      break;
    case 'interactive': {
      interactive = waMsg.interactive || null;
      if (waMsg.interactive?.type === 'button_reply') {
        text = waMsg.interactive.button_reply?.title || waMsg.interactive.button_reply?.id || '';
      } else if (waMsg.interactive?.type === 'list_reply') {
        text = waMsg.interactive.list_reply?.title || waMsg.interactive.list_reply?.id || '';
      }
      break;
    }
    case 'button':
      text = waMsg.button?.text || waMsg.button?.payload || '';
      interactive = waMsg.button || null;
      break;
    case 'location':
      text = waMsg.location?.name || waMsg.location?.address || `Location (${waMsg.location?.latitude}, ${waMsg.location?.longitude})`;
      break;
    case 'reaction':
      text = waMsg.reaction?.emoji ? `Reacted ${waMsg.reaction.emoji}` : '';
      break;
    default:
      text = `[${type}]`;
  }

  const normalizedType = [
    'text', 'image', 'document', 'audio', 'video',
    'interactive', 'template', 'button', 'location', 'reaction', 'system',
  ].includes(type) ? type : 'unknown';

  return { type: normalizedType, text, media, interactive };
}

async function upsertContactAndConversation(rawPhone, profileName = '', { inboundTimestamp = null } = {}) {
  const { digits, e164 } = normalizePhone(rawPhone);
  const waId = digits || String(rawPhone).replace(/\D/g, '');
  const now = inboundTimestamp ? new Date(inboundTimestamp) : new Date();

  let contact = await WhatsAppContact.findOne({ wa_id: waId });
  let isNewContact = false;

  if (!contact) {
    isNewContact = true;
    contact = await WhatsAppContact.create({
      wa_id: waId,
      phone_e164: e164,
      profile_name: profileName || '',
      first_seen_at: now,
      last_inbound_at: inboundTimestamp ? now : null,
    });
  } else {
    const updates = {};
    if (profileName && profileName !== contact.profile_name) updates.profile_name = profileName;
    if (inboundTimestamp) updates.last_inbound_at = now;
    if (Object.keys(updates).length > 0) {
      contact = await WhatsAppContact.findByIdAndUpdate(contact._id, { $set: updates }, { new: true });
    }
  }

  if (hooks.onContactCreatedOrInbound) {
    try {
      const linked = await hooks.onContactCreatedOrInbound(contact, { isNewContact });
      if (linked) contact = linked;
    } catch (err) {
      console.warn('CRM contact link hook warning:', err.message);
    }
  }

  // Find active/pending conversation or create one
  let conversation = await Conversation.findOne({
    contact_id: contact._id,
    status: { $in: ['active', 'pending'] },
  }).sort({ updatedAt: -1 });

  let isFirstConversation = false;
  if (!conversation) {
    const anyExisting = await Conversation.exists({ contact_id: contact._id });
    isFirstConversation = !anyExisting;
    const settings = await getSettings();
    conversation = await Conversation.create({
      contact_id:               contact._id,
      customer_id:              contact.customer_id || null,
      wa_id:                    contact.wa_id,
      status:                   'active',
      language:                 contact.language || settings.default_language || 'en',
      last_message_at:          now,
      last_customer_message_at: inboundTimestamp ? now : null,
      window_expires_at:        inboundTimestamp ? new Date(now.getTime() + 24 * 60 * 60 * 1000) : null,
    });
  } else if (contact.customer_id && !conversation.customer_id) {
    conversation.customer_id = contact.customer_id;
    await conversation.save();
  }

  return { contact, conversation, isFirstConversation };
}

/**
 * Ingest a customer inbound message from Meta webhook.
 */
async function processInboundMessage({ waMsg, profileName = '' }) {
  const waMessageId = waMsg.id;
  if (!waMessageId) return null;

  const existing = await Message.findOne({ wa_message_id: waMessageId });
  if (existing) return existing;

  const msgTime = waMsg.timestamp ? new Date(Number(waMsg.timestamp) * 1000) : new Date();
  const { contact, conversation, isFirstConversation } = await upsertContactAndConversation(
    waMsg.from,
    profileName,
    { inboundTimestamp: msgTime }
  );

  const { type, text, media, interactive } = extractMessageTextAndMedia(waMsg);

  const msgDoc = await Message.create({
    conversation_id:       conversation._id,
    contact_id:            contact._id,
    wa_message_id:         waMessageId,
    direction:             'inbound',
    source:                'customer',
    sender_name:           contact.profile_name || contact.phone_e164 || contact.wa_id,
    type,
    text,
    media,
    interactive,
    context_wa_message_id: waMsg.context?.id || '',
    status:                'received',
    status_timestamps:     { queued_at: msgTime },
  });

  const windowExpiresAt = new Date(msgTime.getTime() + 24 * 60 * 60 * 1000);
  const convUpdates = {
    status:                   conversation.status === 'resolved' ? 'active' : conversation.status,
    last_message_at:          msgTime,
    last_message_preview:     (text || `[${type}]`).slice(0, 140),
    last_message_direction:   'inbound',
    last_customer_message_at: msgTime,
    window_expires_at:        windowExpiresAt,
  };

  const updatedConv = await Conversation.findByIdAndUpdate(
    conversation._id,
    { $set: convUpdates, $inc: { unread_count: 1 } },
    { new: true }
  ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');

  emitWhatsAppEvent('message:new', {
    message:      msgDoc.toJSON(),
    conversation: updatedConv ? updatedConv.toJSON() : conversation.toJSON(),
  }, conversation._id.toString());

  emitWhatsAppEvent('conversation:updated', updatedConv ? updatedConv.toJSON() : conversation.toJSON());

  // Enqueue media download if attached
  if (media.meta_media_id) {
    await enqueueJob('fetch_inbound_media', {
      messageId:      msgDoc._id.toString(),
      metaMediaId:    media.meta_media_id,
      conversationId: conversation._id.toString(),
      filename:       media.filename,
      mimeType:       media.mime_type,
    });
  }

  // Handle STOP / START consent keywords immediately
  const normalizedText = (text || '').trim().toLowerCase();
  if (OPT_OUT_KEYWORDS.has(normalizedText)) {
    await WhatsAppContact.findByIdAndUpdate(contact._id, {
      $set: { opt_out: true, opt_out_at: new Date(), opt_out_reason: `Keyword: ${text}` },
    });
    await recordAuditLog({
      actorName: contact.profile_name || contact.wa_id,
      actorType: 'webhook',
      action: 'whatsapp.contact.opt_out',
      resourceType: 'WhatsAppContact',
      resourceId: contact._id,
      details: { wa_id: contact.wa_id, keyword: text },
    });
    return msgDoc;
  }

  if (contact.opt_out && OPT_IN_KEYWORDS.has(normalizedText)) {
    await WhatsAppContact.findByIdAndUpdate(contact._id, {
      $set: { opt_out: false, opt_out_at: null, opt_out_reason: '' },
    });
    await recordAuditLog({
      actorName: contact.profile_name || contact.wa_id,
      actorType: 'webhook',
      action: 'whatsapp.contact.opt_in',
      resourceType: 'WhatsAppContact',
      resourceId: contact._id,
      details: { wa_id: contact.wa_id, keyword: text },
    });
  }

  // Mark read on Meta Cloud API (non-blocking)
  metaCloud.markMessageAsRead(waMessageId);

  // Trigger automated assistant / CRM / AI hooks (registered in Phases 4-7)
  if (hooks.onInboundMessage && !contact.opt_out) {
    try {
      await hooks.onInboundMessage({
        message: msgDoc,
        conversation: updatedConv || conversation,
        contact,
        isFirstConversation,
      });
    } catch (err) {
      console.warn('Inbound message automation hook warning:', err.message);
    }
  }

  return msgDoc;
}

/**
 * Ingest coexistence echo messages sent directly from the WhatsApp Business App
 * when the phone number runs in WhatsApp Business App + Cloud API Coexistence mode.
 */
async function processBusinessAppEcho({ echoMsg }) {
  const settings = await getSettings();
  if (!settings.coexistence_enabled) return null;

  const waMessageId = echoMsg.id;
  if (!waMessageId) return null;
  const existing = await Message.findOne({ wa_message_id: waMessageId });
  if (existing) return existing;

  const toNumber = echoMsg.to || echoMsg.recipient_id || echoMsg.from;
  if (!toNumber) return null;

  const msgTime = echoMsg.timestamp ? new Date(Number(echoMsg.timestamp) * 1000) : new Date();
  const { contact, conversation } = await upsertContactAndConversation(toNumber, '');
  const { type, text, media, interactive } = extractMessageTextAndMedia(echoMsg);

  const msgDoc = await Message.create({
    conversation_id: conversation._id,
    contact_id:      contact._id,
    wa_message_id:   waMessageId,
    direction:       'outbound',
    source:          'whatsapp_business_app',
    sender_name:     'WhatsApp Business App',
    type,
    text,
    media,
    interactive,
    status:          'sent',
    status_timestamps: { sent_at: msgTime },
  });

  const updatedConv = await Conversation.findByIdAndUpdate(
    conversation._id,
    {
      $set: {
        last_message_at:        msgTime,
        last_message_preview:   (text || `[${type}]`).slice(0, 140),
        last_message_direction: 'outbound',
      },
    },
    { new: true }
  ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');

  emitWhatsAppEvent('message:new', {
    message: msgDoc.toJSON(),
    conversation: updatedConv ? updatedConv.toJSON() : conversation.toJSON(),
  }, conversation._id.toString());

  if (media.meta_media_id) {
    await enqueueJob('fetch_inbound_media', {
      messageId:      msgDoc._id.toString(),
      metaMediaId:    media.meta_media_id,
      conversationId: conversation._id.toString(),
      filename:       media.filename,
      mimeType:       media.mime_type,
    });
  }

  return msgDoc;
}

/**
 * Update message delivery/read/failed status monotonically from Meta webhook status callback.
 */
async function processStatusUpdate(statusObj) {
  const waMessageId = statusObj.id;
  const newStatus = statusObj.status;
  if (!waMessageId || !newStatus) return null;

  const msg = await Message.findOne({ wa_message_id: waMessageId });
  if (!msg) return null;

  const currentRank = STATUS_RANK[msg.status] || 0;
  const nextRank = STATUS_RANK[newStatus] || 0;
  const ts = statusObj.timestamp ? new Date(Number(statusObj.timestamp) * 1000) : new Date();

  const updateSet = {};
  if (nextRank >= currentRank || newStatus === 'failed') {
    updateSet.status = newStatus;
  }

  if (newStatus === 'sent')      updateSet['status_timestamps.sent_at'] = ts;
  if (newStatus === 'delivered') updateSet['status_timestamps.delivered_at'] = ts;
  if (newStatus === 'read')      updateSet['status_timestamps.read_at'] = ts;
  if (newStatus === 'failed') {
    updateSet['status_timestamps.failed_at'] = ts;
    const firstErr = Array.isArray(statusObj.errors) ? statusObj.errors[0] : null;
    updateSet.error = {
      code:    firstErr?.code ? String(firstErr.code) : '',
      message: firstErr?.title || firstErr?.message || 'Delivery failed',
      details: statusObj.errors || null,
    };
  }

  const updated = await Message.findByIdAndUpdate(msg._id, { $set: updateSet }, { new: true });
  if (updated) {
    emitWhatsAppEvent('message:status', {
      message_id:        updated._id.toString(),
      wa_message_id:     updated.wa_message_id,
      conversation_id:   updated.conversation_id.toString(),
      status:            updated.status,
      status_timestamps: updated.status_timestamps,
      error:             updated.error,
    }, updated.conversation_id.toString());
  }
  return updated;
}

module.exports = {
  registerConversationHooks,
  getSettings,
  upsertContactAndConversation,
  processInboundMessage,
  processBusinessAppEcho,
  processStatusUpdate,
};
