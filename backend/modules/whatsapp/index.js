const { initWhatsAppSocket, emitWhatsAppEvent } = require('./socket');
const { registerJobHandler, startQueueWorkers, stopQueueWorkers } = require('./jobs/queue');
const { processWebhookPayload } = require('./controllers/webhookController');
const { fetchAndStoreInboundMedia } = require('./services/mediaService');
const metaCloud = require('./services/metaCloudService');
const { registerConversationHooks } = require('./services/conversationService');
const { syncCustomerForContact } = require('./services/crmIntegrationService');
const { handleInboundAutomation, registerAssistantHooks, sendBotMessage } = require('./services/assistantMenuService');
const { handleAIInbound } = require('./services/aiAssistantService');
const { triggerAutomation } = require('./services/automationEngineService');
const { setBillingAutomationHook } = require('./services/billingNotificationService');
const { setStatusAutomationHook } = require('./services/statusAutomationService');
const { ensureDefaultServiceCatalogue } = require('./services/serviceCatalogueData');
const { ensureDefaultMessageTemplates } = require('./services/templateSeedService');
const Message = require('./models/Message');
const whatsappRoutes = require('./routes/whatsappRoutes');

let initialized = false;

/**
 * Bootstrap the WhatsApp module: register job handlers, CRM/assistant hooks, attach Socket.IO, and start queue workers.
 */
async function initWhatsAppModule(server) {
  if (!initialized) {
    registerConversationHooks({
      onContactCreatedOrInbound: async (contact) => syncCustomerForContact(contact, { autoCreate: true }),
      onInboundMessage: handleInboundAutomation,
    });

    registerAssistantHooks({
      aiFallbackHandler: async (ctx) => handleAIInbound({ ...ctx, sendBotMessage }),
      automationTriggerHandler: triggerAutomation,
    });

    setBillingAutomationHook(triggerAutomation);
    setStatusAutomationHook(triggerAutomation);

    await ensureDefaultServiceCatalogue().catch((err) =>
      console.warn('Service catalogue seed warning:', err.message)
    );
    await ensureDefaultMessageTemplates().catch((err) =>
      console.warn('Message template seed warning:', err.message)
    );

    registerJobHandler('process_webhook_payload', async (payload) => {
      await processWebhookPayload(payload.body);
    });

    registerJobHandler('fetch_inbound_media', async (payload) => {
      await fetchAndStoreInboundMedia(payload);
    });

    registerJobHandler('send_outbound_message', async (payload) => {
      const { messageId, toDigits, type, text, caption, filename, metaMediaId, templateName, languageCode, components } = payload;
      let resp;
      if (type === 'text') {
        resp = await metaCloud.sendTextMessage(toDigits, text);
      } else if (type === 'template') {
        resp = await metaCloud.sendTemplateMessage(toDigits, { templateName, languageCode, components });
      } else if (type === 'image' || type === 'document') {
        resp = await metaCloud.sendMediaMessage(toDigits, { type, mediaId: metaMediaId, caption, filename });
      }
      const waId = resp?.messages?.[0]?.id;
      const updated = await Message.findByIdAndUpdate(
        messageId,
        {
          $set: {
            wa_message_id: waId,
            status: 'sent',
            'status_timestamps.sent_at': new Date(),
            error: undefined,
          },
        },
        { new: true }
      );
      if (updated) {
        emitWhatsAppEvent('message:status', {
          message_id:        updated._id.toString(),
          wa_message_id:     updated.wa_message_id,
          conversation_id:   updated.conversation_id.toString(),
          status:            updated.status,
          status_timestamps: updated.status_timestamps,
        }, updated.conversation_id.toString());
      }
    });

    initialized = true;
  }

  const io = server ? initWhatsAppSocket(server) : null;
  const queueInfo = await startQueueWorkers();
  return { io, queueInfo };
}

module.exports = {
  whatsappRoutes,
  initWhatsAppModule,
  stopQueueWorkers,
};
