const request = require('supertest');
const bcrypt = require('bcrypt');
const { createApp } = require('../src/app');
const { getDb } = require('../src/db');

describe('Phase 2: Authentication, Roles & Match APIs', () => {
  const app = createApp();
  let fanToken = '';
  let adminToken = '';

  test('POST /api/auth/signup registers a fan and ignores client-supplied role', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      email: 'fan1@example.com',
      password: 'SecurePass123',
      name: 'Cricket Fan',
      role: 'admin'
    });

    expect(res.statusCode).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({
      email: 'fan1@example.com',
      name: 'Cricket Fan',
      role: 'fan'
    });
    expect(res.body.user.password_hash).toBeUndefined();

    fanToken = res.body.token;

    // Verify hashed password in SQLite
    const row = getDb()
      .prepare('SELECT password_hash, role FROM users WHERE email = ?')
      .get('fan1@example.com');
    expect(row.role).toBe('fan');
    expect(row.password_hash).not.toBe('SecurePass123');
    expect(await bcrypt.compare('SecurePass123', row.password_hash)).toBe(true);
  });

  test('POST /api/auth/signup rejects duplicate email and invalid input', async () => {
    const dup = await request(app).post('/api/auth/signup').send({
      email: 'FAN1@example.com',
      password: 'SecurePass123',
      name: 'Duplicate Fan'
    });
    expect(dup.statusCode).toBe(409);

    const bad = await request(app).post('/api/auth/signup').send({
      email: 'not-an-email',
      password: '123',
      name: 'A'
    });
    expect(bad.statusCode).toBe(400);
  });

  test('POST /api/auth/login validates credentials accurately', async () => {
    const ok = await request(app).post('/api/auth/login').send({
      email: 'fan1@example.com',
      password: 'SecurePass123'
    });
    expect(ok.statusCode).toBe(200);
    expect(typeof ok.body.token).toBe('string');
    expect(ok.body.user.role).toBe('fan');

    const wrongPass = await request(app).post('/api/auth/login').send({
      email: 'fan1@example.com',
      password: 'WrongPassword'
    });
    expect(wrongPass.statusCode).toBe(401);

    const unknownUser = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'SecurePass123'
    });
    expect(unknownUser.statusCode).toBe(401);
  });

  test('GET /api/auth/me and PATCH /api/auth/me enforce JWT and block role self-assignment', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.statusCode).toBe(401);

    const badToken = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badToken.statusCode).toBe(401);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(me.statusCode).toBe(200);
    expect(me.body.user.email).toBe('fan1@example.com');

    const escalate = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ name: 'Sneaky Fan', role: 'admin' });
    expect(escalate.statusCode).toBe(403);

    const rename = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ name: 'Updated Fan' });
    expect(rename.statusCode).toBe(200);
    expect(rename.body.user.name).toBe('Updated Fan');
    expect(rename.body.user.role).toBe('fan');
  });

  test('Role authorization enforces admin role for match creation', async () => {
    const noAuth = await request(app).post('/api/matches').send({
      id: 'test-match',
      title: 'Test Match',
      team_a: 'Team A',
      team_b: 'Team B'
    });
    expect(noAuth.statusCode).toBe(401);

    const asFan = await request(app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({
        id: 'test-match',
        title: 'Test Match',
        team_a: 'Team A',
        team_b: 'Team B'
      });
    expect(asFan.statusCode).toBe(403);

    // Promote an explicit admin user in DB for test
    const adminHash = await bcrypt.hash('AdminPass123', 10);
    getDb()
      .prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'admin')")
      .run('admin@example.com', adminHash, 'Admin User');

    const loginAdmin = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123'
    });
    expect(loginAdmin.statusCode).toBe(200);
    adminToken = loginAdmin.body.token;

    const asAdmin = await request(app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        id: 'test-match',
        title: 'Alpha vs Omega',
        team_a: 'Alpha XI',
        team_b: 'Omega XI',
        overs_limit: 20
      });
    expect(asAdmin.statusCode).toBe(201);
    expect(asAdmin.body.match.id).toBe('test-match');
  });

  test('GET /api/matches, /api/matches/:id, and /api/matches/:id/balls work cleanly', async () => {
    const listRes = await request(app).get('/api/matches');
    expect(listRes.statusCode).toBe(200);
    expect(Array.isArray(listRes.body.matches)).toBe(true);
    expect(listRes.body.matches.some((m) => m.id === 'demo')).toBe(true);

    const demoRes = await request(app).get('/api/matches/demo');
    expect(demoRes.statusCode).toBe(200);
    expect(demoRes.body.match.id).toBe('demo');

    const ballsRes = await request(app).get('/api/matches/demo/balls?since=0');
    expect(ballsRes.statusCode).toBe(200);
    expect(ballsRes.body).toEqual({ balls: [] });

    const badSince = await request(app).get('/api/matches/demo/balls?since=-1');
    expect(badSince.statusCode).toBe(400);

    const missingMatch = await request(app).get('/api/matches/nonexistent');
    expect(missingMatch.statusCode).toBe(404);
  });
});
