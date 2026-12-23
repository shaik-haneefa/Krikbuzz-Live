const request = require('supertest');
const bcrypt = require('bcrypt');
const { createApp } = require('../src/app');
const { getDb } = require('../src/db');
const {
  stepMatch,
  startMatchSimulator,
  stopAllSimulators,
  isSimulatorRunning
} = require('../src/services/simulator');

describe('Phase 3: Scoring Engine, Persistence & Simulator', () => {
  const app = createApp();
  let adminToken = '';
  let fanToken = '';

  beforeAll(async () => {
    const db = getDb();
    const adminHash = await bcrypt.hash('AdminPass123', 10);
    db.prepare(
      "INSERT OR IGNORE INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'admin')"
    ).run('sim-admin@example.com', adminHash, 'Sim Admin');

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'sim-admin@example.com',
      password: 'AdminPass123'
    });
    adminToken = adminLogin.body.token;

    const fanSignup = await request(app).post('/api/auth/signup').send({
      email: 'sim-fan@example.com',
      password: 'SecurePass123',
      name: 'Sim Fan'
    });
    fanToken = fanSignup.body.token;

    // Create a short 2-over match for deterministic innings & cycle tests
    await request(app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        id: 'short-match',
        title: 'Short Test Match',
        team_a: 'Mumbai Strikers',
        team_b: 'Bengaluru Royals',
        overs_limit: 1
      });
  });

  afterAll(() => {
    stopAllSimulators();
  });

  test('Legal, wide, no-ball, bye, leg-bye, and wicket deliveries update overs, runs, wickets, and run rate accurately', () => {
    // 1. Legal 4
    let r = stepMatch('short-match', { batsman_runs: 4 });
    expect(r.ball.seq).toBe(1);
    expect(r.ball.is_legal).toBe(1);
    expect(r.match.score).toBe(4);
    expect(r.match.overs).toBe('0.1');
    expect(r.match.run_rate).toBe(24);

    // 2. Wide (1 extra) -> legal balls stays 1 (0.1)
    r = stepMatch('short-match', { extra_type: 'wide', extra_runs: 1 });
    expect(r.ball.seq).toBe(2);
    expect(r.ball.is_legal).toBe(0);
    expect(r.match.score).toBe(5);
    expect(r.match.overs).toBe('0.1');

    // 3. No-ball + 4 batsman runs -> +5 runs, legal balls stays 1 (0.1)
    r = stepMatch('short-match', { extra_type: 'noball', extra_runs: 1, batsman_runs: 4 });
    expect(r.ball.seq).toBe(3);
    expect(r.ball.is_legal).toBe(0);
    expect(r.match.score).toBe(10);
    expect(r.match.overs).toBe('0.1');

    // 4. Leg-bye 2 -> legal balls becomes 2 (0.2)
    r = stepMatch('short-match', { extra_type: 'legbye', extra_runs: 2 });
    expect(r.ball.seq).toBe(4);
    expect(r.ball.is_legal).toBe(1);
    expect(r.match.score).toBe(12);
    expect(r.match.overs).toBe('0.2');

    // 5. Bye 1 -> legal balls becomes 3 (0.3)
    r = stepMatch('short-match', { extra_type: 'bye', extra_runs: 1 });
    expect(r.ball.seq).toBe(5);
    expect(r.ball.is_legal).toBe(1);
    expect(r.match.score).toBe(13);
    expect(r.match.overs).toBe('0.3');

    // 6. Wicket -> legal balls becomes 4 (0.4), wickets becomes 1
    r = stepMatch('short-match', { batsman_runs: 0, is_wicket: true, wicket_type: 'bowled' });
    expect(r.ball.seq).toBe(6);
    expect(r.ball.is_wicket).toBe(1);
    expect(r.match.wickets).toBe(1);
    expect(r.match.overs).toBe('0.4');

    // 7 & 8. Complete the 1-over innings -> transitions to innings 2 with target = 16
    stepMatch('short-match', { batsman_runs: 2 });
    r = stepMatch('short-match', { batsman_runs: 0 });
    expect(r.overCompleted).toBe(true);
    expect(r.inningsEnded).toBe(true);
    expect(r.match.current_innings).toBe(2);
    expect(r.match.target).toBe(16);
    expect(r.match.innings1.runs).toBe(15);
    expect(r.match.innings1.overs).toBe('1.0');
  });

  test('Demo match persists balls, never resets seq across restarts or cycles, and enforces singleton simulator', async () => {
    // Admin simulate endpoint checks
    const fanAttempt = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ action: 'step' });
    expect(fanAttempt.statusCode).toBe(403);

    const adminStep = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'step', delivery: { batsman_runs: 6 } });
    expect(adminStep.statusCode).toBe(200);
    expect(adminStep.body.ball.seq).toBe(1);
    expect(adminStep.body.match.score).toBe(6);

    // Singleton guard test
    const s1 = startMatchSimulator('demo', 2500);
    const s2 = startMatchSimulator('demo', 2500);
    expect(s1).toBe(s2);
    expect(isSimulatorRunning('demo')).toBe(true);
    stopAllSimulators();

    // Verify balls endpoint returns strictly ascending sequence
    const ballsRes = await request(app).get('/api/matches/demo/balls?since=0');
    expect(ballsRes.statusCode).toBe(200);
    expect(ballsRes.body.balls.length).toBe(1);
    expect(ballsRes.body.balls[0].seq).toBe(1);

    // Mark demo as completed and verify next step loops into cycle 2 with seq = 2
    getDb().prepare("UPDATE matches SET status = 'completed' WHERE id = 'demo'").run();
    const cycle2Ball = stepMatch('demo', { batsman_runs: 1 });
    expect(cycle2Ball.ball.seq).toBe(2);
    expect(cycle2Ball.ball.cycle).toBe(2);
    expect(cycle2Ball.match.current_cycle).toBe(2);
    expect(cycle2Ball.match.score).toBe(1);
  });
});
