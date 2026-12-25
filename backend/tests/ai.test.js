const http = require('http');
const WebSocket = require('ws');
const request = require('supertest');
const bcrypt = require('bcrypt');
const { createApp } = require('../src/app');
const { getDb } = require('../src/db');
const { createWebSocketHub, setActiveHub } = require('../src/ws/hub');
const { stepMatch } = require('../src/services/simulator');
const { flushPendingCommentary } = require('../src/services/commentaryService');
const { setAiClientForTests } = require('../src/services/geminiService');
const { apiRateLimiter } = require('../src/middleware/rateLimit');

describe('Phase 7: Asynchronous AI Commentary & Grounded Ask the Match', () => {
  const app = createApp();
  let server;
  let hub;
  let wsUrl;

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

    const db = getDb();
    const adminHash = await bcrypt.hash('AdminPass123', 10);
    db.prepare(
      "INSERT OR IGNORE INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'admin')"
    ).run('ai-admin@example.com', adminHash, 'AI Admin');

    const login = await request(app).post('/api/auth/login').send({
      email: 'ai-admin@example.com',
      password: 'AdminPass123'
    });

    await request(app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({
        id: 'ai-match',
        title: 'AI Analytics Cup',
        team_a: 'Mumbai Strikers',
        team_b: 'Bengaluru Royals',
        overs_limit: 5
      });
  });

  afterEach(async () => {
    await flushPendingCommentary();
    setAiClientForTests(null);
    apiRateLimiter.reset();
  });

  afterAll(async () => {
    await flushPendingCommentary();
    hub.close();
    setActiveHub(null);
    await new Promise((resolve) => server.close(resolve));
  });

  test('Ball commentary runs asynchronously without blocking delivery, persists, and broadcasts', async () => {
    const received = [];
    const ws = new WebSocket(`${wsUrl}?matchId=ai-match&since=0`);
    await new Promise((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        received.push(msg);
        if (msg.type === 'sync') resolve();
      });
    });

    setAiClientForTests({
      interactions: {
        create: async () => {
          await new Promise((r) => setTimeout(r, 150));
          return {
            output_text: '0.1: Crashing drive through cover by Aarav Sharma for four!'
          };
        }
      }
    });

    const t0 = Date.now();
    const result = stepMatch('ai-match', { batsman_runs: 4 });
    const syncDuration = Date.now() - t0;

    // Must not block on the 150ms AI latency
    expect(syncDuration).toBeLessThan(80);
    expect(result.ball.commentary_status).toBe('pending');

    await flushPendingCommentary();

    const row = getDb().prepare('SELECT * FROM balls WHERE id = ?').get(result.ball.id);
    expect(row.commentary_status).toBe('completed');
    expect(row.ai_commentary).toContain('Aarav Sharma');

    await new Promise((resolve) => {
      const start = Date.now();
      const t = setInterval(() => {
        if (
          received.some((m) => m.type === 'commentary' && m.seq === result.ball.seq) ||
          Date.now() - start > 1000
        ) {
          clearInterval(t);
          resolve();
        }
      }, 15);
    });

    const commEvent = received.find((m) => m.type === 'commentary' && m.seq === result.ball.seq);
    expect(commEvent).toBeDefined();
    expect(commEvent.commentary).toContain('Aarav Sharma');

    ws.close();
  });

  test('Commentary handles AI service failures gracefully with deterministic fallback', async () => {
    setAiClientForTests({
      interactions: {
        create: async () => {
          throw new Error('Upstream Gemini 503 Unavailable');
        }
      }
    });

    const result = stepMatch('ai-match', { batsman_runs: 6 });
    await flushPendingCommentary();

    const row = getDb().prepare('SELECT * FROM balls WHERE id = ?').get(result.ball.id);
    expect(row.commentary_status).toBe('fallback');
    expect(row.ai_commentary).toContain('SIX!');
  });

  test('Ask the Match calculates authoritative stats from SQLite, grounds Gemini, refuses unknown questions, and survives AI failure', async () => {
    // Complete over 1 (we already bowled 2 legal balls: 4 and 6 = 10 runs)
    stepMatch('ai-match', { batsman_runs: 1 });
    stepMatch('ai-match', { batsman_runs: 2 });
    stepMatch('ai-match', { batsman_runs: 0, is_wicket: true, wicket_type: 'bowled' });
    stepMatch('ai-match', { batsman_runs: 1 });
    // Over 1 total = 14 runs, 1 wicket, 1.0 overs, run rate 14.00

    let capturedInput = '';
    setAiClientForTests({
      interactions: {
        create: async ({ input }) => {
          capturedInput = input;
          return {
            output_text: 'Aarav Sharma is the top scorer with 11 runs.'
          };
        }
      }
    });

    const askMocked = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(askMocked.statusCode).toBe(200);
    expect(askMocked.body.answer).toContain('Aarav Sharma');
    expect(capturedInput).toContain('"score":14');
    expect(capturedInput).toContain('"wickets":1');

    // Test AI failure fallback + all required factual questions
    setAiClientForTests({
      interactions: {
        create: async () => {
          throw new Error('Network timeout');
        }
      }
    });

    const qTop = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(qTop.statusCode).toBe(200);
    expect(qTop.body.answer).toContain('Aarav Sharma');

    const qScore = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'What is the current score?' });
    expect(qScore.statusCode).toBe(200);
    expect(qScore.body.answer).toContain('14/1');

    const qWickets = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'How many wickets have fallen?' });
    expect(qWickets.statusCode).toBe(200);
    expect(qWickets.body.answer).toContain('1 wicket');

    const qRunRate = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'What is the current run rate?' });
    expect(qRunRate.statusCode).toBe(200);
    expect(qRunRate.body.answer).toContain('14');

    const qLastOver = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'How many runs were scored in the last over?' });
    expect(qLastOver.statusCode).toBe(200);
    expect(qLastOver.body.answer).toContain('14 runs');

    const qUnknown = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'Who won the 2011 World Cup?' });
    expect(qUnknown.statusCode).toBe(200);
    expect(qUnknown.body.answer.toLowerCase()).toContain('cannot answer');

    const qEmpty = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: '   ' });
    expect(qEmpty.statusCode).toBe(400);
  });

  test('POST /api/matches/:id/ask enforces 15 requests per 60s rate limit and returns HTTP 429', async () => {
    apiRateLimiter.reset();
    for (let i = 0; i < 15; i += 1) {
      const res = await request(app)
        .post('/api/matches/ai-match/ask')
        .send({ question: 'What is the current score?' });
      expect(res.statusCode).toBe(200);
    }

    const blocked = await request(app)
      .post('/api/matches/ai-match/ask')
      .send({ question: 'What is the current score?' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
  });
});
