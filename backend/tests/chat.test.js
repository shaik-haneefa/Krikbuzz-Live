const http = require('http');
const WebSocket = require('ws');
const request = require('supertest');
const { createApp } = require('../src/app');
const { getDb } = require('../src/db');
const { createWebSocketHub, setActiveHub } = require('../src/ws/hub');
const { chatRateLimiter } = require('../src/middleware/rateLimit');
const { setAiClientForTests } = require('../src/services/geminiService');

describe('Phase 6: Realtime Fan Chat, Rate Limit & AI Moderation', () => {
  const app = createApp();
  let server;
  let hub;
  let wsUrl;
  let fanToken = '';
  let spammerToken = '';

  beforeAll(async () => {
    await new Promise((resolve) => {
      server = http.createServer(app);
      hub = createWebSocketHub();
      hub.attach(server);
      setActiveHub(hub);
      server.listen(0, '127.0.0.1', () => {
        wsUrl = `ws://127.0.0.1:${server.address().port}/ws`;
        resolve();
      });
    });

    const f1 = await request(app).post('/api/auth/signup').send({
      email: 'chat-fan@example.com',
      password: 'SecurePass123',
      name: 'Chat Fan'
    });
    fanToken = f1.body.token;

    const f2 = await request(app).post('/api/auth/signup').send({
      email: 'chat-spammer@example.com',
      password: 'SecurePass123',
      name: 'Burst Fan'
    });
    spammerToken = f2.body.token;
  });

  afterEach(() => {
    setAiClientForTests(null);
    chatRateLimiter.reset();
  });

  afterAll((done) => {
    hub.close();
    setActiveHub(null);
    server.close(done);
  });

  test('Publishes clean message to DB and broadcasts over WebSocket', async () => {
    const received = [];
    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=999999`);
    await new Promise((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        received.push(msg);
        if (msg.type === 'sync') resolve();
      });
    });

    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'What a great shot!' });

    expect(res.statusCode).toBe(201);
    expect(res.body.message.text).toBe('What a great shot!');

    await new Promise((r) => setTimeout(r, 80));
    const chatEvent = received.find((m) => m.type === 'chat');
    expect(chatEvent).toBeDefined();
    expect(chatEvent.message.text).toBe('What a great shot!');

    const list = await request(app).get('/api/matches/demo/chat');
    expect(list.statusCode).toBe(200);
    expect(list.body.messages.some((m) => m.text === 'What a great shot!')).toBe(true);

    ws.close();
  });

  test('Blocks abusive content with HTTP 422 via policy filter and Gemini AI without saving or broadcasting', async () => {
    const received = [];
    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=999999`);
    await new Promise((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        received.push(msg);
        if (msg.type === 'sync') resolve();
      });
    });

    // 1. Policy-filter block
    const blocked1 = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'You are an asshole' });
    expect(blocked1.statusCode).toBe(422);
    expect(blocked1.body.code).toBe('MODERATION_BLOCKED');

    // 2. Gemini AI moderation block on subtle harassment
    setAiClientForTests({
      interactions: {
        create: async () => ({
          output_text: JSON.stringify({
            allowed: false,
            reason: 'Targeted harassment toward players'
          })
        })
      }
    });

    const blocked2 = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Every fan here should harass that bowler outside the stadium' });
    expect(blocked2.statusCode).toBe(422);
    expect(blocked2.body.code).toBe('MODERATION_BLOCKED');

    await new Promise((r) => setTimeout(r, 80));
    expect(received.some((m) => m.type === 'chat')).toBe(false);

    const dbCount = getDb()
      .prepare("SELECT COUNT(*) AS cnt FROM chat_messages WHERE text LIKE '%asshole%' OR text LIKE '%harass%'")
      .get();
    expect(dbCount.cnt).toBe(0);

    ws.close();
  });

  test('Enforces 5 messages per 10 seconds rate limit even under concurrent requests', async () => {
    const promises = Array.from({ length: 8 }, (_, idx) =>
      request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${spammerToken}`)
        .send({ text: `Cheer message #${idx + 1}` })
    );

    const results = await Promise.all(promises);
    const created = results.filter((r) => r.statusCode === 201);
    const limited = results.filter((r) => r.statusCode === 429);

    expect(created.length).toBe(5);
    expect(limited.length).toBe(3);
  });
});
