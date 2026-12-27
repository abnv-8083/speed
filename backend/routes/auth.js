const express          = require('express');
const jwt              = require('jsonwebtoken');
const User             = require('../models/User');
const requireAuth      = require('../middleware/auth');
const { requireRole }  = require('../modules/whatsapp/middleware/requireRole');

const router = express.Router();

/**
 * POST /api/auth/login
 * Body: { email, password }
 * Returns: { token, user: { id, email, name, role } }
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user || user.is_active === false) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const valid = await user.comparePassword(password);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const role = user.role || 'admin';
    const token = jwt.sign(
      { id: user._id, email: user.email, name: user.name, role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    return res.json({
      token,
      user: { id: user._id, email: user.email, name: user.name, role },
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Server error during login' });
  }
});

/**
 * GET /api/auth/me
 * Returns the currently authenticated user (used on app load to verify token)
 */
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({ user: { id: user._id, email: user.email, name: user.name, role: user.role || 'admin' } });
  } catch (err) {
    return res.status(500).json({ error: 'Server error' });
  }
});

/**
 * GET /api/auth/users
 * Lists active staff & admin accounts for assignment dropdowns.
 */
router.get('/users', requireAuth, async (req, res) => {
  try {
    const users = await User.find({ is_active: { $ne: false } })
      .select('_id name email role is_active createdAt')
      .sort({ name: 1 });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/auth/users (Admin only)
 * Create a staff or admin account.
 */
router.post('/users', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { name, email, password, role = 'staff' } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const normalizedRole = ['admin', 'staff'].includes(role) ? role : 'staff';
    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ error: 'User with this email already exists' });
    }
    const user = await User.create({
      name: (name || 'Staff User').trim(),
      email: email.toLowerCase().trim(),
      password,
      role: normalizedRole,
      is_active: true,
    });
    res.status(201).json(user);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * PATCH /api/auth/users/:id (Admin only)
 */
router.patch('/users/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { name, role, is_active } = req.body;
    const updates = {};
    if (name !== undefined) updates.name = name.trim();
    if (role !== undefined && ['admin', 'staff'].includes(role)) updates.role = role;
    if (is_active !== undefined) updates.is_active = Boolean(is_active);
    const user = await User.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true }).select('-password');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
