const Product = require('../../../models/Product');
const Work = require('../../../models/Work');
const Invoice = require('../../../models/Invoice');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const crmIntegration = require('./crmIntegrationService');
const { phoneLookupVariants } = require('../utils/phone');
const { recordAuditLog } = require('./auditService');

const MAX_TOOL_ROUNDS = 4;

const SYSTEM_PROMPT = `You are Speedatnet's official WhatsApp customer service assistant for an online cafe & digital service centre in Kerala, India.
Language rule: Reply naturally in the customer's language (English or Malayalam). If the customer writes in Malayalam or Manglish, respond clearly in Malayalam (or polite English if they use English).
CRITICAL SAFETY RULES — NEVER VIOLATE:
1. NEVER invent or guess service prices. Only state a price returned by the \`search_services\` tool when \`price > 0\`. If \`price\` is 0 or missing, say that our staff will confirm the exact charge.
2. NEVER invent government or university document requirements. Only mention documents listed in \`document_checklist\` returned by \`search_services\`. If \`document_checklist\` is empty, state that our staff will confirm the required documents.
3. NEVER claim that a government application, certificate, or university registration has been submitted, approved, or completed unless \`get_customer_enquiries\` explicitly shows that status in the CRM.
4. NEVER confirm payment success from a customer's text message; only report payment status returned by \`get_customer_invoices\`.
5. If you are unsure, if the customer asks for complex assistance, or if they want human help, call \`transfer_to_staff\`.
6. Keep responses concise, helpful, and formatted cleanly for WhatsApp.`;

function getToolDeclarations() {
  return [
    {
      name: 'search_services',
      description: 'Search Speedatnet CRM active services, configured prices, and admin-configured document checklists.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Service name or category keywords (e.g. Income Certificate, Passport, Printing)' },
        },
        required: ['query'],
      },
    },
    {
      name: 'get_customer_enquiries',
      description: 'Get the current customer’s active or recent service requests and application statuses from the CRM.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
    {
      name: 'get_customer_invoices',
      description: 'Get recent invoices and verified payment statuses for the current customer from the CRM.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
    {
      name: 'create_service_enquiry',
      description: 'Create a New Request enquiry in the Speedatnet CRM for a customer.',
      parameters: {
        type: 'object',
        properties: {
          service_name: { type: 'string', description: 'Name of the requested service' },
          notes: { type: 'string', description: 'Details collected from the customer' },
        },
        required: ['service_name'],
      },
    },
    {
      name: 'transfer_to_staff',
      description: 'Transfer the conversation to human staff in the Speedatnet CRM and pause AI replies.',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: 'Short summary of why staff assistance is needed' },
        },
        required: ['reason'],
      },
    },
  ];
}

async function executeTool(name, args = {}, context) {
  const { contact, conversation, customer } = context;

  switch (name) {
    case 'search_services': {
      const q = String(args.query || '').trim();
      const filter = {
        type: 'service',
        is_active: { $ne: false },
        is_blocked: { $ne: true },
        whatsapp_enabled: { $ne: false },
        name: { $not: /^\[DELETED\]/i },
      };
      if (q) {
        const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        filter.$or = [{ name: rx }, { malayalam_name: rx }, { category: rx }, { description: rx }];
      }
      const list = await Product.find(filter).limit(8).lean();
      return {
        services: list.map((s) => ({
          id: String(s._id),
          name: s.name,
          malayalam_name: s.malayalam_name || '',
          category: s.category || 'General',
          configured_price: Number(s.price) > 0 ? Number(s.price) : null,
          price_note: Number(s.price) > 0 ? `₹${Number(s.price).toFixed(2)}` : 'Price to be confirmed by staff',
          document_checklist: Array.isArray(s.document_checklist) ? s.document_checklist : [],
        })),
      };
    }

    case 'get_customer_enquiries': {
      const variants = phoneLookupVariants(contact.wa_id || contact.phone_e164);
      const works = await Work.find({
        $or: [
          ...(customer?._id ? [{ customer_id: customer._id }] : []),
          ...(variants.length ? [{ contact_phone: { $in: variants } }] : []),
        ],
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean();

      return {
        enquiries: works.map((w) => ({
          work_id: w.work_id,
          title: w.title,
          application_status: w.application_status || w.status,
          created_at: w.createdAt,
        })),
      };
    }

    case 'get_customer_invoices': {
      const variants = phoneLookupVariants(contact.wa_id || contact.phone_e164);
      const invoices = await Invoice.find({
        $or: [
          ...(customer?._id ? [{ customer_id: customer._id }] : []),
          ...(variants.length ? [{ customer_phone: { $in: variants } }] : []),
        ],
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean();

      return {
        invoices: invoices.map((inv) => ({
          invoice_number: inv.invoice_number || `INV-${String(inv._id).slice(-6).toUpperCase()}`,
          total_amount: Number(inv.total_amount || 0),
          payment_status: inv.payment_status || 'paid',
          created_at: inv.createdAt,
        })),
      };
    }

    case 'create_service_enquiry': {
      const svcName = String(args.service_name || '').trim() || 'Service Enquiry';
      const escaped = svcName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matchedSvc = await Product.findOne({
        type: 'service',
        name: new RegExp(escaped, 'i'),
        is_active: { $ne: false },
      }).lean();

      const work = await crmIntegration.createServiceEnquiry({
        contact,
        conversation,
        customer,
        service: matchedSvc || null,
        title: matchedSvc?.name || svcName,
        description: args.notes ? String(args.notes) : `Created by AI assistant for ${svcName}`,
      });
      return {
        created: true,
        work_id: work.work_id,
        title: work.title,
        application_status: work.application_status,
      };
    }

    case 'transfer_to_staff': {
      const reason = String(args.reason || 'Customer requested staff assistance');
      await crmIntegration.notifyHumanHandoff({ contact, conversation, reason });
      return { transferred: true, reason };
    }

    default:
      return { error: `Unknown tool ${name}` };
  }
}

async function runGeminiConversation({ systemPrompt, history, apiKey, model, context }) {
  const chosenModel = model || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = history.map((m) => ({
    role: m.direction === 'inbound' ? 'user' : 'model',
    parts: [{ text: m.text || '' }],
  }));

  const tools = [{ functionDeclarations: getToolDeclarations() }];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        tools,
        generationConfig: { temperature: 0.2, maxOutputTokens: 500 },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const fnCallPart = parts.find((p) => p.functionCall);

    if (fnCallPart) {
      contents.push({ role: 'model', parts });
      const { name, args } = fnCallPart.functionCall;
      const result = await executeTool(name, args || {}, context);
      contents.push({
        role: 'user',
        parts: [{ functionResponse: { name, response: result } }],
      });
      continue;
    }

    const textReply = parts.map((p) => p.text || '').join('\n').trim();
    return textReply || null;
  }

  return null;
}

async function runOpenAIConversation({ systemPrompt, history, apiKey, model, context }) {
  const chosenModel = model || 'gpt-4o-mini';
  const url = 'https://api.openai.com/v1/chat/completions';

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map((m) => ({
      role: m.direction === 'inbound' ? 'user' : 'assistant',
      content: m.text || '',
    })),
  ];

  const tools = getToolDeclarations().map((t) => ({
    type: 'function',
    function: t,
  }));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        messages,
        tools,
        temperature: 0.2,
        max_tokens: 500,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`OpenAI API HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const choice = data?.choices?.[0]?.message;
    if (!choice) return null;

    if (Array.isArray(choice.tool_calls) && choice.tool_calls.length > 0) {
      messages.push(choice);
      for (const tc of choice.tool_calls) {
        let parsedArgs = {};
        try {
          parsedArgs = JSON.parse(tc.function?.arguments || '{}');
        } catch {
          parsedArgs = {};
        }
        const result = await executeTool(tc.function?.name, parsedArgs, context);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
      continue;
    }

    return (choice.content || '').trim() || null;
  }

  return null;
}

function getAIProviderStatus(aiConfig = {}) {
  const provider = process.env.WHATSAPP_AI_PROVIDER || aiConfig.provider || 'gemini';
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  const openaiConfigured = Boolean(process.env.OPENAI_API_KEY);
  const activeKeyReady = provider === 'openai' ? openaiConfigured : geminiConfigured;
  return {
    provider,
    gemini_configured: geminiConfigured,
    openai_configured: openaiConfigured,
    ready: activeKeyReady,
  };
}

/**
 * Process an inbound message with the controlled tool-calling AI assistant.
 * Returns the outbound Message doc if AI replied, or null to fall back cleanly.
 */
async function handleAIInbound({ message, conversation, contact, customer, settings, lang, sendBotMessage }) {
  const aiCfg = settings.ai_config || {};
  if (!aiCfg.enabled || conversation.ai_enabled === false || conversation.human_handoff) {
    return null;
  }

  const provider = process.env.WHATSAPP_AI_PROVIDER || aiCfg.provider || 'gemini';
  const model = process.env.WHATSAPP_AI_MODEL || aiCfg.model || '';
  const apiKey = provider === 'openai' ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const maxHistory = Math.min(30, Math.max(2, Number(aiCfg.max_history) || 10));
  const recent = await Message.find({ conversation_id: conversation._id })
    .sort({ createdAt: -1 })
    .limit(maxHistory)
    .lean();
  const history = recent.reverse().filter((m) => m.text);

  const extraInstructions = aiCfg.system_instructions ? `\nAdmin Instructions:\n${aiCfg.system_instructions}` : '';
  const langHint = lang === 'ml' ? '\nPreferred customer language: Malayalam.' : '\nPreferred customer language: English.';
  const fullSystemPrompt = `${SYSTEM_PROMPT}${langHint}${extraInstructions}`;

  try {
    const replyText = provider === 'openai'
      ? await runOpenAIConversation({
          systemPrompt: fullSystemPrompt,
          history,
          apiKey,
          model,
          context: { contact, conversation, customer, message },
        })
      : await runGeminiConversation({
          systemPrompt: fullSystemPrompt,
          history,
          apiKey,
          model,
          context: { contact, conversation, customer, message },
        });

    if (!replyText) return null;

    await recordAuditLog({
      actorName: `AI Assistant (${provider})`,
      actorType: 'ai',
      action: 'whatsapp.ai.replied',
      resourceType: 'WhatsAppConversation',
      resourceId: conversation._id,
      details: { provider, model: model || 'default', lang },
    });

    return await sendBotMessage({
      conversation,
      contact,
      mode: 'text',
      text: replyText,
      source: 'ai',
    });
  } catch (err) {
    console.warn('AI Assistant warning:', err.message);
    return null;
  }
}

module.exports = {
  SYSTEM_PROMPT,
  getToolDeclarations,
  executeTool,
  getAIProviderStatus,
  handleAIInbound,
};
