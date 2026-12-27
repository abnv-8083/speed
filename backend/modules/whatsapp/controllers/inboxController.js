const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const WhatsAppContact = require('../models/WhatsAppContact');
const Customer = require('../../../models/Customer');
const Work = require('../../../models/Work');
const Invoice = require('../../../models/Invoice');
const metaCloud = require('../services/metaCloudService');
const mediaService = require('../services/mediaService');
const { upsertContactAndConversation } = require('../services/conversationService');
const { recordAuditLog } = require('../services/auditService');
const { enqueueJob } = require('../jobs/queue');
const { emitWhatsAppEvent } = require('../socket');
const { triggerAutomation } = require('../services/automationEngineService');

const POPULATE_CONV_FIELDS = [
  { path: 'contact_id', select: 'wa_id phone_e164 profile_name language labels opt_out opt_out_at customer_id' },
  { path: 'customer_id', select: 'name phone email address dob' },
  { path: 'assigned_to', select: 'name email role' },
];

function serializeMessage(msgDoc) {
  const obj = msgDoc.toJSON ? msgDoc.toJSON() : { ...msgDoc };
  if (obj.media && (obj.media.has_inline_data || obj.media.meta_media_id) && !obj.media.url) {
    obj.media = {
      ...obj.media,
      secure_proxy_url: `/api/whatsapp/media/${obj.id || obj._id}`,
    };
  }
  return obj;
}

/**
 * GET /api/whatsapp/conversations
 * Query: status, search, label, assigned_to, limit
 */
exports.listConversations = async (req, res, next) => {
  try {
    const { status, search, label, assigned_to } = req.query;
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 100);

    const filter = {};
    if (status && ['active', 'pending', 'resolved'].includes(status)) {
      filter.status = status;
    }
    if (assigned_to === 'unassigned') {
      filter.assigned_to = null;
    } else if (assigned_to === 'me' && req.user?.id) {
      filter.assigned_to = req.user.id;
    } else if (assigned_to && assigned_to !== 'all') {
      filter.assigned_to = assigned_to;
    }
    if (label) {
      filter.labels = label;
    }

    let conversations = await Conversation.find(filter)
      .populate(POPULATE_CONV_FIELDS)
      .sort({ last_message_at: -1, updatedAt: -1 })
      .limit(limit);

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      conversations = conversations.filter((c) => {
        const contactName = (c.contact_id?.profile_name || '').toLowerCase();
        const custName = (c.customer_id?.name || '').toLowerCase();
        const phone = (c.contact_id?.phone_e164 || c.wa_id || '').toLowerCase();
        const preview = (c.last_message_preview || '').toLowerCase();
        const labelsStr = (c.labels || []).join(' ').toLowerCase();
        return (
          contactName.includes(q) ||
          custName.includes(q) ||
          phone.includes(q) ||
          preview.includes(q) ||
          labelsStr.includes(q)
        );
      });
    }

    res.json(conversations);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/whatsapp/conversations/:id
 */
exports.getConversation = async (req, res, next) => {
  try {
    const conv = await Conversation.findById(req.params.id).populate(POPULATE_CONV_FIELDS);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    let works = [];
    let invoices = [];
    if (conv.customer_id) {
      const custId = conv.customer_id._id || conv.customer_id;
      const custName = conv.customer_id.name || '';
      [works, invoices] = await Promise.all([
        Work.find({ customer_id: custId }).sort({ createdAt: -1 }).limit(10).lean(),
        Invoice.find({
          $or: [
            { customer_id: custId },
            ...(custName ? [{ customer_name: new RegExp(`^${custName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }] : []),
          ],
        }).sort({ createdAt: -1 }).limit(10).lean(),
      ]);
    }

    res.json({
      conversation: conv.toJSON(),
      works,
      invoices,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/whatsapp/conversations/:id/messages
 */
exports.getMessages = async (req, res, next) => {
  try {
    const limit = Math.min(200, parseInt(req.query.limit, 10) || 100);
    const messages = await Message.find({ conversation_id: req.params.id })
      .sort({ createdAt: -1 })
      .limit(limit);

    // Return oldest -> newest for chat display
    const ordered = messages.reverse().map(serializeMessage);
    res.json(ordered);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/whatsapp/conversations/start
 * Open or create a conversation for a phone number or customer ID.
 */
exports.startConversation = async (req, res, next) => {
  try {
    let { phone, name = '', customer_id = null } = req.body;
    if (customer_id && !phone) {
      const customer = await Customer.findById(customer_id);
      if (!customer) return res.status(404).json({ error: 'Customer not found' });
      phone = customer.phone;
      name = customer.name;
    }

    if (!phone || !String(phone).trim()) {
      return res.status(400).json({ error: 'Phone number or customer_id is required' });
    }

    const { contact, conversation } = await upsertContactAndConversation(phone, name);
    if (customer_id && !contact.customer_id) {
      await WhatsAppContact.findByIdAndUpdate(contact._id, { $set: { customer_id } });
      await Conversation.findByIdAndUpdate(conversation._id, { $set: { customer_id } });
    }

    const populated = await Conversation.findById(conversation._id).populate(POPULATE_CONV_FIELDS);
    emitWhatsAppEvent('conversation:updated', populated.toJSON());
    res.status(201).json(populated);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/whatsapp/conversations/:id/read
 */
exports.markConversationRead = async (req, res, next) => {
  try {
    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $set: { unread_count: 0 } },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);

    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    emitWhatsAppEvent('conversation:updated', conv.toJSON(), conv._id.toString());
    res.json(conv);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/whatsapp/conversations/:id/messages
 * Send a text, image, document, or approved template message from the CRM Live Inbox.
 */
exports.sendMessage = async (req, res, next) => {
  try {
    const {
      type = 'text',
      text = '',
      caption = '',
      dataUrl = '',
      mimeType = '',
      filename = '',
      templateName = '',
      languageCode = 'en',
      components = [],
      replyToWaId = '',
    } = req.body;

    const conv = await Conversation.findById(req.params.id).populate('contact_id');
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const contact = conv.contact_id;
    if (!contact) return res.status(404).json({ error: 'WhatsApp contact not found' });

    const isTemplate = type === 'template';
    metaCloud.enforceMessagingPolicy({ contact, conversation: conv, isTemplate });

    if (type === 'text' && !text.trim()) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    if (isTemplate && !templateName) {
      return res.status(400).json({ error: 'Template name is required' });
    }
    if (['image', 'document'].includes(type) && !dataUrl) {
      return res.status(400).json({ error: 'File dataUrl is required for media messages' });
    }

    let preparedMedia = null;
    if (['image', 'document'].includes(type)) {
      preparedMedia = await mediaService.prepareOutboundMedia({
        dataUrl,
        mimeType,
        filename,
        conversationId: conv._id.toString(),
      });
    }

    let metaResp = null;
    let status = 'sent';
    let sendError = null;
    let queuedForRetry = false;

    try {
      if (type === 'text') {
        metaResp = await metaCloud.sendTextMessage(contact.wa_id, text.trim(), { replyToWaId });
      } else if (isTemplate) {
        metaResp = await metaCloud.sendTemplateMessage(contact.wa_id, {
          templateName,
          languageCode,
          components,
        });
      } else if (type === 'image' || type === 'document') {
        metaResp = await metaCloud.sendMediaMessage(contact.wa_id, {
          type,
          mediaId: preparedMedia.metaMediaId,
          caption: caption || text,
          filename: filename || 'document',
        });
      } else {
        return res.status(400).json({ error: `Unsupported outbound type: ${type}` });
      }
    } catch (err) {
      if (err.retryable) {
        status = 'queued';
        queuedForRetry = true;
        sendError = { code: String(err.metaCode || ''), message: err.message };
      } else {
        return res.status(err.statusCode || 502).json({
          error: err.message,
          meta_code: err.metaCode || null,
        });
      }
    }

    const waMessageId = metaResp?.messages?.[0]?.id || undefined;
    const now = new Date();

    const msgDoc = await Message.create({
      conversation_id: conv._id,
      contact_id:      contact._id,
      wa_message_id:   waMessageId,
      direction:       'outbound',
      source:          'crm_staff',
      sender_id:       req.user.id,
      sender_name:     req.user.name || 'Staff',
      type,
      text:            isTemplate ? `[Template: ${templateName}]` : (text || caption || filename),
      media: preparedMedia
        ? {
            meta_media_id: preparedMedia.metaMediaId,
            mime_type:     preparedMedia.mimeType,
            filename:      filename || 'attachment',
            size:          preparedMedia.size,
            url:           preparedMedia.url,
            data:          preparedMedia.dataUri,
            caption:       caption || '',
            fetch_status:  'ready',
          }
        : { fetch_status: 'none' },
      template: isTemplate ? { name: templateName, language: languageCode, components } : undefined,
      context_wa_message_id: replyToWaId || '',
      status,
      status_timestamps: {
        queued_at: now,
        sent_at: status === 'sent' ? now : null,
      },
      error: sendError || undefined,
    });

    if (queuedForRetry) {
      await enqueueJob('send_outbound_message', {
        messageId: msgDoc._id.toString(),
        toDigits: contact.wa_id,
        type,
        text: text.trim(),
        caption,
        filename,
        metaMediaId: preparedMedia?.metaMediaId || '',
        templateName,
        languageCode,
        components,
      });
    }

    await WhatsAppContact.findByIdAndUpdate(contact._id, { $set: { last_outbound_at: now } });

    const previewText = isTemplate
      ? `Template: ${templateName}`
      : (text || caption || filename || `[${type}]`);

    const updatedConv = await Conversation.findByIdAndUpdate(
      conv._id,
      {
        $set: {
          last_message_at: now,
          last_message_preview: previewText.slice(0, 140),
          last_message_direction: 'outbound',
          unread_count: 0,
        },
      },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);

    const serializedMsg = serializeMessage(msgDoc);
    emitWhatsAppEvent('message:new', {
      message: serializedMsg,
      conversation: updatedConv.toJSON(),
    }, conv._id.toString());
    emitWhatsAppEvent('conversation:updated', updatedConv.toJSON());

    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.message.sent',
      resourceType: 'WhatsAppMessage',
      resourceId:   msgDoc._id,
      details:      { conversation_id: conv._id, type, status },
      ip:           req.ip,
    });

    res.status(201).json(serializedMsg);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message, meta_code: err.metaCode || null });
    }
    next(err);
  }
};

/**
 * PATCH /api/whatsapp/conversations/:id/assign
 */
exports.assignConversation = async (req, res, next) => {
  try {
    const { assigned_to = null } = req.body;
    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $set: { assigned_to: assigned_to || null } },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);

    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    emitWhatsAppEvent('conversation:updated', conv.toJSON(), conv._id.toString());
    if (assigned_to) {
      triggerAutomation('conversation_assigned', {
        conversation: conv,
        contact: conv.contact_id,
        customer: conv.customer_id,
      }).catch(() => {});
    }
    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.conversation.assigned',
      resourceType: 'WhatsAppConversation',
      resourceId:   conv._id,
      details:      { assigned_to },
      ip:           req.ip,
    });

    res.json(conv);
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/whatsapp/conversations/:id/status
 */
exports.updateStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['active', 'pending', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status value' });
    }

    const updates = { status };
    if (status === 'resolved') {
      updates.resolved_at = new Date();
      updates.resolved_by = req.user.id;
      updates.unread_count = 0;
    } else {
      updates.resolved_at = null;
      updates.resolved_by = null;
    }

    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);

    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    emitWhatsAppEvent('conversation:updated', conv.toJSON(), conv._id.toString());
    if (assigned_to) {
      triggerAutomation('conversation_assigned', {
        conversation: conv,
        contact: conv.contact_id,
        customer: conv.customer_id,
      }).catch(() => {});
    }
    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.conversation.status_updated',
      resourceType: 'WhatsAppConversation',
      resourceId:   conv._id,
      details:      { status },
      ip:           req.ip,
    });

    res.json(conv);
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/whatsapp/conversations/:id/labels
 */
exports.updateLabels = async (req, res, next) => {
  try {
    const labels = Array.isArray(req.body.labels)
      ? [...new Set(req.body.labels.map(l => String(l).trim()).filter(Boolean))]
      : [];

    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $set: { labels } },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);

    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    if (conv.contact_id) {
      await WhatsAppContact.findByIdAndUpdate(conv.contact_id._id || conv.contact_id, { $set: { labels } });
    }

    emitWhatsAppEvent('conversation:updated', conv.toJSON(), conv._id.toString());
    res.json(conv);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/whatsapp/conversations/:id/notes
 */
exports.addNote = async (req, res, next) => {
  try {
    const text = (req.body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Note text is required' });

    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      {
        $push: {
          notes: {
            author_id:   req.user.id,
            author_name: req.user.name || 'Staff',
            text,
            created_at:  new Date(),
          },
        },
      },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);

    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    emitWhatsAppEvent('conversation:updated', conv.toJSON(), conv._id.toString());
    res.status(201).json(conv);
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/whatsapp/conversations/:id/notes/:noteId
 */
exports.deleteNote = async (req, res, next) => {
  try {
    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $pull: { notes: { _id: req.params.noteId } } },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);

    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    emitWhatsAppEvent('conversation:updated', conv.toJSON(), conv._id.toString());
    res.json(conv);
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/whatsapp/contacts/:id/opt-out
 */
exports.toggleOptOut = async (req, res, next) => {
  try {
    const optOut = Boolean(req.body.opt_out);
    const contact = await WhatsAppContact.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          opt_out: optOut,
          opt_out_at: optOut ? new Date() : null,
          opt_out_reason: optOut ? (req.body.reason || `Updated by ${req.user.name}`) : '',
        },
      },
      { new: true }
    );
    if (!contact) return res.status(404).json({ error: 'Contact not found' });

    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       optOut ? 'whatsapp.contact.opt_out' : 'whatsapp.contact.opt_in',
      resourceType: 'WhatsAppContact',
      resourceId:   contact._id,
      details:      { wa_id: contact.wa_id },
      ip:           req.ip,
    });

    const convs = await Conversation.find({ contact_id: contact._id }).populate(POPULATE_CONV_FIELDS);
    convs.forEach((c) => emitWhatsAppEvent('conversation:updated', c.toJSON(), c._id.toString()));

    res.json(contact);
  } catch (err) {
    next(err);
  }
};

/**
 * PATCH /api/whatsapp/conversations/:id/ai-toggle
 */
exports.toggleConversationAI = async (req, res, next) => {
  try {
    const { ai_enabled, human_handoff } = req.body;
    const updates = {};
    if (ai_enabled !== undefined) updates.ai_enabled = Boolean(ai_enabled);
    if (human_handoff !== undefined) updates.human_handoff = Boolean(human_handoff);

    const conv = await Conversation.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true }
    ).populate(POPULATE_CONV_FIELDS);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    emitWhatsAppEvent('conversation:updated', conv.toJSON(), conv._id.toString());
    res.json(conv);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/whatsapp/media/:messageId
 * Protected media proxy for CRM staff viewing inbound/outbound WhatsApp media.
 */
exports.getProtectedMedia = async (req, res, next) => {
  try {
    const msg = await Message.findById(req.params.messageId).lean();
    if (!msg || !msg.media) return res.status(404).json({ error: 'Media not found' });

    if (msg.media.url) {
      return res.redirect(msg.media.url);
    }

    if (msg.media.data && msg.media.data.startsWith('data:')) {
      const match = msg.media.data.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        const mime = match[1];
        const buf = Buffer.from(match[2], 'base64');
        res.set('Content-Type', mime);
        res.set('Cache-Control', 'private, max-age=3600');
        if (msg.media.filename) {
          res.set('Content-Disposition', `inline; filename="${msg.media.filename.replace(/"/g, '')}"`);
        }
        return res.send(buf);
      }
    }

    if (msg.media.meta_media_id) {
      const updated = await mediaService.fetchAndStoreInboundMedia({
        messageId:      msg._id.toString(),
        metaMediaId:    msg.media.meta_media_id,
        conversationId: msg.conversation_id.toString(),
        filename:       msg.media.filename,
        mimeType:       msg.media.mime_type,
      });
      if (updated?.media?.url) return res.redirect(updated.media.url);
      if (updated?.media?.data) {
        const match = updated.media.data.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          res.set('Content-Type', match[1]);
          return res.send(Buffer.from(match[2], 'base64'));
        }
      }
    }

    return res.status(404).json({ error: 'Media content unavailable' });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/whatsapp/templates/meta
 */
exports.listMetaTemplates = async (req, res, next) => {
  try {
    const cfg = metaCloud.getSafePublicConfig();
    if (!cfg.configured || !cfg.waba_id_masked) {
      return res.json({ configured: false, data: [] });
    }
    const resp = await metaCloud.fetchMessageTemplates();
    res.json({ configured: true, data: resp.data || [] });
  } catch (err) {
    res.status(err.statusCode || 502).json({ error: err.message, data: [] });
  }
};
