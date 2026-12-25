const request = require('supertest');
const { createApp } = require('../src/app');
const { SlidingWindowRateLimiter } = require('../src/middleware/rateLimit');
const config = require('../src/config/env');

describe('Phase 9: Security Hardening Checks', () => {
  const app = createApp();

  test('Helmet sets defensive HTTP headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('SQL injection strings in match ID or query params are safely rejected without DB leaks', async () => {
    const res = await request(app).get("/api/matches/demo' OR '1'='1");
    expect(res.statusCode).toBe(404);
    expect(res.body.code).toBe('MATCH_NOT_FOUND');

    const ballsRes = await request(app).get('/api/matches/demo/balls?since=1;DROP TABLE users');
    expect(ballsRes.statusCode).toBe(400);
  });

  test('Error responses never expose stack traces or secret environment values', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'nonexistent@example.com',
      password: 'bad'
    });
    expect(res.statusCode).toBe(401);
    const bodyText = JSON.stringify(res.body);
    expect(bodyText).not.toContain('stack');
    expect(bodyText).not.toContain(process.env.JWT_SECRET);
  });

  test('SlidingWindowRateLimiter prunes expired buckets while preserving active ones', () => {
    const limiter = new SlidingWindowRateLimiter({ cleanupIntervalMs: 0 });
    const baseTime = 1_000_000;

    // Two expired buckets and one active bucket
    limiter.consume('ask:ip:1.1.1.1', 15, 60000, baseTime);
    limiter.consume('ask:ip:2.2.2.2', 15, 60000, baseTime + 5000);
    limiter.consume('ask:ip:3.3.3.3', 15, 60000, baseTime + 55000);
    expect(limiter.buckets.size).toBe(3);

    const pruned = limiter.pruneExpired(baseTime + 66000);
    expect(pruned).toBe(2);
    expect(limiter.buckets.size).toBe(1);
    expect(limiter.buckets.has('ask:ip:3.3.3.3')).toBe(true);

    limiter.stopCleanup();
  });

  test('P1 CORS security: returns HTTP 403 for disallowed origins, rejects wildcard in prod, and keeps dev default', async () => {
    expect(() =>
      config.buildConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'a'.repeat(32)
      })
    ).toThrow(/CORS_ORIGIN/);

    expect(() =>
      config.buildConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'a'.repeat(32),
        CORS_ORIGIN: '*'
      })
    ).toThrow(/CORS_ORIGIN/);

    const devCfg = config.buildConfig({ NODE_ENV: 'development' });
    expect(devCfg.corsOrigin).toBe('http://localhost:5173');

    const strictApp = createApp({
      ...config,
      corsOrigin: 'https://app.krikbuzz.live,*'
    });

    const allowed = await request(strictApp)
      .get('/api/health')
      .set('Origin', 'https://app.krikbuzz.live');
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.krikbuzz.live');

    const disallowed = await request(strictApp)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(disallowed.statusCode).toBe(403);
    expect(disallowed.body.code).toBe('CORS_FORBIDDEN');

    const multiDevApp = createApp({
      ...config,
      corsOrigin: 'http://localhost:5173,http://localhost:5174,http://localhost:5175'
    });
    const allowed5174 = await request(multiDevApp)
      .get('/api/health')
      .set('Origin', 'http://localhost:5174');
    expect(allowed5174.statusCode).toBe(200);
    expect(allowed5174.headers['access-control-allow-origin']).toBe('http://localhost:5174');

    const disallowed5176 = await request(multiDevApp)
      .get('/api/health')
      .set('Origin', 'http://localhost:5176');
    expect(disallowed5176.statusCode).toBe(403);
    expect(disallowed5176.body.code).toBe('CORS_FORBIDDEN');
  });
});
