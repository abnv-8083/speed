const AutomationRule = require('../models/AutomationRule');
const AutomationExecution = require('../models/AutomationExecution');
const Conversation = require('../models/Conversation');
const WhatsAppContact = require('../models/WhatsAppContact');
const Notification = require('../../../models/Notification');
const Message = require('../models/Message');
const metaCloud = require('./metaCloudService');
const crmIntegration = require('./crmIntegrationService');
const { renderTemplateText } = require('./templateSeedService');
const { broadcast } = require('../../../websocket');
const { emitWhatsAppEvent } = require('../socket');

function matchesConditions(rule, ctx) {
  const cond = rule.conditions || {};
  if (cond.status_equals) {
    const actualStatus = ctx.newAppStatus || ctx.work?.application_status || ctx.conversation?.status || '';
    if (actualStatus.toLowerCase() !== cond.status_equals.trim().toLowerCase()) return false;
  }
  if (cond.service_category) {
    const actualCat = ctx.service?.category || '';
    if (actualCat.toLowerCase() !== cond.service_category.trim().toLowerCase()) return false;
  }
  if (cond.keyword_contains) {
    const body = (ctx.message?.text || '').toLowerCase();
    if (!body.includes(cond.keyword_contains.trim().toLowerCase())) return false;
  }
  if (cond.language) {
    const lang = ctx.conversation?.language || ctx.contact?.language || 'en';
    if (lang !== cond.language) return false;
  }
  return true;
}

function buildVars(ctx) {
  return {
    customer_name:  ctx.customer?.name || ctx.contact?.profile_name || ctx.invoice?.customer_name || ctx.work?.contact_name || 'Customer',
    service_name:   ctx.service?.name || ctx.work?.title || 'Speedatnet Service',
    status:         ctx.newAppStatus || ctx.work?.application_status || ctx.conversation?.status || '',
    work_id:        ctx.work?.work_id || '',
    invoice_number: ctx.invoice?.invoice_number || '',
    amount:         ctx.invoice ? Number(ctx.invoice.total_amount || 0).toFixed(2) : '',
  };
}

async function runSingleAction(action, ctx) {
  const cfg = action.config || {};
  const vars = buildVars(ctx);
  let contact = ctx.contact || null;
  let conversation = ctx.conversation || null;

  if (!contact && (ctx.phone || ctx.customer?.phone)) {
    const res = await require('./conversationService').upsertContactAndConversation(
      ctx.phone || ctx.customer.phone,
      vars.customer_name
    );
    contact = res.contact;
    conversation = res.conversation;
  }

  switch (action.type) {
    case 'send_whatsapp_message': {
      if (!contact || !conversation) return { type: action.type, status: 'skipped', detail: 'No WhatsApp contact/conversation' };
      const text = renderTemplateText(cfg.message || 'Hello {{customer_name}}, thank you for contacting Speedatnet.', vars);
      metaCloud.enforceMessagingPolicy({ contact, conversation, isTemplate: false });
      const resp = await metaCloud.sendTextMessage(contact.wa_id, text);
      const now = new Date();
      const msgDoc = await Message.create({
        conversation_id: conversation._id,
        contact_id:      contact._id,
        wa_message_id:   resp?.messages?.[0]?.id || undefined,
        direction:       'outbound',
        source:          'automation',
        sender_name:     'Automation Rule',
        type:            'text',
        text,
        status:          'sent',
        status_timestamps: { queued_at: now, sent_at: now },
      });
      emitWhatsAppEvent('message:new', { message: msgDoc.toJSON(), conversation }, conversation._id.toString());
      return { type: action.type, status: 'sent', detail: text.slice(0, 60) };
    }

    case 'send_approved_template': {
      if (!contact) return { type: action.type, status: 'skipped', detail: 'No WhatsApp contact' };
      if (!cfg.template_name) return { type: action.type, status: 'skipped', detail: 'No template name configured' };
      metaCloud.enforceMessagingPolicy({ contact, conversation, isTemplate: true });
      const resp = await metaCloud.sendTemplateMessage(contact.wa_id, {
        templateName: cfg.template_name,
        languageCode: cfg.language_code || 'en_US',
      });
      return { type: action.type, status: 'sent', detail: `Template ${cfg.template_name} (${resp?.messages?.[0]?.id || 'ok'})` };
    }

    case 'create_customer_enquiry': {
      if (!contact) return { type: action.type, status: 'skipped', detail: 'No contact for enquiry' };
      const work = await crmIntegration.createServiceEnquiry({
        contact,
        conversation,
        customer: ctx.customer || null,
        service: ctx.service || null,
        title: renderTemplateText(cfg.title || '{{service_name}}', vars),
        description: renderTemplateText(cfg.description || 'Created automatically by WhatsApp automation rule', vars),
      });
      return { type: action.type, status: 'ok', detail: `Created ${work.work_id}` };
    }

    case 'update_customer_record': {
      if (!contact) return { type: action.type, status: 'skipped', detail: 'No contact' };
      const labelToAdd = (cfg.add_label || '').trim();
      if (labelToAdd) {
        await WhatsAppContact.findByIdAndUpdate(contact._id, { $addToSet: { labels: labelToAdd } });
        if (conversation) {
          const updated = await Conversation.findByIdAndUpdate(
            conversation._id,
            { $addToSet: { labels: labelToAdd } },
            { new: true }
          ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');
          if (updated) emitWhatsAppEvent('conversation:updated', updated.toJSON(), conversation._id.toString());
        }
      }
      return { type: action.type, status: 'ok', detail: labelToAdd ? `Added label "${labelToAdd}"` : 'Customer synced' };
    }

    case 'assign_employee': {
      if (!conversation || !cfg.employee_id) return { type: action.type, status: 'skipped', detail: 'Missing conversation or employee' };
      const updated = await Conversation.findByIdAndUpdate(
        conversation._id,
        { $set: { assigned_to: cfg.employee_id } },
        { new: true }
      ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');
      if (updated) emitWhatsAppEvent('conversation:updated', updated.toJSON(), conversation._id.toString());
      return { type: action.type, status: 'ok', detail: `Assigned to ${updated?.assigned_to?.name || cfg.employee_id}` };
    }

    case 'notify_administrator': {
      const msg = renderTemplateText(cfg.message || `Automation triggered for ${vars.customer_name} (${vars.status || vars.service_name})`, vars);
      const notif = await Notification.create({
        work_id:    ctx.work?._id || null,
        work_title: ctx.work?.title || 'WhatsApp Automation',
        type:       'whatsapp_enquiry',
        message:    msg,
      });
      broadcast('notifications', 'created', notif);
      return { type: action.type, status: 'ok', detail: msg.slice(0, 60) };
    }

    default:
      return { type: action.type, status: 'skipped', detail: 'Unsupported action' };
  }
}

async function triggerAutomation(triggerName, ctx = {}) {
  const rules = await AutomationRule.find({ trigger: triggerName, is_active: true }).sort({ createdAt: 1 });
  const results = [];

  for (const rule of rules) {
    if (!matchesConditions(rule, ctx)) continue;

    const startMs = Date.now();
    const actionsRun = [];
    let failedCount = 0;

    for (const action of rule.actions || []) {
      try {
        const res = await runSingleAction(action, ctx);
        actionsRun.push(res);
      } catch (err) {
        failedCount++;
        actionsRun.push({ type: action.type, status: 'failed', detail: err.message });
      }
    }

    const overallStatus =
      failedCount === 0 ? 'success' : failedCount < (rule.actions || []).length ? 'partial' : 'failed';

    const execDoc = await AutomationExecution.create({
      rule_id:         rule._id,
      rule_name:       rule.name,
      trigger:         triggerName,
      status:          overallStatus,
      conversation_id: ctx.conversation?._id || null,
      contact_id:      ctx.contact?._id || null,
      customer_id:     ctx.customer?._id || ctx.invoice?.customer_id || ctx.work?.customer_id || null,
      actions_run:     actionsRun,
      context_summary: ctx.work?.work_id || ctx.invoice?.invoice_number || ctx.contact?.wa_id || triggerName,
      error_message:   failedCount > 0 ? actionsRun.filter(a => a.status === 'failed').map(a => a.detail).join('; ') : '',
      duration_ms:     Date.now() - startMs,
    });

    await AutomationRule.findByIdAndUpdate(rule._id, {
      $inc: { execution_count: 1 },
      $set: { last_executed_at: new Date() },
    });

    emitWhatsAppEvent('automation:executed', execDoc.toJSON());
    results.push(execDoc);
  }

  return results;
}

module.exports = {
  triggerAutomation,
  matchesConditions,
  runSingleAction,
};
