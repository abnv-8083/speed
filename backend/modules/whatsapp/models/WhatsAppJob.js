const mongoose = require('mongoose');

const whatsAppJobSchema = new mongoose.Schema(
  {
    job_type:     { type: String, required: true, index: true },
    payload:      { type: mongoose.Schema.Types.Mixed, default: {} },
    status:       { type: String, enum: ['pending', 'processing', 'completed', 'failed'], default: 'pending', index: true },
    attempts:     { type: Number, default: 0 },
    max_attempts: { type: Number, default: 5 },
    next_run_at:  { type: Date, default: Date.now, index: true },
    last_error:   { type: String, default: '' },
    completed_at: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('WhatsAppJob', whatsAppJobSchema);
