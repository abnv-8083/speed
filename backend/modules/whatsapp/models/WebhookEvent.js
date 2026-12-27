const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema(
  {
    dedup_key:         { type: String, required: true, unique: true, trim: true },
    event_type:        { type: String, enum: ['message', 'status', 'echo', 'system', 'other'], default: 'other' },
    signature_valid:   { type: Boolean, default: false },
    phone_number_id:   { type: String, default: '' },
    waba_id:           { type: String, default: '' },
    processing_status: { type: String, enum: ['received', 'queued', 'processed', 'ignored', 'failed'], default: 'received' },
    error_message:     { type: String, default: '' },
    payload:           { type: mongoose.Schema.Types.Mixed, default: {} },
    processed_at:      { type: Date, default: null },
  },
  { timestamps: true }
);

webhookEventSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.created_at = ret.createdAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppWebhookEvent', webhookEventSchema);
