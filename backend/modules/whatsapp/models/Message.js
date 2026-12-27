const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    conversation_id:       { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsAppConversation', required: true, index: true },
    contact_id:            { type: mongoose.Schema.Types.ObjectId, ref: 'WhatsAppContact', index: true },
    wa_message_id:         { type: String, unique: true, sparse: true, trim: true },
    direction:             { type: String, enum: ['inbound', 'outbound'], required: true },
    source:                {
      type: String,
      enum: ['customer', 'crm_staff', 'bot', 'ai', 'automation', 'whatsapp_business_app'],
      default: 'customer',
    },
    sender_id:             { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    sender_name:           { type: String, default: '' },
    type:                  {
      type: String,
      enum: ['text', 'image', 'document', 'audio', 'video', 'interactive', 'template', 'button', 'location', 'reaction', 'system', 'unknown'],
      default: 'text',
    },
    text:                  { type: String, default: '' },
    media: {
      meta_media_id: { type: String, default: '' },
      mime_type:     { type: String, default: '' },
      filename:      { type: String, default: '' },
      size:          { type: Number, default: 0 },
      url:           { type: String, default: '' },
      data:          { type: String, default: '' }, // data URI fallback when Cloudinary is absent
      caption:       { type: String, default: '' },
      sha256:        { type: String, default: '' },
      fetch_status:  { type: String, enum: ['none', 'pending', 'ready', 'failed'], default: 'none' },
    },
    interactive:           { type: mongoose.Schema.Types.Mixed, default: null },
    template: {
      name:       { type: String, default: '' },
      language:   { type: String, default: '' },
      components: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    context_wa_message_id: { type: String, default: '' },
    status:                {
      type: String,
      enum: ['queued', 'sent', 'delivered', 'read', 'failed', 'received'],
      default: 'queued',
    },
    status_timestamps: {
      queued_at:    { type: Date, default: null },
      sent_at:      { type: Date, default: null },
      delivered_at: { type: Date, default: null },
      read_at:      { type: Date, default: null },
      failed_at:    { type: Date, default: null },
    },
    error: {
      code:    { type: String, default: '' },
      message: { type: String, default: '' },
      details: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    metadata:              { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

messageSchema.index({ conversation_id: 1, createdAt: 1 });

messageSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    // Never send large raw base64 media blobs in list responses unless explicitly requested
    if (ret.media && ret.media.data && !ret.media.url) {
      ret.media = {
        ...ret.media,
        has_inline_data: true,
        data: undefined,
      };
    }
    ret.created_at = ret.createdAt;
    ret.updated_at = ret.updatedAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppMessage', messageSchema);
