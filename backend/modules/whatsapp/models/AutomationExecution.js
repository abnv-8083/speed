const mongoose = require('mongoose');

const automationExecutionSchema = new mongoose.Schema(
  {
    rule_id:         { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsAppAutomationRule', required: true, index: true },
    rule_name:       { type: String, default: '' },
    trigger:         { type: String, required: true, index: true },
    status:          { type: String, enum: ['success', 'partial', 'skipped', 'failed'], default: 'success' },
    conversation_id: { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsAppConversation', default: null },
    contact_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsAppContact', default: null },
    customer_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    actions_run:     { type: [{ type: { type: String }, status: String, detail: String }], default: [] },
    context_summary: { type: String, default: '' },
    error_message:   { type: String, default: '' },
    duration_ms:     { type: Number, default: 0 },
  },
  { timestamps: true }
);

automationExecutionSchema.index({ createdAt: -1 });

automationExecutionSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.created_at = ret.createdAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppAutomationExecution', automationExecutionSchema);
