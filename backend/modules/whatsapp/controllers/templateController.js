const MessageTemplate = require('../models/MessageTemplate');
const { ensureDefaultMessageTemplates } = require('../services/templateSeedService');
const { recordAuditLog } = require('../services/auditService');

exports.listTemplates = async (req, res, next) => {
  try {
    await ensureDefaultMessageTemplates();
    const templates = await MessageTemplate.find().sort({ category: 1, key: 1 });
    res.json(templates);
  } catch (err) {
    next(err);
  }
};

exports.updateTemplate = async (req, res, next) => {
  try {
    const allowed = ['body_en', 'body_ml', 'meta_template_name', 'meta_language', 'is_active', 'label'];
    const updates = {};
    for (const k of allowed) {
      if (req.body[k] !== undefined) updates[k] = req.body[k];
    }

    const template = await MessageTemplate.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!template) return res.status(404).json({ error: 'Template not found' });

    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.template.updated',
      resourceType: 'WhatsAppMessageTemplate',
      resourceId:   template._id,
      details:      { key: template.key },
      ip:           req.ip,
    });

    res.json(template);
  } catch (err) {
    next(err);
  }
};
