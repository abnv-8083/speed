const WhatsAppSettings = require('../models/WhatsAppSettings');
const WebhookEvent = require('../models/WebhookEvent');
const AuditLog = require('../models/AuditLog');
const WhatsAppJob = require('../models/WhatsAppJob');
const { getSafePublicConfig, fetchPhoneNumberProfile } = require('../services/metaCloudService');
const { getQueueBackendName, isRedisConfigured } = require('../jobs/queue');
const { getAIProviderStatus } = require('../services/aiAssistantService');
const { recordAuditLog } = require('../services/auditService');

exports.getStatus = async (req, res, next) => {
  try {
    let settings = await WhatsAppSettings.findOne({ singleton_key: 'default' });
    if (!settings) {
      settings = await WhatsAppSettings.create({ singleton_key: 'default' });
    }

    const meta = getSafePublicConfig();
    const pendingJobs = await WhatsAppJob.countDocuments({ status: { $in: ['pending', 'processing'] } });
    const failedJobs = await WhatsAppJob.countDocuments({ status: 'failed' });

    res.json({
      meta,
      queue: {
        backend: getQueueBackendName(),
        redis_configured: isRedisConfigured(),
        pending_jobs: pendingJobs,
        failed_jobs: failedJobs,
      },
      ai: getAIProviderStatus(settings.ai_config),
      settings: settings.toJSON(),
    });
  } catch (err) {
    next(err);
  }
};

exports.getSettings = async (req, res, next) => {
  try {
    let settings = await WhatsAppSettings.findOne({ singleton_key: 'default' });
    if (!settings) {
      settings = await WhatsAppSettings.create({ singleton_key: 'default' });
    }
    res.json(settings);
  } catch (err) {
    next(err);
  }
};

exports.updateSettings = async (req, res, next) => {
  try {
    const allowed = [
      'coexistence_enabled',
      'auto_reply_enabled',
      'default_language',
      'welcome_message_en',
      'welcome_message_ml',
      'menu_items',
      'use_interactive_menus',
      'auto_create_customer',
      'auto_send_invoice',
      'auto_send_status',
      'rate_limit_per_minute',
      'ai_config',
    ];

    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    const settings = await WhatsAppSettings.findOneAndUpdate(
      { singleton_key: 'default' },
      { $set: updates },
      { new: true, upsert: true, runValidators: true }
    );

    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.settings.updated',
      resourceType: 'WhatsAppSettings',
      resourceId:   settings._id,
      details:      { updated_fields: Object.keys(updates) },
      ip:           req.ip,
    });

    res.json(settings);
  } catch (err) {
    next(err);
  }
};

exports.verifyLiveConnection = async (req, res, next) => {
  try {
    const meta = getSafePublicConfig();
    if (!meta.configured) {
      return res.status(400).json({
        connected: false,
        error: `Missing Meta environment variables: ${meta.missing_env_vars.join(', ')}`,
        meta,
      });
    }

    const profile = await fetchPhoneNumberProfile();
    await WhatsAppSettings.findOneAndUpdate(
      { singleton_key: 'default' },
      { $set: { business_profile_cache: profile } },
      { upsert: true }
    );

    await recordAuditLog({
      actorId:   req.user.id,
      actorName: req.user.name,
      actorType: 'user',
      action:    'whatsapp.connection.verified',
      details:   { verified_name: profile?.verified_name, platform_type: profile?.platform_type },
      ip:        req.ip,
    });

    res.json({ connected: true, profile, meta });
  } catch (err) {
    res.status(err.statusCode || 502).json({
      connected: false,
      error: err.message,
      meta_code: err.metaCode || null,
    });
  }
};

exports.getWebhookEvents = async (req, res, next) => {
  try {
    const limit = Math.min(100, parseInt(req.query.limit, 10) || 40);
    const events = await WebhookEvent.find().sort({ createdAt: -1 }).limit(limit);
    res.json(events);
  } catch (err) {
    next(err);
  }
};

exports.getAuditLogs = async (req, res, next) => {
  try {
    const limit = Math.min(100, parseInt(req.query.limit, 10) || 50);
    const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(limit);
    res.json(logs);
  } catch (err) {
    next(err);
  }
};
