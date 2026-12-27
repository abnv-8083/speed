const express     = require('express');
const Invoice     = require('../models/Invoice');
const InvoiceItem = require('../models/InvoiceItem');
const Customer    = require('../models/Customer');
const requireAuth = require('../middleware/auth');
const { broadcast } = require('../websocket');
const { notifyInvoiceGenerated, notifyPaymentVerified } = require('../modules/whatsapp/services/billingNotificationService');

const router = express.Router();

/**
 * GET /api/invoices/public/:token
 * Public tokenized receipt endpoint returning ONLY the single non-sensitive receipt.
 */
router.get('/public/:token', async (req, res) => {
  try {
    const token = (req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'Token required' });

    const invoice = await Invoice.findOne({ secure_token: token })
      .select('invoice_number customer_name total_amount discount advance payment_method payment_status createdAt')
      .lean();
    if (!invoice) return res.status(404).json({ error: 'Receipt not found' });

    const items = await InvoiceItem.find({ invoice_id: invoice._id })
      .populate('product_id', 'name')
      .select('quantity price_at_time product_id')
      .lean();

    res.json({
      ...invoice,
      id: invoice._id,
      created_at: invoice.createdAt,
      invoice_items: items.map((it) => ({
        id: it._id,
        quantity: it.quantity,
        price_at_time: it.price_at_time,
        products: it.product_id ? { name: it.product_id.name } : null,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.use(requireAuth);

/**
 * GET /api/invoices
 * Returns all invoices with their items populated (product name included).
 * Supports optional date range: ?start=ISO&end=ISO
 */
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (req.query.start || req.query.end) {
      filter.createdAt = {};
      if (req.query.start) filter.createdAt.$gte = new Date(req.query.start);
      if (req.query.end)   filter.createdAt.$lte = new Date(req.query.end);
    }

    const invoices = await Invoice.find(filter).sort({ createdAt: -1 }).lean();

    // Attach items + populated product name to each invoice
    const invoiceIds = invoices.map(i => i._id);
    const allItems = await InvoiceItem.find({ invoice_id: { $in: invoiceIds } })
      .populate('product_id', 'name cost_price')
      .lean();

    // Group items by invoice_id
    const itemsByInvoice = {};
    allItems.forEach(item => {
      const key = item.invoice_id.toString();
      if (!itemsByInvoice[key]) itemsByInvoice[key] = [];
      itemsByInvoice[key].push({
        ...item,
        id:         item._id,
        created_at: item.createdAt,
        products: item.product_id ? {
          name:       item.product_id.name,
          cost_price: item.product_id.cost_price || 0,
        } : null,
      });
    });

    const result = invoices.map(inv => ({
      ...inv,
      id:           inv._id,
      created_at:   inv.createdAt,
      invoice_items: itemsByInvoice[inv._id.toString()] || [],
    }));

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/invoices
 * Body: { customer_id, customer_name, customer_phone, total_amount, discount, payment_method, payment_status }
 * Returns the created invoice.
 */
router.post('/', async (req, res) => {
  try {
    const body = { ...req.body };
    if (body.customer_id && !body.customer_phone) {
      const cust = await Customer.findById(body.customer_id).lean();
      if (cust) {
        if (!body.customer_phone) body.customer_phone = cust.phone;
        if (!body.customer_name) body.customer_name = cust.name;
      }
    }
    const invoice = await Invoice.create(body);
    broadcast('invoices', 'created', invoice);
    res.status(201).json(invoice);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/invoices/items
 * Body: [{ invoice_id, product_id, quantity, price_at_time }, ...]
 */
router.post('/items', async (req, res) => {
  try {
    const items = await InvoiceItem.insertMany(req.body);
    const invoiceId = req.body[0]?.invoice_id;
    broadcast('invoices', 'items_created', { invoice_id: invoiceId, items });
    if (invoiceId) {
      notifyInvoiceGenerated(invoiceId).catch((err) =>
        console.warn('WhatsApp invoice notification warning:', err.message)
      );
    }
    res.status(201).json(items);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/invoices/:id/verify-payment
 * Staff confirms payment verification -> updates CRM status & sends WhatsApp payment confirmation.
 */
router.post('/:id/verify-payment', async (req, res) => {
  try {
    const invoice = await Invoice.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          payment_status:      'verified',
          payment_verified_at: new Date(),
          payment_verified_by: req.user?.id || null,
          ...(req.body?.customer_phone ? { customer_phone: req.body.customer_phone.trim() } : {}),
        },
      },
      { new: true }
    );
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    const waResult = await notifyPaymentVerified(invoice._id, {
      actor: req.user,
      overridePhone: req.body?.customer_phone || '',
    });

    const refreshed = await Invoice.findById(invoice._id).lean();
    broadcast('invoices', 'updated', refreshed);
    res.json({ invoice: { ...refreshed, id: refreshed._id, created_at: refreshed.createdAt }, whatsapp: waResult });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * POST /api/invoices/:id/send-whatsapp
 * Manually trigger/resend WhatsApp invoice or payment notification to a customer phone.
 */
router.post('/:id/send-whatsapp', async (req, res) => {
  try {
    const { phone = '', mode = 'invoice' } = req.body;
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    if (phone.trim()) {
      invoice.customer_phone = phone.trim();
      await invoice.save();
    }

    const result = mode === 'payment'
      ? await notifyPaymentVerified(invoice._id, { actor: req.user, overridePhone: phone.trim() })
      : await notifyInvoiceGenerated(invoice._id, { overridePhone: phone.trim(), manual: true });

    const refreshed = await Invoice.findById(invoice._id).lean();
    broadcast('invoices', 'updated', refreshed);
    res.json({ invoice: { ...refreshed, id: refreshed._id, created_at: refreshed.createdAt }, whatsapp: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
