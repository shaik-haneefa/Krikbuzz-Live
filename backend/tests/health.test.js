const request = require('supertest');
const { createApp } = require('../src/app');
const { getDb } = require('../src/db');

describe('Phase 1: Health & Database Setup', () => {
  const app = createApp();

  test('GET /api/health returns { status: "ok" }', async () => {
    const res = await request(app).get('/api/health');
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('demo match is seeded in SQLite', () => {
    const demo = getDb().prepare('SELECT id, is_demo, status FROM matches WHERE id = ?').get('demo');
    expect(demo).toBeDefined();
    expect(demo.id).toBe('demo');
    expect(demo.is_demo).toBe(1);
    expect(demo.status).toBe('live');
  });

  test('unknown route returns 404 JSON', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.statusCode).toBe(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });
});
