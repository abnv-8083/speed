const AuditLog = require('../models/AuditLog');

async function recordAuditLog({
  actorId = null,
  actorName = 'System',
  actorType = 'system',
  action,
  resourceType = '',
  resourceId = '',
  details = {},
  ip = '',
}) {
  try {
    return await AuditLog.create({
      actor_id:      actorId,
      actor_name:    actorName,
      actor_type:    actorType,
      action,
      resource_type: resourceType,
      resource_id:   resourceId ? String(resourceId) : '',
      details,
      ip,
    });
  } catch (err) {
    console.warn('AuditLog write warning:', err.message);
    return null;
  }
}

module.exports = { recordAuditLog };
