const mongoose = require('mongoose');

const messageTemplateSchema = new mongoose.Schema(
  {
    key:                { type: String, required: true, unique: true, trim: true }, // e.g. status:Processing, billing:invoice_generated
    category:           { type: String, enum: ['application_status', 'billing', 'general'], default: 'application_status' },
    label:              { type: String, required: true },
    status_value:       { type: String, default: '' },
    body_en:            { type: String, required: true },
    body_ml:            { type: String, default: '' },
    meta_template_name: { type: String, default: '' }, // Approved Meta template name for outside-24h window sends
    meta_language:      { type: String, default: 'en_US' },
    is_active:          { type: Boolean, default: true },
  },
  { timestamps: true }
);

messageTemplateSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.updated_at = ret.updatedAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppMessageTemplate', messageTemplateSchema);
