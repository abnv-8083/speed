/**
 * Role-based access control middleware for SpeedNet CRM & WhatsApp Manager.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const role = req.user.role || 'admin';
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}

module.exports = { requireRole };
