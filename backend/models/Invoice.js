const mongoose = require('mongoose');
const { generateSecureToken } = require('../modules/whatsapp/utils/crypto');

const notificationLogSchema = new mongoose.Schema(
  {
    type:       { type: String, default: 'invoice' },
    channel:    { type: String, default: 'whatsapp' },
    status:     { type: String, default: 'sent' },
    message_id: { type: String, default: '' },
    note:       { type: String, default: '' },
    sent_at:    { type: Date, default: Date.now },
  },
  { _id: true }
);

const invoiceSchema = new mongoose.Schema(
  {
    invoice_number:       { type: String, default: '', index: true },
    customer_id:          { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    customer_name:        { type: String, default: 'Walk-in Customer', trim: true },
    customer_phone:       { type: String, default: '', trim: true },
    total_amount:         { type: Number, required: true, min: 0 },
    discount:             { type: Number, default: 0, min: 0 },
    advance:              { type: Number, default: 0, min: 0 },
    payment_method:       { type: String, default: 'Cash' },
    payment_status:       { type: String, enum: ['pending', 'verified', 'paid'], default: 'paid' },
    payment_verified_at:  { type: Date, default: null },
    payment_verified_by:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    secure_token:         { type: String, default: '', index: true },
    whatsapp_invoice_sent_at: { type: Date, default: null },
    whatsapp_payment_sent_at: { type: Date, default: null },
    notification_history: { type: [notificationLogSchema], default: [] },
  },
  { timestamps: true }
);

invoiceSchema.pre('save', function () {
  if (!this.secure_token) {
    this.secure_token = generateSecureToken(20);
  }
  if (!this.invoice_number && this._id) {
    this.invoice_number = `INV-${String(this._id).slice(-6).toUpperCase()}`;
  }
});

invoiceSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.created_at = ret.createdAt;
    return ret;
  },
});

module.exports = mongoose.model('Invoice', invoiceSchema);
