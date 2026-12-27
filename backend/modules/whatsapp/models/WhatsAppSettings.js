const mongoose = require('mongoose');

const DEFAULT_WELCOME_EN =
`Hello! Welcome to Speedatnet 👋

How can we help you today?

1. University & Education Services
2. Government Certificates
3. PSC & Passport
4. Printing & Documentation
5. Billing & Payments
6. Speak with Staff`;

const DEFAULT_WELCOME_ML =
`നമസ്കാരം! Speedatnet-ലേക്ക് സ്വാഗതം 👋

ഇന്ന് ഞങ്ങൾ നിങ്ങളെ എങ്ങനെ സഹായിക്കാം?

1. യൂണിവേഴ്സിറ്റി & വിദ്യാഭ്യാസ സേവനങ്ങൾ
2. സർക്കാർ സർട്ടിഫിക്കറ്റുകൾ
3. PSC & പാസ്‌പോർട്ട്
4. പ്രിന്റിംഗ് & ഡോക്യുമെന്റേഷൻ
5. ബില്ലിംഗ് & പേയ്‌മെന്റുകൾ
6. സ്റ്റാഫുമായി സംസാരിക്കുക`;

const menuItemSchema = new mongoose.Schema(
  {
    key:      { type: String, required: true },
    title_en: { type: String, required: true },
    title_ml: { type: String, default: '' },
    action:   { type: String, enum: ['category', 'billing', 'handoff', 'language'], default: 'category' },
    category: { type: String, default: '' },
    enabled:  { type: Boolean, default: true },
  },
  { _id: false }
);

const DEFAULT_MENU_ITEMS = [
  { key: '1', title_en: 'University & Education Services', title_ml: 'യൂണിവേഴ്സിറ്റി & വിദ്യാഭ്യാസ സേവനങ്ങൾ', action: 'category', category: 'University Services', enabled: true },
  { key: '2', title_en: 'Government Certificates',         title_ml: 'സർക്കാർ സർട്ടിഫിക്കറ്റുകൾ',            action: 'category', category: 'Government Services', enabled: true },
  { key: '3', title_en: 'PSC & Passport',                  title_ml: 'PSC & പാസ്‌പോർട്ട്',                    action: 'category', category: 'PSC & Passport',      enabled: true },
  { key: '4', title_en: 'Printing & Documentation',        title_ml: 'പ്രിന്റിംഗ് & ഡോക്യുമെന്റേഷൻ',          action: 'category', category: 'Printing & Documentation', enabled: true },
  { key: '5', title_en: 'Billing & Payments',              title_ml: 'ബില്ലിംഗ് & പേയ്‌മെന്റുകൾ',               action: 'billing',  category: '',                    enabled: true },
  { key: '6', title_en: 'Speak with Staff',                title_ml: 'സ്റ്റാഫുമായി സംസാരിക്കുക',              action: 'handoff',  category: '',                    enabled: true },
];

const whatsAppSettingsSchema = new mongoose.Schema(
  {
    singleton_key:          { type: String, default: 'default', unique: true },
    coexistence_enabled:    { type: Boolean, default: true },
    auto_reply_enabled:     { type: Boolean, default: true },
    default_language:       { type: String, enum: ['en', 'ml'], default: 'en' },
    welcome_message_en:     { type: String, default: DEFAULT_WELCOME_EN },
    welcome_message_ml:     { type: String, default: DEFAULT_WELCOME_ML },
    menu_items:             { type: [menuItemSchema], default: () => DEFAULT_MENU_ITEMS },
    use_interactive_menus:  { type: Boolean, default: true },
    auto_create_customer:   { type: Boolean, default: true },
    auto_send_invoice:      { type: Boolean, default: true },
    auto_send_status:       { type: Boolean, default: true },
    rate_limit_per_minute:  { type: Number, default: 60, min: 1, max: 1000 },
    ai_config: {
      enabled:             { type: Boolean, default: false },
      provider:            { type: String, enum: ['gemini', 'openai'], default: 'gemini' },
      model:               { type: String, default: '' },
      system_instructions: { type: String, default: '' },
      max_history:         { type: Number, default: 10, min: 2, max: 30 },
      handoff_keywords:    { type: [String], default: ['staff', 'agent', 'human', 'help', 'സ്റ്റാഫ്'] },
    },
    business_profile_cache: { type: mongoose.Schema.Types.Mixed, default: null },
    last_webhook_at:        { type: Date, default: null },
  },
  { timestamps: true }
);

whatsAppSettingsSchema.set('toJSON', {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id         = ret._id;
    ret.updated_at = ret.updatedAt;
    return ret;
  },
});

module.exports = mongoose.model('WhatsAppSettings', whatsAppSettingsSchema);
