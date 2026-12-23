const { AppError } = require('./errorHandler');

class SlidingWindowRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  /**
   * Synchronously checks and reserves a request slot before any async work runs,
   * preventing concurrent bursts from bypassing the rate limit.
   */
  consume(key, maxRequests, windowMs, now = Date.now()) {
    const windowStart = now - windowMs;
    const timestamps = this.buckets.get(key) || [];
    const active = timestamps.filter((ts) => ts > windowStart);

    if (active.length >= maxRequests) {
      this.buckets.set(key, active);
      const oldest = active[0];
      const retryAfterMs = Math.max(100, oldest + windowMs - now);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    active.push(now);
    this.buckets.set(key, active);
    return { allowed: true, remaining: maxRequests - active.length, retryAfterMs: 0 };
  }

  reset(key) {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }
}

const chatRateLimiter = new SlidingWindowRateLimiter();
const apiRateLimiter = new SlidingWindowRateLimiter();

function createUserRateLimitMiddleware({
  limiter = chatRateLimiter,
  maxRequests = 5,
  windowMs = 10000,
  keyPrefix = 'chat'
} = {}) {
  return (req, res, next) => {
    const identity = req.user ? `user:${req.user.id}` : `ip:${req.ip}`;
    const key = `${keyPrefix}:${identity}`;
    const result = limiter.consume(key, maxRequests, windowMs);

    if (!result.allowed) {
      res.set('Retry-After', String(Math.ceil(result.retryAfterMs / 1000)));
      return next(
        new AppError(
          429,
          `Rate limit exceeded. Maximum ${maxRequests} messages allowed per ${windowMs / 1000} seconds.`,
          'RATE_LIMITED'
        )
      );
    }

    return next();
  };
}

module.exports = {
  SlidingWindowRateLimiter,
  chatRateLimiter,
  apiRateLimiter,
  createUserRateLimitMiddleware
};
