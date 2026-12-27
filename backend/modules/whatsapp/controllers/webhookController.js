const crypto = require('crypto');
const WebhookEvent = require('../models/WebhookEvent');
const WhatsAppSettings = require('../models/WhatsAppSettings');
const { timingSafeEqualStr } = require('../utils/crypto');
const { enqueueJob } = require('../jobs/queue');
const {
  processInboundMessage,
  processBusinessAppEcho,
  processStatusUpdate,
} = require('../services/conversationService');

/**
 * GET /api/whatsapp/webhook
 * Official Meta WhatsApp Cloud API verification challenge endpoint.
 */
exports.verifyWebhook = async (req, res) => {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!expectedToken) {
    return res.status(503).send('WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured');
  }

  if (mode === 'subscribe' && typeof token === 'string' && timingSafeEqualStr(token, expectedToken)) {
    return res.status(200).send(String(challenge || ''));
  }

  return res.status(403).send('Webhook verification failed');
};

/**
 * Build deterministic deduplication keys so retried Meta webhooks never double-process.
 */
async function tryAcquireDedupEvent({ dedupKey, eventType, phoneNumberId, wabaId, payload }) {
  try {
    const doc = await WebhookEvent.create({
      dedup_key:         dedupKey,
      event_type:        eventType,
      signature_valid:   true,
      phone_number_id:   phoneNumberId || '',
      waba_id:           wabaId || '',
      processing_status: 'received',
      payload,
    });
    return { acquired: true, eventDoc: doc };
  } catch (err) {
    if (err.code === 11000) {
      return { acquired: false, eventDoc: null };
    }
    throw err;
  }
}

/**
 * Process a verified Meta webhook payload asynchronously after returning HTTP 200.
 */
async function processWebhookPayload(body) {
  if (!body || body.object !== 'whatsapp_business_account') return;

  await WhatsAppSettings.findOneAndUpdate(
    { singleton_key: 'default' },
    { $set: { last_webhook_at: new Date() } },
    { upsert: true }
  ).catch(() => null);

  for (const entry of body.entry || []) {
    const wabaId = entry.id || '';
    for (const change of entry.changes || []) {
      const field = change.field;
      const value = change.value || {};
      const phoneNumberId = value.metadata?.phone_number_id || '';

      // 1. Standard incoming customer messages
      if (field === 'messages' && Array.isArray(value.messages)) {
        const contactsMap = new Map();
        for (const c of value.contacts || []) {
          if (c.wa_id) contactsMap.set(c.wa_id, c.profile?.name || '');
        }

        for (const waMsg of value.messages) {
          const dedupKey = `msg:${waMsg.id}`;
          const { acquired, eventDoc } = await tryAcquireDedupEvent({
            dedupKey,
            eventType: 'message',
            phoneNumberId,
            wabaId,
            payload: waMsg,
          });
          if (!acquired) continue;

          try {
            const profileName = contactsMap.get(waMsg.from) || '';
            await processInboundMessage({ waMsg, profileName });
            await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
              processing_status: 'processed',
              processed_at: new Date(),
            });
          } catch (err) {
            await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
              processing_status: 'failed',
              error_message: err.message,
            });
          }
        }
      }

      // 2. Delivery & read status callbacks
      if (field === 'messages' && Array.isArray(value.statuses)) {
        for (const statusObj of value.statuses) {
          const dedupKey = `status:${statusObj.id}:${statusObj.status}:${statusObj.timestamp || ''}`;
          const { acquired, eventDoc } = await tryAcquireDedupEvent({
            dedupKey,
            eventType: 'status',
            phoneNumberId,
            wabaId,
            payload: statusObj,
          });
          if (!acquired) continue;

          try {
            await processStatusUpdate(statusObj);
            await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
              processing_status: 'processed',
              processed_at: new Date(),
            });
          } catch (err) {
            await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
              processing_status: 'failed',
              error_message: err.message,
            });
          }
        }
      }

      // 3. Coexistence message echoes sent from WhatsApp Business App
      const echoes = value.message_echoes || value.messages;
      if ((field === 'smb_message_echoes' || field === 'message_echoes') && Array.isArray(echoes)) {
        for (const echoMsg of echoes) {
          const dedupKey = `echo:${echoMsg.id || crypto.createHash('sha256').update(JSON.stringify(echoMsg)).digest('hex')}`;
          const { acquired, eventDoc } = await tryAcquireDedupEvent({
            dedupKey,
            eventType: 'echo',
            phoneNumberId,
            wabaId,
            payload: echoMsg,
          });
          if (!acquired) continue;

          try {
            await processBusinessAppEcho({ echoMsg });
            await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
              processing_status: 'processed',
              processed_at: new Date(),
            });
          } catch (err) {
            await WebhookEvent.findByIdAndUpdate(eventDoc._id, {
              processing_status: 'failed',
              error_message: err.message,
            });
          }
        }
      }
    }
  }
}

/**
 * POST /api/whatsapp/webhook
 * Receives signed Meta webhook callbacks, responds 200 immediately, and queues processing.
 */
exports.handleWebhook = async (req, res) => {
  res.status(200).json({ received: true });

  // Process asynchronously via job queue (or immediate fallback if queue not ready)
  enqueueJob('process_webhook_payload', { body: req.body }).catch((err) => {
    console.warn('Webhook queue fallback executing inline:', err.message);
    processWebhookPayload(req.body).catch((e) =>
      console.error('Webhook processing error:', e.message)
    );
  });
};

exports.processWebhookPayload = processWebhookPayload;
