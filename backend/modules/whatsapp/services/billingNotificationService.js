const Invoice = require('../../../models/Invoice');
const InvoiceItem = require('../../../models/InvoiceItem');
const Customer = require('../../../models/Customer');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const WhatsAppContact = require('../models/WhatsAppContact');
const WhatsAppSettings = require('../models/WhatsAppSettings');
const MessageTemplate = require('../models/MessageTemplate');
const metaCloud = require('./metaCloudService');
const { upsertContactAndConversation } = require('./conversationService');
const { renderTemplateText, ensureDefaultMessageTemplates } = require('./templateSeedService');
const { phoneLookupVariants } = require('../utils/phone');
const { generateSecureToken } = require('../utils/crypto');
const { emitWhatsAppEvent } = require('../socket');
const { recordAuditLog } = require('./auditService');

// Optional Phase 7 automation trigger hook
let automationHook = null;
function setBillingAutomationHook(fn) {
  automationHook = fn;
}

function buildSecureInvoiceUrl(invoice) {
  const frontendBase = (process.env.PUBLIC_FRONTEND_URL || process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');
  return `${frontendBase}/receipt/${invoice.secure_token}`;
}

async function resolveCustomerPhoneForInvoice(invoice) {
  if (invoice.customer_phone) return invoice.customer_phone;
  if (invoice.customer_id) {
    const cust = await Customer.findById(invoice.customer_id).lean();
    if (cust?.phone) return cust.phone;
  }
  if (invoice.customer_name && !['walk-in customer', 'quick bill'].includes(invoice.customer_name.toLowerCase())) {
    const escaped = invoice.customer_name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cust = await Customer.findOne({ name: new RegExp(`^${escaped}$`, 'i') }).lean();
    if (cust?.phone) return cust.phone;
  }
  return '';
}

async function sendPolicySafeNotification({ phone, customerName = '', templateKey, vars, source = 'automation', actorName = 'Billing Automation' }) {
  if (!phone) return { sent: false, status: 'skipped_no_phone', note: 'No customer phone available' };

  await ensureDefaultMessageTemplates();
  const tpl = await MessageTemplate.findOne({ key: templateKey, is_active: true }).lean();
  const { contact, conversation } = await upsertContactAndConversation(phone, customerName);

  if (contact.opt_out) {
    return { sent: false, status: 'skipped_opt_out', note: 'Customer opted out of WhatsApp' };
  }

  const lang = conversation.language || contact.language || 'en';
  const rawBody = (lang === 'ml' && tpl?.body_ml) ? tpl.body_ml : (tpl?.body_en || '');
  const text = renderTemplateText(rawBody, vars);

  const cfg = metaCloud.getSafePublicConfig();
  if (!cfg.configured) {
    return { sent: false, status: 'skipped_not_configured', note: 'Meta WhatsApp Cloud API credentials not configured' };
  }

  const windowOpen = Boolean(conversation.window_expires_at && new Date(conversation.window_expires_at).getTime() > Date.now());
  let metaResp = null;
  let sendType = 'text';

  if (windowOpen) {
    metaResp = await metaCloud.sendTextMessage(contact.wa_id, text, { previewUrl: true });
  } else if (tpl?.meta_template_name) {
    sendType = 'template';
    metaResp = await metaCloud.sendTemplateMessage(contact.wa_id, {
      templateName: tpl.meta_template_name,
      languageCode: tpl.meta_language || 'en_US',
    });
  } else {
    return {
      sent: false,
      status: 'skipped_window_closed',
      note: '24h customer service window closed and no Meta approved template mapped',
    };
  }

  const now = new Date();
  const waMsgId = metaResp?.messages?.[0]?.id || undefined;
  const msgDoc = await Message.create({
    conversation_id: conversation._id,
    contact_id:      contact._id,
    wa_message_id:   waMsgId,
    direction:       'outbound',
    source,
    sender_name:     actorName,
    type:            sendType,
    text,
    status:          'sent',
    status_timestamps: { queued_at: now, sent_at: now },
  });

  await WhatsAppContact.findByIdAndUpdate(contact._id, { $set: { last_outbound_at: now } });
  const updatedConv = await Conversation.findByIdAndUpdate(
    conversation._id,
    {
      $set: {
        last_message_at:        now,
        last_message_preview:   text.slice(0, 140),
        last_message_direction: 'outbound',
      },
    },
    { new: true }
  ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');

  emitWhatsAppEvent('message:new', {
    message: msgDoc.toJSON(),
    conversation: updatedConv ? updatedConv.toJSON() : conversation.toJSON(),
  }, conversation._id.toString());

  return { sent: true, status: 'sent', message_id: waMsgId || msgDoc._id.toString(), note: 'Sent via Meta Cloud API' };
}

async function getInvoiceItemsSummary(invoiceId) {
  const items = await InvoiceItem.find({ invoice_id: invoiceId }).populate('product_id', 'name').lean();
  if (!items.length) return 'Speedatnet Services';
  return items.map((i) => `${i.product_id?.name || 'Item'} ×${i.quantity}`).join(', ');
}

async function notifyInvoiceGenerated(invoiceId, { overridePhone = '', manual = false } = {}) {
  const settings = await WhatsAppSettings.findOne({ singleton_key: 'default' }).lean();
  if (!manual && settings && settings.auto_send_invoice === false) {
    return { sent: false, status: 'disabled', note: 'Auto invoice notification disabled' };
  }

  let invoice = await Invoice.findById(invoiceId);
  if (!invoice) return { sent: false, status: 'not_found' };

  if (!invoice.secure_token) {
    invoice.secure_token = generateSecureToken(20);
    await invoice.save();
  }

  const phone = overridePhone || await resolveCustomerPhoneForInvoice(invoice);
  const invNumber = invoice.invoice_number || `INV-${String(invoice._id).slice(-6).toUpperCase()}`;
  const serviceSummary = await getInvoiceItemsSummary(invoice._id);
  const link = buildSecureInvoiceUrl(invoice);

  let outcome;
  try {
    outcome = await sendPolicySafeNotification({
      phone,
      customerName: invoice.customer_name,
      templateKey: 'billing:invoice_generated',
      vars: {
        customer_name:  invoice.customer_name || 'Customer',
        invoice_number: invNumber,
        service_name:   serviceSummary,
        amount:         Number(invoice.total_amount || 0).toFixed(2),
        invoice_link:   link,
      },
    });
  } catch (err) {
    outcome = { sent: false, status: 'failed', note: err.message };
  }

  await Invoice.findByIdAndUpdate(invoice._id, {
    $set: outcome.sent ? { whatsapp_invoice_sent_at: new Date(), ...(phone ? { customer_phone: phone } : {}) } : {},
    $push: {
      notification_history: {
        type:       'invoice_generated',
        channel:    'whatsapp',
        status:     outcome.status,
        message_id: outcome.message_id || '',
        note:       outcome.note || '',
        sent_at:    new Date(),
      },
    },
  });

  if (automationHook) {
    automationHook('invoice_generated', { invoice, phone, outcome }).catch(() => {});
  }

  return outcome;
}

async function notifyPaymentVerified(invoiceId, { actor = null, overridePhone = '' } = {}) {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) return { sent: false, status: 'not_found' };

  const phone = overridePhone || await resolveCustomerPhoneForInvoice(invoice);
  const invNumber = invoice.invoice_number || `INV-${String(invoice._id).slice(-6).toUpperCase()}`;
  const serviceSummary = await getInvoiceItemsSummary(invoice._id);
  const link = buildSecureInvoiceUrl(invoice);

  let outcome;
  try {
    outcome = await sendPolicySafeNotification({
      phone,
      customerName: invoice.customer_name,
      templateKey: 'billing:payment_verified',
      vars: {
        customer_name:  invoice.customer_name || 'Customer',
        invoice_number: invNumber,
        service_name:   serviceSummary,
        amount:         Number(invoice.total_amount || 0).toFixed(2),
        invoice_link:   link,
      },
      actorName: actor?.name || 'Billing Verification',
    });
  } catch (err) {
    outcome = { sent: false, status: 'failed', note: err.message };
  }

  await Invoice.findByIdAndUpdate(invoice._id, {
    $set: outcome.sent ? { whatsapp_payment_sent_at: new Date() } : {},
    $push: {
      notification_history: {
        type:       'payment_verified',
        channel:    'whatsapp',
        status:     outcome.status,
        message_id: outcome.message_id || '',
        note:       outcome.note || '',
        sent_at:    new Date(),
      },
    },
  });

  await recordAuditLog({
    actorId:      actor?.id || null,
    actorName:    actor?.name || 'Staff',
    actorType:    'user',
    action:       'billing.payment.verified',
    resourceType: 'Invoice',
    resourceId:   invoice._id,
    details:      { invoice_number: invNumber, amount: invoice.total_amount, whatsapp_status: outcome.status },
  });

  if (automationHook) {
    automationHook('payment_verified', { invoice, phone, outcome }).catch(() => {});
  }

  return outcome;
}

module.exports = {
  setBillingAutomationHook,
  sendPolicySafeNotification,
  notifyInvoiceGenerated,
  notifyPaymentVerified,
  buildSecureInvoiceUrl,
};
