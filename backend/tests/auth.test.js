const request = require('supertest');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');
const { getDb } = require('../src/db');
const config = require('../src/config/env');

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

    // Concurrent duplicate signups must return 201 + 409 (never 500)
    const [c1, c2] = await Promise.all([
      request(app).post('/api/auth/signup').send({
        email: 'race-fan@example.com',
        password: 'SecurePass123',
        name: 'Race Fan'
      }),
      request(app).post('/api/auth/signup').send({
        email: 'race-fan@example.com',
        password: 'SecurePass123',
        name: 'Race Fan'
      })
    ]);
    expect([c1.statusCode, c2.statusCode].sort()).toEqual([201, 409]);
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

  test('P1 JWT security: enforces HS256 algorithm pinning and 32-byte UTF-8 secret in production', async () => {
    const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 1, role: 'fan' })).toString('base64url');
    const noneToken = `${unsignedHeader}.${payload}.`;

    const noneRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${noneToken}`);
    expect(noneRes.statusCode).toBe(401);

    const hs512Token = jwt.sign({ sub: 1, role: 'fan' }, config.jwtSecret, { algorithm: 'HS512' });
    const hs512Res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${hs512Token}`);
    expect(hs512Res.statusCode).toBe(401);

    expect(() =>
      config.buildConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'a'.repeat(31),
        CORS_ORIGIN: 'https://app.example.com'
      })
    ).toThrow(/32 UTF-8 bytes/);

    const validProd = config.buildConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'é'.repeat(16), // 16 chars, 32 UTF-8 bytes
      CORS_ORIGIN: 'https://app.example.com'
    });
    expect(Buffer.byteLength(validProd.jwtSecret, 'utf8')).toBe(32);
  });

  test('P1 Password security: enforces 8+ chars, complexity, 72-byte UTF-8 max on signup, and preserves legacy login', async () => {
    const weakCases = [
      'Pass12', // < 8 chars
      'password123', // missing uppercase
      'PASSWORD123', // missing lowercase
      'PasswordOnly', // missing digit
      'Aa1' + 'x'.repeat(70), // 73 ASCII bytes (> 72)
      'Aa1' + '😀'.repeat(18) // 21 JS chars, 75 UTF-8 bytes (> 72)
    ];

    for (const pw of weakCases) {
      const res = await request(app).post('/api/auth/signup').send({
        email: `weak-${Math.random()}@example.com`,
        password: pw,
        name: 'Weak Test'
      });
      expect(res.statusCode).toBe(400);
    }

    // Exact 72-byte UTF-8 password succeeds
    const maxRes = await request(app).post('/api/auth/signup').send({
      email: 'maxbytes@example.com',
      password: 'Aa1' + 'x'.repeat(69),
      name: 'Max Bytes'
    });
    expect(maxRes.statusCode).toBe(201);

    // Existing account with legacy 6-char password can still log in
    const legacyHash = await bcrypt.hash('legacy', 10);
    getDb()
      .prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'fan')")
      .run('legacy@example.com', legacyHash, 'Legacy User');

    const legacyLogin = await request(app).post('/api/auth/login').send({
      email: 'legacy@example.com',
      password: 'legacy'
    });
    expect(legacyLogin.statusCode).toBe(200);
  });
});
