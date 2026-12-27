const MessageTemplate = require('../models/MessageTemplate');

const APPLICATION_STATUSES = [
  'New Request',
  'Processing',
  'Pending Documents',
  'Completed',
  'Ready for Collection',
  'Cancelled',
];

const DEFAULT_TEMPLATES = [
  {
    key: 'status:New Request',
    category: 'application_status',
    label: 'Status: New Request',
    status_value: 'New Request',
    body_en: 'Hello {{customer_name}}, we have received your request *{{service_name}}* (Ref: {{work_id}}). Status: *New Request*.',
    body_ml: 'നമസ്കാരം {{customer_name}}, നിങ്ങളുടെ *{{service_name}}* അപേക്ഷ (Ref: {{work_id}}) ലഭിച്ചിട്ടുണ്ട്. നിലവിലെ അവസ്ഥ: *New Request*.',
  },
  {
    key: 'status:Processing',
    category: 'application_status',
    label: 'Status: Processing',
    status_value: 'Processing',
    body_en: 'Update from Speedatnet: Your request *{{service_name}}* (Ref: {{work_id}}) is currently *Processing*.',
    body_ml: 'Speedatnet അറിയിപ്പ്: നിങ്ങളുടെ *{{service_name}}* അപേക്ഷ (Ref: {{work_id}}) ഇപ്പോൾ *Processing* ഘട്ടത്തിലാണ്.',
  },
  {
    key: 'status:Pending Documents',
    category: 'application_status',
    label: 'Status: Pending Documents',
    status_value: 'Pending Documents',
    body_en: 'Action needed for *{{service_name}}* (Ref: {{work_id}}): Status is *Pending Documents*. Please send the pending documents here or visit Speedatnet.',
    body_ml: '*{{service_name}}* (Ref: {{work_id}}) അപേക്ഷയ്ക്ക് രേഖകൾ ആവശ്യമാണ് (*Pending Documents*). ദയവായി രേഖകൾ ഇവിടെ അയയ്ക്കുക.',
  },
  {
    key: 'status:Completed',
    category: 'application_status',
    label: 'Status: Completed',
    status_value: 'Completed',
    body_en: 'Good news {{customer_name}}! Your service *{{service_name}}* (Ref: {{work_id}}) is *Completed*.',
    body_ml: 'സന്തോഷവാർത്ത {{customer_name}}! നിങ്ങളുടെ *{{service_name}}* (Ref: {{work_id}}) പൂർത്തിയായി (*Completed*).',
  },
  {
    key: 'status:Ready for Collection',
    category: 'application_status',
    label: 'Status: Ready for Collection',
    status_value: 'Ready for Collection',
    body_en: 'Hello {{customer_name}}, your *{{service_name}}* (Ref: {{work_id}}) is *Ready for Collection* at Speedatnet.',
    body_ml: 'നമസ്കാരം {{customer_name}}, നിങ്ങളുടെ *{{service_name}}* (Ref: {{work_id}}) കൈപ്പറ്റാൻ തയ്യാറാണ് (*Ready for Collection*).',
  },
  {
    key: 'status:Cancelled',
    category: 'application_status',
    label: 'Status: Cancelled',
    status_value: 'Cancelled',
    body_en: 'Update for *{{service_name}}* (Ref: {{work_id}}): Your request status has been marked *Cancelled*. Reply "staff" if you need assistance.',
    body_ml: '*{{service_name}}* (Ref: {{work_id}}) അപേക്ഷ *Cancelled* ആയി അടയാളപ്പെടുത്തി. സഹായത്തിന് "staff" അയയ്ക്കുക.',
  },
  {
    key: 'billing:invoice_generated',
    category: 'billing',
    label: 'Billing: Invoice Generated',
    status_value: 'invoice_generated',
    body_en: 'Thank you for choosing Speedatnet!\n\nInvoice: *{{invoice_number}}*\nService/Items: {{service_name}}\nAmount: *₹{{amount}}*\nView Receipt: {{invoice_link}}',
    body_ml: 'Speedatnet തിരഞ്ഞെടുത്തതിന് നന്ദി!\n\nബിൽ നമ്പർ: *{{invoice_number}}*\nസേവനം: {{service_name}}\nതുക: *₹{{amount}}*\nരസീത് കാണുക: {{invoice_link}}',
  },
  {
    key: 'billing:payment_verified',
    category: 'billing',
    label: 'Billing: Payment Verified',
    status_value: 'payment_verified',
    body_en: 'Payment Confirmed ✅\n\nInvoice: *{{invoice_number}}*\nAmount Paid: *₹{{amount}}*\nStatus: Verified by Speedatnet\nReceipt: {{invoice_link}}',
    body_ml: 'പേയ്‌മെന്റ് സ്ഥിരീകരിച്ചു ✅\n\nബിൽ നമ്പർ: *{{invoice_number}}*\nഅടച്ച തുക: *₹{{amount}}*\nരസീത്: {{invoice_link}}',
  },
];

async function ensureDefaultMessageTemplates() {
  for (const tpl of DEFAULT_TEMPLATES) {
    await MessageTemplate.updateOne(
      { key: tpl.key },
      { $setOnInsert: tpl },
      { upsert: true }
    );
  }
}

function renderTemplateText(templateStr, vars = {}) {
  return String(templateStr || '').replace(/\{\{(\w+)\}\}/g, (_match, key) => {
    return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '';
  });
}

function mapWorkStatusToAppStatus(workStatus) {
  switch (workStatus) {
    case 'new':         return 'New Request';
    case 'in_progress': return 'Processing';
    case 'completed':   return 'Completed';
    case 'closed':      return 'Cancelled';
    default:            return 'New Request';
  }
}

function mapAppStatusToWorkStatus(appStatus) {
  switch (appStatus) {
    case 'New Request':          return 'new';
    case 'Processing':           return 'in_progress';
    case 'Pending Documents':    return 'in_progress';
    case 'Completed':            return 'completed';
    case 'Ready for Collection': return 'completed';
    case 'Cancelled':            return 'closed';
    default:                     return 'new';
  }
}

module.exports = {
  APPLICATION_STATUSES,
  DEFAULT_TEMPLATES,
  ensureDefaultMessageTemplates,
  renderTemplateText,
  mapWorkStatusToAppStatus,
  mapAppStatusToWorkStatus,
};
