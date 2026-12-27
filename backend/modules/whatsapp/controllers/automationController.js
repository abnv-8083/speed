const AutomationRule = require('../models/AutomationRule');
const AutomationExecution = require('../models/AutomationExecution');
const { recordAuditLog } = require('../services/auditService');

exports.listRules = async (req, res, next) => {
  try {
    const [rules, totalExecutions, failedExecutions] = await Promise.all([
      AutomationRule.find().sort({ createdAt: -1 }),
      AutomationExecution.countDocuments(),
      AutomationExecution.countDocuments({ status: 'failed' }),
    ]);

    res.json({
      rules,
      analytics: {
        total_rules: rules.length,
        active_rules: rules.filter((r) => r.is_active).length,
        total_executions: totalExecutions,
        failed_executions: failedExecutions,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.createRule = async (req, res, next) => {
  try {
    const { name, description = '', trigger, conditions = {}, actions = [], is_active = true } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Rule name is required' });
    if (!trigger) return res.status(400).json({ error: 'Trigger is required' });
    if (!Array.isArray(actions) || actions.length === 0) {
      return res.status(400).json({ error: 'At least one action is required' });
    }

    const rule = await AutomationRule.create({
      name: name.trim(),
      description: description.trim(),
      trigger,
      conditions,
      actions,
      is_active: Boolean(is_active),
      created_by: req.user.id,
    });

    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.automation.created',
      resourceType: 'WhatsAppAutomationRule',
      resourceId:   rule._id,
      details:      { name: rule.name, trigger: rule.trigger },
      ip:           req.ip,
    });

    res.status(201).json(rule);
  } catch (err) {
    next(err);
  }
};

exports.updateRule = async (req, res, next) => {
  try {
    const allowed = ['name', 'description', 'trigger', 'conditions', 'actions', 'is_active'];
    const updates = {};
    for (const k of allowed) {
      if (req.body[k] !== undefined) updates[k] = req.body[k];
    }

    const rule = await AutomationRule.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!rule) return res.status(404).json({ error: 'Automation rule not found' });

    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.automation.updated',
      resourceType: 'WhatsAppAutomationRule',
      resourceId:   rule._id,
      details:      { name: rule.name, fields: Object.keys(updates) },
      ip:           req.ip,
    });

    res.json(rule);
  } catch (err) {
    next(err);
  }
};

exports.deleteRule = async (req, res, next) => {
  try {
    const rule = await AutomationRule.findByIdAndDelete(req.params.id);
    if (!rule) return res.status(404).json({ error: 'Automation rule not found' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
};

exports.listExecutions = async (req, res, next) => {
  try {
    const limit = Math.min(100, parseInt(req.query.limit, 10) || 40);
    const executions = await AutomationExecution.find().sort({ createdAt: -1 }).limit(limit);
    res.json(executions);
  } catch (err) {
    next(err);
  }
};
