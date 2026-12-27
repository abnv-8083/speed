const WhatsAppSettings = require('../models/WhatsAppSettings');
const Customer = require('../../../models/Customer');
const Product = require('../../../models/Product');
const { sendPolicySafeNotification } = require('./billingNotificationService');
const { recordAuditLog } = require('./auditService');

let statusAutomationHook = null;
function setStatusAutomationHook(fn) {
  statusAutomationHook = fn;
}

async function notifyApplicationStatusChanged({ work, newAppStatus, actor = null }) {
  if (!work || !newAppStatus) return { sent: false, status: 'invalid' };

  const settings = await WhatsAppSettings.findOne({ singleton_key: 'default' }).lean();
  if (settings && settings.auto_send_status === false) {
    return { sent: false, status: 'disabled', note: 'Auto status notification disabled' };
  }

  let phone = work.contact_phone || '';
  if (!phone && work.customer_id) {
    const cust = await Customer.findById(work.customer_id).lean();
    if (cust?.phone) phone = cust.phone;
  }

  let serviceName = work.title;
  if (work.service_id) {
    const svc = await Product.findById(work.service_id).lean();
    if (svc?.name) serviceName = svc.name;
  }

  let outcome;
  try {
    outcome = await sendPolicySafeNotification({
      phone,
      customerName: work.contact_name || work.customer_name || 'Customer',
      templateKey: `status:${newAppStatus}`,
      vars: {
        customer_name: work.contact_name || work.customer_name || 'Customer',
        work_id:       work.work_id || '',
        service_name:  serviceName,
        status:        newAppStatus,
      },
      actorName: actor?.name || 'Status Automation',
    });
  } catch (err) {
    outcome = { sent: false, status: 'failed', note: err.message };
  }

  await recordAuditLog({
    actorId:      actor?.id || null,
    actorName:    actor?.name || 'System',
    actorType:    actor ? 'user' : 'automation',
    action:       'work.application_status.updated',
    resourceType: 'Work',
    resourceId:   work._id,
    details:      { work_id: work.work_id, new_status: newAppStatus, whatsapp_status: outcome.status },
  });

  if (statusAutomationHook) {
    statusAutomationHook('service_status_updated', { work, newAppStatus, phone, outcome }).catch(() => {});
  }

  return outcome;
}

module.exports = {
  setStatusAutomationHook,
  notifyApplicationStatusChanged,
};
