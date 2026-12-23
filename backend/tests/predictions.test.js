const request = require('supertest');
const bcrypt = require('bcrypt');
const { createApp } = require('../src/app');
const { getDb } = require('../src/db');
const { stepMatch } = require('../src/services/simulator');

describe('Phase 5: Predictions, Locking, Scoring & Leaderboard', () => {
  const app = createApp();
  let fanAToken = '';
  let fanBToken = '';
  let fanCToken = '';

  beforeAll(async () => {
    const db = getDb();
    const adminHash = await bcrypt.hash('AdminPass123', 10);
    db.prepare(
      "INSERT OR IGNORE INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'admin')"
    ).run('pred-admin@example.com', adminHash, 'Pred Admin');

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'pred-admin@example.com',
      password: 'AdminPass123'
    });

    await request(app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({
        id: 'pred-match',
        title: 'Prediction Cup',
        team_a: 'Mumbai Strikers',
        team_b: 'Bengaluru Royals',
        overs_limit: 5
      });

    const sA = await request(app).post('/api/auth/signup').send({
      email: 'pred-a@example.com',
      password: 'SecurePass123',
      name: 'Fan Exact'
    });
    fanAToken = sA.body.token;

    const sB = await request(app).post('/api/auth/signup').send({
      email: 'pred-b@example.com',
      password: 'SecurePass123',
      name: 'Fan Close'
    });
    fanBToken = sB.body.token;

    const sC = await request(app).post('/api/auth/signup').send({
      email: 'pred-c@example.com',
      password: 'SecurePass123',
      name: 'Fan Far'
    });
    fanCToken = sC.body.token;
  });

  test('Validates auth, buckets, duplicate prevention, and over locking', async () => {
    const noAuth = await request(app)
      .post('/api/matches/pred-match/predictions')
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(noAuth.statusCode).toBe(401);

    const badBucket = await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 1, over: 1, bucket: '15+' });
    expect(badBucket.statusCode).toBe(400);

    // Over 1 has not started -> predictions allowed
    const pA = await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(pA.statusCode).toBe(201);

    // Duplicate prevention
    const dup = await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dup.statusCode).toBe(409);

    await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanBToken}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });

    // Start over 1 with a wide delivery -> over 1 is now locked!
    stepMatch('pred-match', { extra_type: 'wide', extra_runs: 1 });

    const lockedAttempt = await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanCToken}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    expect(lockedAttempt.statusCode).toBe(409);
    expect(lockedAttempt.body.code).toBe('PREDICTION_LOCKED');

    // Over 2 has not started yet -> open!
    const pOver2C = await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanCToken}`)
      .send({ innings: 1, over: 2, bucket: '11+' });
    expect(pOver2C.statusCode).toBe(201);

    await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });

    await request(app)
      .post('/api/matches/pred-match/predictions')
      .set('Authorization', `Bearer ${fanBToken}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
  });

  test('Scores 10 / 3 / 0 points accurately on over completion and ranks leaderboard', async () => {
    // Over 1 already had 1 wide (1 run). Add 6 legal balls totaling +7 runs = 8 runs total ("6-10")
    stepMatch('pred-match', { batsman_runs: 4 });
    stepMatch('pred-match', { batsman_runs: 1 });
    stepMatch('pred-match', { batsman_runs: 1 });
    stepMatch('pred-match', { batsman_runs: 1 });
    stepMatch('pred-match', { batsman_runs: 0 });
    const over1End = stepMatch('pred-match', { batsman_runs: 0 });

    expect(over1End.overCompleted).toBe(true);
    expect(over1End.predictionScoring.actualRuns).toBe(8);
    expect(over1End.predictionScoring.actualBucket).toBe('6-10');

    // Over 2: 6 legal balls totaling 2 runs ("0-5")
    stepMatch('pred-match', { batsman_runs: 1 });
    stepMatch('pred-match', { batsman_runs: 1 });
    stepMatch('pred-match', { batsman_runs: 0 });
    stepMatch('pred-match', { batsman_runs: 0 });
    stepMatch('pred-match', { batsman_runs: 0 });
    const over2End = stepMatch('pred-match', { batsman_runs: 0 });

    expect(over2End.overCompleted).toBe(true);
    expect(over2End.predictionScoring.actualRuns).toBe(2);
    expect(over2End.predictionScoring.actualBucket).toBe('0-5');

    // Check Fan Exact (10 + 10 = 20), Fan Close (3 + 3 = 6), Fan Far (0)
    const lbRes = await request(app).get('/api/matches/pred-match/leaderboard');
    expect(lbRes.statusCode).toBe(200);
    expect(lbRes.body.leaderboard).toEqual([
      expect.objectContaining({ name: 'Fan Exact', total_points: 20, exact_hits: 2, rank: 1 }),
      expect.objectContaining({ name: 'Fan Close', total_points: 6, exact_hits: 0, rank: 2 }),
      expect.objectContaining({ name: 'Fan Far', total_points: 0, exact_hits: 0, rank: 3 })
    ]);

    const myPreds = await request(app)
      .get('/api/matches/pred-match/predictions/me')
      .set('Authorization', `Bearer ${fanAToken}`);
    expect(myPreds.statusCode).toBe(200);
    expect(myPreds.body.predictions.length).toBe(2);
    expect(myPreds.body.predictions.every((p) => p.points_awarded === 10)).toBe(true);
  });
});
