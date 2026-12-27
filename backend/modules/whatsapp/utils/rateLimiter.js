/**
 * Sliding-window rate limiter for outgoing WhatsApp sends and API endpoints.
 */

class SlidingWindowLimiter {
  constructor(defaultMax = 60, windowMs = 60_000) {
    this.defaultMax = defaultMax;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  consume(key, maxOverride) {
    const limit = Number(maxOverride) > 0 ? Number(maxOverride) : this.defaultMax;
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const timestamps = (this.buckets.get(key) || []).filter(ts => ts > cutoff);

    if (timestamps.length >= limit) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(250, oldest + this.windowMs - now);
      this.buckets.set(key, timestamps);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return { allowed: true, remaining: Math.max(0, limit - timestamps.length), retryAfterMs: 0 };
  }
}

const outboundRateLimiter = new SlidingWindowLimiter(
  Number(process.env.WHATSAPP_RATE_LIMIT_PER_MIN) || 60,
  60_000
);

function createRateLimitMiddleware({ keyPrefix = 'wa', max = 60, windowMs = 60_000 } = {}) {
  const limiter = new SlidingWindowLimiter(max, windowMs);
  return (req, res, next) => {
    const identity = req.user?.id || req.ip || 'anon';
    const result = limiter.consume(`${keyPrefix}:${identity}`);
    if (!result.allowed) {
      res.set('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
      return res.status(429).json({
        error: 'Rate limit exceeded. Please slow down.',
        retry_after_ms: result.retryAfterMs,
      });
    }
    next();
  };
}

module.exports = {
  SlidingWindowLimiter,
  outboundRateLimiter,
  createRateLimitMiddleware,
};
