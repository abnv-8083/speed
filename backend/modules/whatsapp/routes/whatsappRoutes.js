const express = require('express');
const requireAuth = require('../../../middleware/auth');
const { requireRole } = require('../middleware/requireRole');
const verifyMetaSignature = require('../middleware/verifyMetaSignature');
const { createRateLimitMiddleware } = require('../utils/rateLimiter');
const webhookController = require('../controllers/webhookController');
const settingsController = require('../controllers/settingsController');
const dashboardController = require('../controllers/dashboardController');
const inboxController = require('../controllers/inboxController');
const catalogueController = require('../controllers/catalogueController');
const templateController = require('../controllers/templateController');
const automationController = require('../controllers/automationController');

const router = express.Router();

// ── Public Meta WhatsApp Cloud API Webhook Endpoints ────────────────────────
router.get('/webhook', webhookController.verifyWebhook);
router.post(
  '/webhook',
  createRateLimitMiddleware({ keyPrefix: 'wa_webhook', max: 300, windowMs: 60_000 }),
  verifyMetaSignature,
  webhookController.handleWebhook
);

// ── Authenticated CRM Endpoints ─────────────────────────────────────────────
router.use(requireAuth);

router.get('/overview', requireRole('admin', 'staff'), dashboardController.getOverview);
router.get('/status', settingsController.getStatus);
router.get('/settings', settingsController.getSettings);
router.patch('/settings', requireRole('admin'), settingsController.updateSettings);
router.post('/verify-connection', requireRole('admin'), settingsController.verifyLiveConnection);
router.get('/webhook-events', requireRole('admin', 'staff'), settingsController.getWebhookEvents);
router.get('/audit-logs', requireRole('admin'), settingsController.getAuditLogs);

// Live Inbox
router.get('/conversations', requireRole('admin', 'staff'), inboxController.listConversations);
router.post('/conversations/start', requireRole('admin', 'staff'), inboxController.startConversation);
router.get('/conversations/:id', requireRole('admin', 'staff'), inboxController.getConversation);
router.get('/conversations/:id/messages', requireRole('admin', 'staff'), inboxController.getMessages);
router.post('/conversations/:id/read', requireRole('admin', 'staff'), inboxController.markConversationRead);
router.post('/conversations/:id/messages', requireRole('admin', 'staff'), inboxController.sendMessage);
router.patch('/conversations/:id/assign', requireRole('admin', 'staff'), inboxController.assignConversation);
router.patch('/conversations/:id/status', requireRole('admin', 'staff'), inboxController.updateStatus);
router.patch('/conversations/:id/labels', requireRole('admin', 'staff'), inboxController.updateLabels);
router.post('/conversations/:id/notes', requireRole('admin', 'staff'), inboxController.addNote);
router.delete('/conversations/:id/notes/:noteId', requireRole('admin', 'staff'), inboxController.deleteNote);
router.patch('/conversations/:id/ai-toggle', requireRole('admin', 'staff'), inboxController.toggleConversationAI);
router.patch('/contacts/:id/opt-out', requireRole('admin', 'staff'), inboxController.toggleOptOut);
router.get('/media/:messageId', requireRole('admin', 'staff'), inboxController.getProtectedMedia);
router.get('/templates/meta', requireRole('admin', 'staff'), inboxController.listMetaTemplates);

// Speedatnet Service Catalogue
router.get('/catalogue', requireRole('admin', 'staff'), catalogueController.listCatalogue);
router.post('/catalogue/seed', requireRole('admin'), catalogueController.seedCatalogue);
router.post('/catalogue', requireRole('admin'), catalogueController.createService);
router.patch('/catalogue/:id', requireRole('admin'), catalogueController.updateService);
router.delete('/catalogue/:id', requireRole('admin'), catalogueController.deleteService);

// Application Status & Billing Templates
router.get('/message-templates', requireRole('admin', 'staff'), templateController.listTemplates);
router.patch('/message-templates/:id', requireRole('admin'), templateController.updateTemplate);

// Automation Rules Builder & Execution Logs
router.get('/automations', requireRole('admin', 'staff'), automationController.listRules);
router.post('/automations', requireRole('admin'), automationController.createRule);
router.patch('/automations/:id', requireRole('admin'), automationController.updateRule);
router.delete('/automations/:id', requireRole('admin'), automationController.deleteRule);
router.get('/automations/executions', requireRole('admin', 'staff'), automationController.listExecutions);

module.exports = router;
