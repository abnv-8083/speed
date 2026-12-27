const crypto = require('crypto');

/**
 * Verify Meta X-Hub-Signature-256 header against raw request body buffer.
 * Uses constant-time comparison to avoid timing attacks.
 */
function verifyMetaSignature(rawBodyBuffer, signatureHeader, appSecret) {
  if (!rawBodyBuffer || !signatureHeader || !appSecret) return false;
  if (typeof signatureHeader !== 'string' || !signatureHeader.startsWith('sha256=')) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBodyBuffer)
    .digest('hex');

  const receivedHex = signatureHeader.slice('sha256='.length).trim();
  if (expectedHex.length !== receivedHex.length) return false;

  try {
    return crypto.timingSafeEqual(
      Buffer.from(expectedHex, 'hex'),
      Buffer.from(receivedHex, 'hex')
    );
  } catch {
    return false;
  }
}

/**
 * Constant-time string comparison for webhook verification tokens.
 */
function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generate a URL-safe random token for secure invoice/receipt links.
 */
function generateSecureToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

module.exports = {
  verifyMetaSignature,
  timingSafeEqualStr,
  generateSecureToken,
};
