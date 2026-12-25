const request = require('supertest');
const bcrypt = require('bcrypt');
const http = require('http');
const WebSocket = require('ws');
const { createApp } = require('../src/app');
const { getDb, runInTransaction } = require('../src/db');
const { stepMatch } = require('../src/services/simulator');
const { scoreCompletedOverInTx, settleUnplayedOversInInningsTx } = require('../src/services/predictionService');
const { createWebSocketHub, setActiveHub } = require('../src/ws/hub');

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

  test('P1 Prediction settlement: settles partial-over once and voids unplayed overs on mid-over innings end without touching other innings', async () => {
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'pred-admin@example.com',
      password: 'AdminPass123'
    });

    await request(app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({
        id: 'midover-match',
        title: 'Mid-Over Settlement Cup',
        team_a: 'Mumbai Strikers',
        team_b: 'Bengaluru Royals',
        overs_limit: 2
      });

    // Attach WS hub briefly to verify prediction_scored notification
    const server = http.createServer(app);
    const hub = createWebSocketHub();
    hub.attach(server);
    setActiveHub(hub);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const wsEvents = [];
    const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=midover-match&since=0`);
    await new Promise((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        wsEvents.push(msg);
        if (msg.type === 'sync') resolve();
      });
    });

    // Fan A predicts Innings 1 Over 1 ("6-10"), Over 2 ("11+"), AND Innings 2 Over 1 ("0-5")
    await request(app)
      .post('/api/matches/midover-match/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    await request(app)
      .post('/api/matches/midover-match/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 1, over: 2, bucket: '11+' });
    await request(app)
      .post('/api/matches/midover-match/predictions')
      .set('Authorization', `Bearer ${fanAToken}`)
      .send({ innings: 2, over: 1, bucket: '0-5' });

    // Bowl 8 runs in Over 1 and take 10 wickets mid-over (end Innings 1 at 0.3? simulate 10 wickets!)
    stepMatch('midover-match', { batsman_runs: 4 });
    stepMatch('midover-match', { batsman_runs: 4 });
    // Take 9 wickets on legal balls -> wait: 10 wickets in 2 overs = 12 legal balls; take 8 wickets in over 1? No, 10 wickets needs 10 balls, so over 1 completes at ball 6, over 2 ends at ball 1.4!
    for (let i = 0; i < 4; i += 1) {
      stepMatch('midover-match', { batsman_runs: 0, is_wicket: true, wicket_type: 'bowled' });
    }
    // Now in Over 2 (4 wickets fallen). Fan B predicts nothing, wait: Over 1 had 8 runs ("6-10" -> 10 pts for Fan A!).
    // Add 6 more wickets in Over 2 (wait: Over 2 only has 6 balls! 4+6=10 wickets on 1.6 -> let's test Innings 2 mid-over target chase!)
    // Actually let's finish Innings 1 with 10 runs total (target 11) in Over 2:
    stepMatch('midover-match', { batsman_runs: 2 });
    for (let i = 0; i < 5; i += 1) {
      stepMatch('midover-match', { batsman_runs: 0 });
    }
    // Now Innings 2 started (target = 11)! Fan B predicts Innings 2 Over 1 ("6-10") and Over 2 ("0-5")
    await request(app)
      .post('/api/matches/midover-match/predictions')
      .set('Authorization', `Bearer ${fanBToken}`)
      .send({ innings: 2, over: 1, bucket: '6-10' });
    await request(app)
      .post('/api/matches/midover-match/predictions')
      .set('Authorization', `Bearer ${fanBToken}`)
      .send({ innings: 2, over: 2, bucket: '0-5' });

    // Innings 2 chases target 11 in just 2 balls (6 + 6 = 12 runs = "11+") -> ends mid-over at 0.2!
    stepMatch('midover-match', { batsman_runs: 6 });
    const chaseEnd = stepMatch('midover-match', { batsman_runs: 6 });
    expect(chaseEnd.inningsEnded).toBe(true);
    expect(chaseEnd.overCompleted).toBe(false);

    await new Promise((r) => setTimeout(r, 60));

    // Verify Innings 2 Over 1 got scored once (actual 12 runs -> "11+", Fan A "0-5" = 0 pts, Fan B "6-10" = 3 pts)
    // AND Innings 2 Over 2 got voided (0 pts, actual_bucket = null, actual_runs = null)
    const fanAPreds = (
      await request(app)
        .get('/api/matches/midover-match/predictions/me')
        .set('Authorization', `Bearer ${fanAToken}`)
    ).body.predictions;
    const inn1Ov2 = fanAPreds.find((p) => p.innings === 1 && p.over_number === 2);
    expect(inn1Ov2.points_awarded).toBe(0); // 2 runs ("0-5") vs "11+" = 0 pts
    expect(inn1Ov2.actual_bucket).toBe('0-5');

    const fanBPreds = (
      await request(app)
        .get('/api/matches/midover-match/predictions/me')
        .set('Authorization', `Bearer ${fanBToken}`)
    ).body.predictions;
    const inn2Ov1 = fanBPreds.find((p) => p.innings === 2 && p.over_number === 1);
    const inn2Ov2 = fanBPreds.find((p) => p.innings === 2 && p.over_number === 2);

    expect(inn2Ov1.points_awarded).toBe(3); // "6-10" vs actual 12 ("11+")
    expect(inn2Ov1.actual_runs).toBe(12);
    expect(inn2Ov1.actual_bucket).toBe('11+');

    expect(inn2Ov2.points_awarded).toBe(0);
    expect(inn2Ov2.actual_runs).toBeNull();
    expect(inn2Ov2.actual_bucket).toBeNull();

    // Verify idempotency: re-running settlement awards 0 additional changes
    const repeat = runInTransaction((db) => {
      const s = scoreCompletedOverInTx(db, { matchId: 'midover-match', cycle: 1, innings: 2, overNumber: 1 });
      const v = settleUnplayedOversInInningsTx(db, { matchId: 'midover-match', cycle: 1, innings: 2, afterOverNumber: 1 });
      return { s, v };
    });
    expect(repeat.s.scoredCount).toBe(0);
    expect(repeat.v.voidedCount).toBe(0);

    // Verify prediction_scored WS notification fired for mid-over innings end
    expect(wsEvents.some((e) => e.type === 'prediction_scored' && e.innings === 2 && e.innings_ended === true)).toBe(true);

    // Verify leaderboard matches: Fan A = 10, Fan B = 3
    const lb = (await request(app).get('/api/matches/midover-match/leaderboard')).body.leaderboard;
    expect(lb).toEqual([
      expect.objectContaining({ name: 'Fan Exact', total_points: 10 }),
      expect.objectContaining({ name: 'Fan Close', total_points: 3 })
    ]);

    ws.close();
    hub.close();
    setActiveHub(null);
    await new Promise((r) => server.close(r));
  });
});
