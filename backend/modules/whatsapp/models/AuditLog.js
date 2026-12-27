const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    actor_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actor_name:    { type: String, default: 'System' },
    actor_type:    { type: String, enum: ['user', 'webhook', 'automation', 'ai', 'system'], default: 'system' },
    action:        { type: String, required: true, index: true },
    resource_type: { type: String, default: '' },
    resource_id:   { type: String, default: '' },
    details:       { type: mongoose.Schema.Types.Mixed, default: {} },
    ip:            { type: String, default: '' },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });

auditLogSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.created_at = ret.createdAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppAuditLog', auditLogSchema);
