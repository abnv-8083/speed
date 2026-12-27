const Product = require('../../../models/Product');
const Invoice = require('../../../models/Invoice');
const Work = require('../../../models/Work');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const WhatsAppContact = require('../models/WhatsAppContact');
const WhatsAppSettings = require('../models/WhatsAppSettings');
const metaCloud = require('./metaCloudService');
const crmIntegration = require('./crmIntegrationService');
const { phoneLookupVariants } = require('../utils/phone');
const { emitWhatsAppEvent } = require('../socket');

// Optional Phase 6 AI assistant hook & Phase 7 automation engine hook
const assistantHooks = {
  aiFallbackHandler: null,
  automationTriggerHandler: null,
};

function registerAssistantHooks({ aiFallbackHandler, automationTriggerHandler } = {}) {
  if (aiFallbackHandler) assistantHooks.aiFallbackHandler = aiFallbackHandler;
  if (automationTriggerHandler) assistantHooks.automationTriggerHandler = automationTriggerHandler;
}

function detectLanguage(text, currentLang = 'en') {
  if (!text) return currentLang || 'en';
  const trimmed = text.trim().toLowerCase();
  if (trimmed === 'lang_ml' || trimmed.includes('malayalam') || trimmed.includes('മലയാളം')) return 'ml';
  if (trimmed === 'lang_en' || trimmed === 'english') return 'en';
  // Malayalam Unicode block U+0D00–U+0D7F
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  return currentLang || 'en';
}

function extractInteractiveId(message) {
  if (message.type === 'interactive' && message.interactive) {
    if (message.interactive.type === 'button_reply') return message.interactive.button_reply?.id || '';
    if (message.interactive.type === 'list_reply')   return message.interactive.list_reply?.id || '';
  }
  if (message.type === 'button' && message.interactive) {
    return message.interactive.payload || '';
  }
  return '';
}

/**
 * Send a bot/automation reply through Meta Cloud API (when configured) and persist to Message history.
 */
async function sendBotMessage({
  conversation,
  contact,
  mode = 'text',
  text = '',
  buttons = [],
  listOptions = null,
  source = 'bot',
}) {
  const cfg = metaCloud.getSafePublicConfig();
  const now = new Date();
  let metaResp = null;
  let status = 'queued';
  let errorObj = null;

  if (cfg.configured && !contact.opt_out) {
    try {
      if (mode === 'buttons' && buttons.length > 0) {
        metaResp = await metaCloud.sendInteractiveButtons(contact.wa_id, {
          bodyText: text,
          buttons,
        });
      } else if (mode === 'list' && listOptions) {
        metaResp = await metaCloud.sendInteractiveList(contact.wa_id, listOptions);
      } else {
        metaResp = await metaCloud.sendTextMessage(contact.wa_id, text);
      }
      status = 'sent';
    } catch (err) {
      // Fallback to plain text if interactive payload was rejected by Meta
      if (mode !== 'text') {
        try {
          metaResp = await metaCloud.sendTextMessage(contact.wa_id, text);
          status = 'sent';
        } catch (fallbackErr) {
          status = 'failed';
          errorObj = { code: String(fallbackErr.metaCode || ''), message: fallbackErr.message };
        }
      } else {
        status = 'failed';
        errorObj = { code: String(err.metaCode || ''), message: err.message };
      }
    }
  } else {
    status = 'failed';
    errorObj = {
      code: 'NOT_CONFIGURED',
      message: contact.opt_out ? 'Contact opted out' : 'Meta Cloud API credentials not configured',
    };
  }

  const msgDoc = await Message.create({
    conversation_id: conversation._id,
    contact_id:      contact._id,
    wa_message_id:   metaResp?.messages?.[0]?.id || undefined,
    direction:       'outbound',
    source,
    sender_name:     source === 'ai' ? 'Speedatnet AI' : 'Speedatnet Assistant',
    type:            mode === 'text' ? 'text' : 'interactive',
    text,
    interactive:     mode === 'buttons' ? { buttons } : listOptions || null,
    status,
    status_timestamps: {
      queued_at: now,
      sent_at:   status === 'sent' ? now : null,
      failed_at: status === 'failed' ? now : null,
    },
    error: errorObj || undefined,
  });

  await WhatsAppContact.findByIdAndUpdate(contact._id, { $set: { last_outbound_at: now } });

  const updatedConv = await Conversation.findByIdAndUpdate(
    conversation._id,
    {
      $set: {
        last_message_at:        now,
        last_message_preview:   text.slice(0, 140),
        last_message_direction: 'outbound',
      },
    },
    { new: true }
  ).populate('contact_id customer_id assigned_to', 'name email role phone profile_name wa_id phone_e164 opt_out language labels');

  emitWhatsAppEvent('message:new', {
    message: msgDoc.toJSON(),
    conversation: updatedConv ? updatedConv.toJSON() : conversation.toJSON(),
  }, conversation._id.toString());

  return msgDoc;
}

async function sendMainMenu({ conversation, contact, settings, lang }) {
  const welcomeText = lang === 'ml' ? settings.welcome_message_ml : settings.welcome_message_en;

  const enabledItems = (settings.menu_items || []).filter((i) => i.enabled !== false);
  const useInteractive = Boolean(settings.use_interactive_menus && enabledItems.length > 0 && enabledItems.length <= 10);

  await Conversation.findByIdAndUpdate(conversation._id, {
    $set: {
      language: lang,
      'menu_state.step': 'main_menu',
      'menu_state.category': '',
      'menu_state.selected_service_id': null,
    },
  });

  if (useInteractive) {
    const rows = enabledItems.map((item) => ({
      id: `menu:${item.key}`,
      title: lang === 'ml' && item.title_ml ? item.title_ml : item.title_en,
    }));
    // Add language switch row if room within 10-row limit
    if (rows.length < 10) {
      rows.push({
        id: lang === 'ml' ? 'lang_en' : 'lang_ml',
        title: lang === 'ml' ? 'Switch to English' : 'മലയാളത്തിലേക്ക് മാറ്റുക',
      });
    }

    return sendBotMessage({
      conversation,
      contact,
      mode: 'list',
      text: welcomeText,
      listOptions: {
        bodyText: welcomeText,
        footerText: lang === 'ml' ? 'നമ്പർ ടൈപ്പ് ചെയ്യുകയോ തിരഞ്ഞെടുക്കുകയോ ചെയ്യുക' : 'Reply with 1-6 or tap Select Service',
        buttonText: lang === 'ml' ? 'സേവനങ്ങൾ' : 'Select Service',
        sections: [{ title: 'Speedatnet Services', rows }],
      },
    });
  }

  return sendBotMessage({ conversation, contact, mode: 'text', text: welcomeText });
}

async function sendCategoryServices({ conversation, contact, settings, menuItem, lang, page = 0 }) {
  const menuGroup = menuItem.category || menuItem.title_en;
  const query = {
    type: 'service',
    is_active: { $ne: false },
    is_blocked: { $ne: true },
    whatsapp_enabled: { $ne: false },
    name: { $not: /^\[DELETED\]/i },
  };

  if (menuGroup === 'PSC & Passport') {
    query.$or = [{ menu_group: 'PSC & Passport' }, { name: { $in: ['PSC', 'Passport', 'GST', 'Provident Fund'] } }];
  } else if (menuGroup === 'Printing & Documentation') {
    query.$or = [{ menu_group: 'Printing & Documentation' }, { category: 'Other Services', menu_group: { $ne: 'PSC & Passport' } }];
  } else {
    query.$or = [{ menu_group: menuGroup }, { category: menuGroup }];
  }

  const services = await Product.find(query).sort({ menu_order: 1, name: 1 }).lean();

  if (services.length === 0) {
    const emptyMsg = lang === 'ml'
      ? `${menuItem.title_ml || menuItem.title_en} വിഭാഗത്തിൽ നിലവിൽ സേവനങ്ങളൊന്നും സജീവമല്ല. സ്റ്റാഫുമായി സംസാരിക്കാൻ 6 അയയ്ക്കുക.`
      : `No active services found in ${menuItem.title_en}. Reply "6" to speak with our staff or "menu" for main menu.`;
    return sendBotMessage({ conversation, contact, mode: 'text', text: emptyMsg });
  }

  const pageSize = 9; // leave 1 slot for "Next / Main Menu" within Meta's 10-row limit
  const totalPages = Math.ceil(services.length / pageSize);
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const slice = services.slice(safePage * pageSize, (safePage + 1) * pageSize);

  await Conversation.findByIdAndUpdate(conversation._id, {
    $set: {
      'menu_state.step': 'category_list',
      'menu_state.category': menuGroup,
      'menu_state.data': { service_ids: slice.map((s) => s._id.toString()), page: safePage, menu_key: menuItem.key },
    },
  });

  const heading = lang === 'ml'
    ? `*${menuItem.title_ml || menuItem.title_en}*\nസേവനം തിരഞ്ഞെടുക്കുക (നമ്പർ അയയ്ക്കുക):`
    : `*${menuItem.title_en}*\nPlease choose a service (reply with the number):`;

  const lines = slice.map((s, idx) => {
    const label = lang === 'ml' && s.malayalam_name ? `${s.malayalam_name} (${s.name})` : s.name;
    const priceTag = Number(s.price) > 0 ? ` — ₹${Number(s.price).toFixed(0)}` : '';
    return `${idx + 1}. ${label}${priceTag}`;
  });
  if (safePage + 1 < totalPages) {
    lines.push(lang === 'ml' ? 'കൂടുതൽ കാണാൻ "more" അയയ്ക്കുക' : 'Reply "more" for more services');
  }
  lines.push(lang === 'ml' ? 'പ്രധാന മെനുവിന് "menu" അയയ്ക്കുക' : 'Reply "menu" for Main Menu');

  const fullText = `${heading}\n\n${lines.join('\n')}`;

  if (settings.use_interactive_menus) {
    const rows = slice.map((s) => ({
      id: `svc:${s._id}`,
      title: (lang === 'ml' && s.malayalam_name ? s.malayalam_name : s.name).slice(0, 24),
      description: Number(s.price) > 0 ? `Fee/Charge: ₹${Number(s.price).toFixed(2)}` : undefined,
    }));
    if (safePage + 1 < totalPages) {
      rows.push({ id: `cat_more:${menuItem.key}:${safePage + 1}`, title: lang === 'ml' ? 'കൂടുതൽ സേവനങ്ങൾ' : 'More Services →' });
    } else {
      rows.push({ id: 'action:main_menu', title: lang === 'ml' ? 'പ്രധാന മെനു' : '← Main Menu' });
    }

    return sendBotMessage({
      conversation,
      contact,
      mode: 'list',
      text: fullText,
      listOptions: {
        bodyText: heading,
        footerText: lang === 'ml' ? 'തിരഞ്ഞെടുക്കുക' : 'Tap to choose a service',
        buttonText: lang === 'ml' ? 'തിരഞ്ഞെടുക്കുക' : 'View Services',
        sections: [{ title: menuItem.title_en.slice(0, 24), rows }],
      },
    });
  }

  return sendBotMessage({ conversation, contact, mode: 'text', text: fullText });
}

async function sendServiceDetail({ conversation, contact, service, settings, lang }) {
  await Conversation.findByIdAndUpdate(conversation._id, {
    $set: {
      'menu_state.step': 'service_detail',
      'menu_state.selected_service_id': service._id,
    },
  });

  const svcTitle = lang === 'ml' && service.malayalam_name
    ? `${service.malayalam_name} (${service.name})`
    : service.name;

  const priceLine = Number(service.price) > 0
    ? (lang === 'ml' ? `നിരക്ക്: ₹${Number(service.price).toFixed(2)}` : `Configured Price: ₹${Number(service.price).toFixed(2)}`)
    : (lang === 'ml' ? 'നിരക്ക്: സ്റ്റാഫ് സ്ഥിരീകരിക്കും' : 'Price: To be confirmed by our staff');

  let checklistBlock = '';
  if (Array.isArray(service.document_checklist) && service.document_checklist.length > 0) {
    const itemsText = service.document_checklist.map((d, i) => `• ${d}`).join('\n');
    checklistBlock = lang === 'ml'
      ? `\n\n*ആവശ്യമായ രേഖകൾ:*\n${itemsText}`
      : `\n\n*Required Documents:*\n${itemsText}`;
  } else {
    checklistBlock = lang === 'ml'
      ? '\n\nആവശ്യമായ രേഖകൾ ഞങ്ങളുടെ സ്റ്റാഫ് അറിയിക്കുന്നതാണ്.'
      : '\n\nOur staff will confirm the exact required documents for your request.';
  }

  const descBlock = service.description ? `\n${service.description}` : '';
  const body = `*${svcTitle}*\n${priceLine}${descBlock}${checklistBlock}`;

  if (assistantHooks.automationTriggerHandler) {
    assistantHooks.automationTriggerHandler('service_selected', {
      conversation,
      contact,
      service,
    }).catch(() => {});
  }

  if (settings.use_interactive_menus) {
    return sendBotMessage({
      conversation,
      contact,
      mode: 'buttons',
      text: body,
      buttons: [
        { id: `req_svc:${service._id}`, title: lang === 'ml' ? 'അപേക്ഷ നൽകുക' : 'Request Service' },
        { id: 'action:handoff', title: lang === 'ml' ? 'സ്റ്റാഫുമായി സംസാരിക്കുക' : 'Speak with Staff' },
        { id: 'action:main_menu', title: lang === 'ml' ? 'പ്രധാന മെനു' : 'Main Menu' },
      ],
    });
  }

  const textFooter = lang === 'ml'
    ? '\n\nഈ സേവനം ബുക്ക് ചെയ്യാൻ "request" എന്ന് അയയ്ക്കുക, അല്ലെങ്കിൽ "menu" എന്ന് അയയ്ക്കുക.'
    : '\n\nReply "request" to submit a service enquiry, "staff" to chat with staff, or "menu" for Main Menu.';
  return sendBotMessage({ conversation, contact, mode: 'text', text: `${body}${textFooter}` });
}

async function handleBillingLookup({ conversation, contact, lang }) {
  const variants = phoneLookupVariants(contact.wa_id || contact.phone_e164);
  const invoices = await Invoice.find({
    $or: [
      ...(contact.customer_id ? [{ customer_id: contact.customer_id }] : []),
      ...(variants.length ? [{ customer_phone: { $in: variants } }] : []),
    ],
  })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();

  if (invoices.length === 0) {
    const msg = lang === 'ml'
      ? 'നിങ്ങളുടെ നമ്പറിൽ ബന്ധിപ്പിച്ച ബില്ലുകളൊന്നും കണ്ടെത്തിയില്ല. പേയ്‌മെന്റ് വിവരങ്ങൾക്ക് ഞങ്ങളുടെ സ്റ്റാഫുമായി സംസാരിക്കാം.'
      : 'No recent invoices were found linked to this number. Reply "staff" to speak with our billing team.';
    return sendBotMessage({ conversation, contact, mode: 'text', text: msg });
  }

  const lines = invoices.map((inv, i) => {
    const num = inv.invoice_number || `INV-${String(inv._id).slice(-6).toUpperCase()}`;
    const st = inv.payment_status || 'paid';
    return `${i + 1}. ${num} — ₹${Number(inv.total_amount).toFixed(2)} (${st})`;
  });

  const header = lang === 'ml' ? '*നിങ്ങളുടെ സമീപകാല ബില്ലുകൾ:*\n' : '*Your Recent Invoices:*\n';
  const footer = lang === 'ml'
    ? '\n\nപേയ്‌മെന്റ് സംശയങ്ങൾക്ക് "staff" അയയ്ക്കുക.'
    : '\n\nReply "staff" if you need a payment link or receipt assistance.';

  return sendBotMessage({ conversation, contact, mode: 'text', text: `${header}${lines.join('\n')}${footer}` });
}

/**
 * Main inbound message orchestrator invoked by conversationService.
 */
async function handleInboundAutomation({ message, conversation, contact, isFirstConversation }) {
  const settings = await WhatsAppSettings.findOne({ singleton_key: 'default' }) ||
    await WhatsAppSettings.create({ singleton_key: 'default' });

  // 1. Sync / auto-create CRM customer record
  const customer = await crmIntegration.syncCustomerForContact(contact, {
    autoCreate: settings.auto_create_customer !== false,
  });

  // 2. Attach inbound media to Customer profile
  if (['image', 'document', 'audio', 'video'].includes(message.type) && assistantHooks.automationTriggerHandler) {
    assistantHooks.automationTriggerHandler('document_uploaded', {
      conversation,
      contact,
      customer,
      message,
    }).catch(() => {});
  }

  // 3. Fire first_message automation trigger if applicable
  if (isFirstConversation && assistantHooks.automationTriggerHandler) {
    assistantHooks.automationTriggerHandler('first_message', {
      conversation,
      contact,
      customer,
      message,
    }).catch(() => {});
  }

  // Do not auto-reply if global auto-reply is off or human staff took over the chat
  if (!settings.auto_reply_enabled || conversation.human_handoff) {
    return;
  }

  const rawText = (message.text || '').trim();
  const lower = rawText.toLowerCase();
  const interactiveId = extractInteractiveId(message);
  const lang = detectLanguage(interactiveId || rawText, conversation.language || contact.language || settings.default_language);

  if (lang !== contact.language) {
    await WhatsAppContact.findByIdAndUpdate(contact._id, { $set: { language: lang } });
    await Conversation.findByIdAndUpdate(conversation._id, { $set: { language: lang } });
  }

  // Language switch explicit action
  if (interactiveId === 'lang_ml' || interactiveId === 'lang_en' || lower === 'malayalam' || lower === 'മലയാളം' || lower === 'english') {
    const nextLang = interactiveId === 'lang_ml' || lower === 'malayalam' || lower === 'മലയാളം' ? 'ml' : 'en';
    await WhatsAppContact.findByIdAndUpdate(contact._id, { $set: { language: nextLang } });
    return sendMainMenu({ conversation, contact, settings, lang: nextLang });
  }

  // Speak with Staff / Handoff check
  const handoffKeywords = settings.ai_config?.handoff_keywords || ['staff', 'agent', 'human', 'help', 'സ്റ്റാഫ്'];
  if (
    interactiveId === 'action:handoff' ||
    interactiveId === 'menu:6' ||
    lower === '6' ||
    handoffKeywords.some((kw) => lower === kw.toLowerCase())
  ) {
    await crmIntegration.notifyHumanHandoff({
      contact,
      conversation,
      reason: 'Customer requested to speak with Speedatnet staff',
    });
    const handoffReply = lang === 'ml'
      ? 'ഞങ്ങളുടെ സ്റ്റാഫിനെ അറിയിച്ചിട്ടുണ്ട്. ഒരു പ്രതിനിധി ഉടൻ നിങ്ങളോട് സംസാരിക്കുന്നതാണ്.'
      : 'Connecting you with our Speedatnet staff now. A team member will respond shortly!';
    return sendBotMessage({ conversation, contact, mode: 'text', text: handoffReply });
  }

  // Main menu keyword or first inbound message
  if (
    isFirstConversation ||
    interactiveId === 'action:main_menu' ||
    ['hi', 'hello', 'hey', 'menu', 'start', 'main menu', 'നമസ്കാരം', 'മെനു'].includes(lower)
  ) {
    return sendMainMenu({ conversation, contact, settings, lang });
  }

  // Service request button or text confirmation when viewing a service
  if (interactiveId.startsWith('req_svc:') || (lower === 'request' && conversation.menu_state?.selected_service_id)) {
    const serviceId = interactiveId.startsWith('req_svc:')
      ? interactiveId.slice('req_svc:'.length)
      : conversation.menu_state?.selected_service_id;
    const service = await Product.findById(serviceId);
    if (service) {
      const work = await crmIntegration.createServiceEnquiry({
        contact,
        conversation,
        customer,
        service,
        title: service.name,
      });
      const confirmMsg = lang === 'ml'
        ? `നിങ്ങളുടെ *${service.malayalam_name || service.name}* അപേക്ഷ രജിസ്റ്റർ ചെയ്തിട്ടുണ്ട് (Reference: *${work.work_id}*). ആവശ്യമായ രേഖകൾ ഇവിടെ അയയ്ക്കാം — ഞങ്ങളുടെ സ്റ്റാഫ് ഉടൻ പരിശോധിക്കുന്നതാണ്.`
        : `Your enquiry for *${service.name}* has been registered (Reference: *${work.work_id}*). You can share any documents right here and our staff will assist you shortly.`;
      return sendBotMessage({ conversation, contact, mode: 'text', text: confirmMsg });
    }
  }

  // Pagination inside a category list
  if (interactiveId.startsWith('cat_more:')) {
    const [, menuKey, pageStr] = interactiveId.split(':');
    const menuItem = (settings.menu_items || []).find((m) => m.key === menuKey);
    if (menuItem) {
      return sendCategoryServices({
        conversation,
        contact,
        settings,
        menuItem,
        lang,
        page: parseInt(pageStr, 10) || 0,
      });
    }
  }

  // Interactive service selection (`svc:<id>`)
  if (interactiveId.startsWith('svc:')) {
    const svcId = interactiveId.slice('svc:'.length);
    const service = await Product.findById(svcId);
    if (service) {
      return sendServiceDetail({ conversation, contact, service, settings, lang });
    }
  }

  // Numbered choice inside category_list
  if (conversation.menu_state?.step === 'category_list') {
    if (lower === 'more') {
      const { menu_key, page = 0 } = conversation.menu_state.data || {};
      const menuItem = (settings.menu_items || []).find((m) => m.key === menu_key);
      if (menuItem) {
        return sendCategoryServices({ conversation, contact, settings, menuItem, lang, page: page + 1 });
      }
    }
    const num = parseInt(lower, 10);
    const ids = conversation.menu_state?.data?.service_ids || [];
    if (!isNaN(num) && num >= 1 && num <= ids.length) {
      const service = await Product.findById(ids[num - 1]);
      if (service) {
        return sendServiceDetail({ conversation, contact, service, settings, lang });
      }
    }
  }

  // Main menu selection (1-5 or interactive menu:<key>)
  const selectedKey = interactiveId.startsWith('menu:') ? interactiveId.slice('menu:'.length) : lower;
  const matchedMenu = (settings.menu_items || []).find(
    (m) => m.enabled !== false && m.key === selectedKey
  );
  if (matchedMenu) {
    if (matchedMenu.action === 'billing') {
      return handleBillingLookup({ conversation, contact, lang });
    }
    if (matchedMenu.action === 'category') {
      return sendCategoryServices({ conversation, contact, settings, menuItem: matchedMenu, lang });
    }
  }

  // Media sent outside menu flow -> acknowledge receipt gracefully
  if (['image', 'document', 'audio', 'video'].includes(message.type)) {
    const ack = lang === 'ml'
      ? 'നിങ്ങളുടെ ഫയൽ ലഭിച്ചു. ഞങ്ങളുടെ സ്റ്റാഫ് പരിശോധിച്ച് മറുപടി നൽകുന്നതാണ്. പ്രധാന മെനുവിന് "menu" അയയ്ക്കുക.'
      : 'Thank you! We received your file and linked it to your profile. Reply "menu" for services or "staff" to speak with our team.';
    return sendBotMessage({ conversation, contact, mode: 'text', text: ack });
  }

  // Optional Phase 6 AI Assistant fallback (only when enabled by admin)
  if (settings.ai_config?.enabled && conversation.ai_enabled !== false && assistantHooks.aiFallbackHandler) {
    const handled = await assistantHooks.aiFallbackHandler({
      message,
      conversation,
      contact,
      customer,
      settings,
      lang,
    });
    if (handled) return handled;
  }

  // Unknown message fallback offering menu & human assistance
  const fallbackText = lang === 'ml'
    ? 'ക്ഷമിക്കണം, നിങ്ങളുടെ സന്ദേശം വ്യക്തമായി മനസ്സിലായില്ല. ദയവായി ചുവടെയുള്ള ഓപ്ഷൻ തിരഞ്ഞെടുക്കുക:'
    : 'I could not match that to a menu option. Would you like to view our Main Menu or speak directly with Speedatnet staff?';

  if (settings.use_interactive_menus) {
    return sendBotMessage({
      conversation,
      contact,
      mode: 'buttons',
      text: fallbackText,
      buttons: [
        { id: 'action:main_menu', title: lang === 'ml' ? 'പ്രധാന മെനു' : 'Main Menu' },
        { id: 'action:handoff', title: lang === 'ml' ? 'സ്റ്റാഫുമായി സംസാരിക്കുക' : 'Speak with Staff' },
        { id: lang === 'ml' ? 'lang_en' : 'lang_ml', title: lang === 'ml' ? 'English' : 'മലയാളം' },
      ],
    });
  }

  return sendBotMessage({
    conversation,
    contact,
    mode: 'text',
    text: `${fallbackText}\n\nReply "menu" for Main Menu or "staff" to Speak with Staff.`,
  });
}

module.exports = {
  registerAssistantHooks,
  sendBotMessage,
  sendMainMenu,
  handleInboundAutomation,
};
