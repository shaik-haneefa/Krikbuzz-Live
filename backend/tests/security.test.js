const request = require('supertest');
const { createApp } = require('../src/app');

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
});
