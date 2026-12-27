const Product = require('../../../models/Product');
const { broadcast } = require('../../../websocket');
const { ensureDefaultServiceCatalogue } = require('../services/serviceCatalogueData');
const { recordAuditLog } = require('../services/auditService');

exports.listCatalogue = async (req, res, next) => {
  try {
    const { category, search, active } = req.query;
    const filter = {
      type: 'service',
      name: { $not: /^\[DELETED\]/i },
    };

    if (category && category !== 'all') {
      filter.category = category;
    }
    if (active === 'true') {
      filter.is_active = { $ne: false };
      filter.is_blocked = { $ne: true };
    } else if (active === 'false') {
      filter.$or = [{ is_active: false }, { is_blocked: true }];
    }
    if (search && search.trim()) {
      const rx = new RegExp(search.trim(), 'i');
      filter.$and = [
        ...(filter.$and || []),
        { $or: [{ name: rx }, { malayalam_name: rx }, { description: rx }] },
      ];
    }

    const services = await Product.find(filter).sort({ category: 1, menu_order: 1, name: 1 });
    res.json(services);
  } catch (err) {
    next(err);
  }
};

exports.seedCatalogue = async (req, res, next) => {
  try {
    const result = await ensureDefaultServiceCatalogue();
    const services = await Product.find({
      type: 'service',
      name: { $not: /^\[DELETED\]/i },
    }).sort({ category: 1, menu_order: 1, name: 1 });

    await recordAuditLog({
      actorId:   req.user.id,
      actorName: req.user.name,
      actorType: 'user',
      action:    'whatsapp.catalogue.seeded',
      details:   result,
      ip:        req.ip,
    });

    res.json({ ...result, services });
  } catch (err) {
    next(err);
  }
};

exports.createService = async (req, res, next) => {
  try {
    const {
      name,
      malayalam_name = '',
      category = 'Other Services',
      menu_group = '',
      price = 0,
      cost_price = 0,
      description = '',
      document_checklist = [],
      is_active = true,
      whatsapp_enabled = true,
      menu_order = 0,
      show_on_website = false,
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Service name is required' });
    }

    const service = await Product.create({
      name: name.trim(),
      malayalam_name: malayalam_name.trim(),
      type: 'service',
      category,
      menu_group: menu_group || category,
      price: Math.max(0, Number(price) || 0),
      cost_price: Math.max(0, Number(cost_price) || 0),
      stock: 0,
      description: description.trim(),
      document_checklist: Array.isArray(document_checklist)
        ? document_checklist.map((d) => String(d).trim()).filter(Boolean)
        : [],
      is_active: Boolean(is_active),
      is_blocked: !is_active,
      whatsapp_enabled: Boolean(whatsapp_enabled),
      menu_order: Number(menu_order) || 0,
      show_on_website: Boolean(show_on_website),
    });

    broadcast('products', 'created', service);
    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.catalogue.created',
      resourceType: 'Product',
      resourceId:   service._id,
      details:      { name: service.name, category: service.category },
      ip:           req.ip,
    });

    res.status(201).json(service);
  } catch (err) {
    next(err);
  }
};

exports.updateService = async (req, res, next) => {
  try {
    const allowed = [
      'name',
      'malayalam_name',
      'category',
      'menu_group',
      'price',
      'cost_price',
      'description',
      'document_checklist',
      'is_active',
      'whatsapp_enabled',
      'menu_order',
      'show_on_website',
    ];

    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    if (updates.price !== undefined) updates.price = Math.max(0, Number(updates.price) || 0);
    if (updates.cost_price !== undefined) updates.cost_price = Math.max(0, Number(updates.cost_price) || 0);
    if (updates.is_active !== undefined) updates.is_blocked = !updates.is_active;
    if (Array.isArray(updates.document_checklist)) {
      updates.document_checklist = updates.document_checklist.map((d) => String(d).trim()).filter(Boolean);
    }

    const service = await Product.findOneAndUpdate(
      { _id: req.params.id, type: 'service' },
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!service) return res.status(404).json({ error: 'Service not found' });

    broadcast('products', 'updated', service);
    await recordAuditLog({
      actorId:      req.user.id,
      actorName:    req.user.name,
      actorType:    'user',
      action:       'whatsapp.catalogue.updated',
      resourceType: 'Product',
      resourceId:   service._id,
      details:      { name: service.name, fields: Object.keys(updates) },
      ip:           req.ip,
    });

    res.json(service);
  } catch (err) {
    next(err);
  }
};

exports.deleteService = async (req, res, next) => {
  try {
    const service = await Product.findOneAndUpdate(
      { _id: req.params.id, type: 'service' },
      { $set: { is_active: false, is_blocked: true, whatsapp_enabled: false } },
      { new: true }
    );
    if (!service) return res.status(404).json({ error: 'Service not found' });

    broadcast('products', 'updated', service);
    res.json({ success: true, service });
  } catch (err) {
    next(err);
  }
};
