const mongoose = require('mongoose');

const whatsAppContactSchema = new mongoose.Schema(
  {
    wa_id:            { type: String, required: true, unique: true, trim: true }, // digits only e.g. 919876543210
    phone_e164:       { type: String, default: '', trim: true },
    profile_name:     { type: String, default: '', trim: true },
    customer_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    language:         { type: String, enum: ['en', 'ml'], default: 'en' },
    labels:           { type: [String], default: [] },
    opt_out:          { type: Boolean, default: false },
    opt_out_at:       { type: Date, default: null },
    opt_out_reason:   { type: String, default: '' },
    first_seen_at:    { type: Date, default: Date.now },
    last_inbound_at:  { type: Date, default: null },
    last_outbound_at: { type: Date, default: null },
    metadata:         { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

whatsAppContactSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.created_at = ret.createdAt;
    ret.updated_at = ret.updatedAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppContact', whatsAppContactSchema);
