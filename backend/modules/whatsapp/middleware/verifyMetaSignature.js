const { verifyMetaSignature } = require('../utils/crypto');

/**
 * Middleware: verifies Meta WhatsApp Cloud API X-Hub-Signature-256 against rawBody.
 * Fails closed if META_APP_SECRET is not configured or signature does not match.
 */
module.exports = function verifyMetaSignatureMiddleware(req, res, next) {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) {
    return res.status(503).json({
      error: 'Webhook signature verification failed: META_APP_SECRET is not configured',
    });
  }

  const signature = req.headers['x-hub-signature-256'];
  if (!req.rawBody || !verifyMetaSignature(req.rawBody, signature, appSecret)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  next();
};
