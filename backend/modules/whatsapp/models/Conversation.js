const mongoose = require('mongoose');

const internalNoteSchema = new mongoose.Schema(
  {
    author_id:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    author_name: { type: String, default: 'Staff' },
    text:        { type: String, required: true, trim: true },
    created_at:  { type: Date, default: Date.now },
  },
  { _id: true }
);

const conversationSchema = new mongoose.Schema(
  {
    contact_id:               { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsAppContact', required: true, index: true },
    customer_id:              { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
    wa_id:                    { type: String, required: true, index: true },
    status:                   { type: String, enum: ['active', 'pending', 'resolved'], default: 'active', index: true },
    assigned_to:              { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    unread_count:             { type: Number, default: 0, min: 0 },
    last_message_at:          { type: Date, default: Date.now, index: true },
    last_message_preview:     { type: String, default: '' },
    last_message_direction:   { type: String, enum: ['inbound', 'outbound'], default: 'inbound' },
    last_customer_message_at: { type: Date, default: null },
    window_expires_at:        { type: Date, default: null },
    labels:                   { type: [String], default: [] },
    language:                 { type: String, enum: ['en', 'ml'], default: 'en' },
    menu_state: {
      step:                { type: String, default: 'initial' },
      category:            { type: String, default: '' },
      selected_service_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
      awaiting_handoff:    { type: Boolean, default: false },
      data:                { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    ai_enabled:               { type: Boolean, default: true },
    human_handoff:            { type: Boolean, default: false },
    notes:                    { type: [internalNoteSchema], default: [] },
    resolved_at:              { type: Date, default: null },
    resolved_by:              { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

conversationSchema.virtual('is_window_open').get(function () {
  return Boolean(this.window_expires_at && new Date(this.window_expires_at).getTime() > Date.now());
});

conversationSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id             = ret._id;
    ret.is_window_open = Boolean(ret.window_expires_at && new Date(ret.window_expires_at).getTime() > Date.now());
    ret.created_at     = ret.createdAt;
    ret.updated_at     = ret.updatedAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppConversation', conversationSchema);
