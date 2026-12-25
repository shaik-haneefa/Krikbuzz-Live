const { AppError } = require('./errorHandler');

class SlidingWindowRateLimiter {
  constructor({ cleanupIntervalMs = 60000 } = {}) {
    this.buckets = new Map();
    this.cleanupTimer = null;

    if (cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => {
        this.pruneExpired();
      }, cleanupIntervalMs);
      if (typeof this.cleanupTimer.unref === 'function') {
        this.cleanupTimer.unref();
      }
    }
  }

  /**
   * Synchronously checks and reserves a request slot before any async work runs,
   * preventing concurrent bursts from bypassing the rate limit.
   */
  consume(key, maxRequests, windowMs, now = Date.now()) {
    const windowStart = now - windowMs;
    const entry = this.buckets.get(key);
    const active = entry ? entry.timestamps.filter((ts) => ts > windowStart) : [];

    if (active.length >= maxRequests) {
      const oldest = active[0];
      const latest = active[active.length - 1];
      this.buckets.set(key, { timestamps: active, expiresAt: latest + windowMs });
      const retryAfterMs = Math.max(100, oldest + windowMs - now);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    active.push(now);
    this.buckets.set(key, { timestamps: active, expiresAt: now + windowMs });
    return { allowed: true, remaining: maxRequests - active.length, retryAfterMs: 0 };
  }

  pruneExpired(now = Date.now()) {
    let pruned = 0;
    for (const [key, entry] of this.buckets.entries()) {
      if (!entry || entry.expiresAt <= now) {
        this.buckets.delete(key);
        pruned += 1;
      }
    }
    return pruned;
  }

  stopCleanup() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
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
  keyPrefix = 'chat',
  unitLabel = keyPrefix === 'chat' ? 'messages' : 'requests'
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
          `Rate limit exceeded. Maximum ${maxRequests} ${unitLabel} allowed per ${windowMs / 1000} seconds.`,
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
