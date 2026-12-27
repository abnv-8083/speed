const Customer = require('../../../models/Customer');
const Work = require('../../../models/Work');
const Notification = require('../../../models/Notification');
const WhatsAppContact = require('../models/WhatsAppContact');
const Conversation = require('../models/Conversation');
const { normalizePhone, phoneLookupVariants } = require('../utils/phone');
const { broadcast } = require('../../../websocket');
const { emitWhatsAppEvent } = require('../socket');
const { recordAuditLog } = require('./auditService');

/**
 * Identify or create a CRM Customer from a WhatsApp phone number without duplicates.
 */
async function syncCustomerForContact(contact, { autoCreate = true } = {}) {
  if (!contact) return null;

  if (contact.customer_id) {
    const existing = await Customer.findById(contact.customer_id);
    if (existing) return existing;
  }

  const { digits, e164, last10 } = normalizePhone(contact.wa_id || contact.phone_e164);
  const variants = phoneLookupVariants(contact.wa_id || contact.phone_e164);

  let customer = await Customer.findOne({
    $or: [
      ...(digits ? [{ normalized_phone: digits }] : []),
      ...(variants.length ? [{ phone: { $in: variants } }] : []),
    ],
  });

  if (customer) {
    if (digits && !customer.normalized_phone) {
      customer.normalized_phone = digits;
      await customer.save();
    }
  } else if (autoCreate) {
    const displayName = (contact.profile_name || '').trim() || `WhatsApp ${last10 || contact.wa_id}`;
    customer = await Customer.create({
      name:             displayName,
      phone:            e164 || contact.wa_id,
      normalized_phone: digits || '',
      source:           'whatsapp',
    });
    broadcast('customers', 'created', customer);
    await recordAuditLog({
      actorName: 'WhatsApp CRM Sync',
      actorType: 'system',
      action:    'crm.customer.auto_created',
      resourceType: 'Customer',
      resourceId: customer._id,
      details:   { wa_id: contact.wa_id, phone: customer.phone },
    });
  }

  if (customer) {
    await WhatsAppContact.findByIdAndUpdate(contact._id, {
      $set: { customer_id: customer._id },
    });
    await Conversation.updateMany(
      { contact_id: contact._id, customer_id: null },
      { $set: { customer_id: customer._id } }
    );
  }

  return customer;
}

/**
 * Create a CRM Work / Service Enquiry linked to the Customer & WhatsApp Conversation.
 */
async function createServiceEnquiry({
  contact,
  conversation,
  customer = null,
  service = null,
  title = '',
  description = '',
  assignedTo = null,
}) {
  const resolvedCustomer = customer || (await syncCustomerForContact(contact, { autoCreate: true }));
  const due = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

  const work = await Work.create({
    title:                    title || service?.name || 'WhatsApp Service Enquiry',
    description:              description || `Service enquiry initiated via WhatsApp (${contact.phone_e164 || contact.wa_id})`,
    customer_id:              resolvedCustomer?._id || null,
    customer_name:            resolvedCustomer?.name || contact.profile_name || contact.wa_id,
    service_id:               service?._id || null,
    assigned_to:              assignedTo || conversation?.assigned_to || null,
    source:                   'whatsapp',
    whatsapp_conversation_id: conversation?._id || null,
    contact_name:             resolvedCustomer?.name || contact.profile_name || '',
    contact_phone:            resolvedCustomer?.phone || contact.phone_e164 || contact.wa_id,
    contact_email:            resolvedCustomer?.email || '',
    end_date:                 due,
    status:                   'new',
    application_status:       'New Request',
    notes:                    [`Created from WhatsApp chat (${contact.phone_e164 || contact.wa_id})`],
  });

  if (assignedTo && conversation && !conversation.assigned_to) {
    const updatedConv = await Conversation.findByIdAndUpdate(
      conversation._id,
      { $set: { assigned_to: assignedTo } },
      { new: true }
    ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');
    if (updatedConv) {
      emitWhatsAppEvent('conversation:updated', updatedConv.toJSON(), conversation._id.toString());
    }
  }

  const notif = await Notification.create({
    work_id:    work._id,
    work_title: work.title,
    type:       'whatsapp_enquiry',
    message:    `New WhatsApp enquiry (${work.work_id}): ${work.title} from ${work.contact_name || work.contact_phone}`,
  });

  broadcast('works', 'created', work);
  broadcast('notifications', 'created', notif);

  await recordAuditLog({
    actorName: contact.profile_name || contact.wa_id,
    actorType: 'webhook',
    action:    'crm.enquiry.created_from_whatsapp',
    resourceType: 'Work',
    resourceId: work._id,
    details:   { work_id: work.work_id, title: work.title, customer_id: resolvedCustomer?._id },
  });

  return work;
}

/**
 * Notify staff in CRM when customer requests human assistance.
 */
async function notifyHumanHandoff({ contact, conversation, reason = 'Customer requested staff assistance' }) {
  const updatedConv = await Conversation.findByIdAndUpdate(
    conversation._id,
    { $set: { human_handoff: true, status: 'pending', 'menu_state.awaiting_handoff': true } },
    { new: true }
  ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');

  const notif = await Notification.create({
    work_id:    null,
    work_title: 'WhatsApp Staff Request',
    type:       'whatsapp_handoff',
    message:    `${contact.profile_name || contact.phone_e164 || contact.wa_id}: ${reason}`,
  });

  broadcast('notifications', 'created', notif);
  if (updatedConv) {
    emitWhatsAppEvent('conversation:updated', updatedConv.toJSON(), conversation._id.toString());
  }
  return updatedConv;
}

/**
 * Persist inbound customer media metadata/URL onto linked Customer profile (and latest open Work if any).
 */
async function attachInboundMediaToCustomer({ message, contact, customer }) {
  if (!message?.media || (!message.media.url && !message.media.data)) return null;
  const targetCustomer = customer || (await syncCustomerForContact(contact, { autoCreate: true }));
  if (!targetCustomer) return null;

  const docName = message.media.filename || `WhatsApp_${message.type}_${Date.now()}`;
  const fileUrl = message.media.url || message.media.data || '';
  if (!fileUrl) return null;

  // Avoid duplicating if same filename & size recently stored
  const alreadyStored = (targetCustomer.documents || []).some(
    (d) => d.name === docName && d.file_size === (message.media.size || 0)
  );
  if (!alreadyStored) {
    targetCustomer.documents.unshift({
      name:      docName,
      file_type: message.media.mime_type || 'application/octet-stream',
      file_size: message.media.size || 0,
      file_url:  fileUrl,
      data:      message.media.url ? '' : fileUrl,
    });
    await targetCustomer.save();
    broadcast('customers', 'updated', targetCustomer);
  }

  return targetCustomer;
}

module.exports = {
  syncCustomerForContact,
  createServiceEnquiry,
  notifyHumanHandoff,
  attachInboundMediaToCustomer,
};
