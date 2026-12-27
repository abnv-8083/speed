const mongoose = require('mongoose');

const TRIGGER_TYPES = [
  'first_message',
  'service_selected',
  'invoice_generated',
  'payment_verified',
  'service_status_updated',
  'document_uploaded',
  'conversation_assigned',
];

const ACTION_TYPES = [
  'send_whatsapp_message',
  'send_approved_template',
  'create_customer_enquiry',
  'update_customer_record',
  'assign_employee',
  'notify_administrator',
];

const actionSchema = new mongoose.Schema(
  {
    type:   { type: String, enum: ACTION_TYPES, required: true },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: true }
);

const automationRuleSchema = new mongoose.Schema(
  {
    name:             { type: String, required: true, trim: true },
    description:      { type: String, default: '', trim: true },
    trigger:          { type: String, enum: TRIGGER_TYPES, required: true, index: true },
    conditions: {
      status_equals:    { type: String, default: '' },
      service_category: { type: String, default: '' },
      keyword_contains: { type: String, default: '' },
      language:         { type: String, default: '' },
    },
    actions:          { type: [actionSchema], default: [] },
    is_active:        { type: Boolean, default: true, index: true },
    execution_count:  { type: Number, default: 0 },
    last_executed_at: { type: Date, default: null },
    created_by:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

automationRuleSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.created_at = ret.createdAt;
    ret.updated_at = ret.updatedAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppAutomationRule', automationRuleSchema);
module.exports.TRIGGER_TYPES = TRIGGER_TYPES;
module.exports.ACTION_TYPES = ACTION_TYPES;
