const express = require('express');
const bcrypt = require('bcrypt');
const { getDb } = require('../db');
const { AppError } = require('../middleware/errorHandler');
const { authenticate, sanitizeUser, signToken } = require('../middleware/auth');
const { apiRateLimiter, createUserRateLimitMiddleware } = require('../middleware/rateLimit');

const router = express.Router();

const authRateLimit = createUserRateLimitMiddleware({
  limiter: apiRateLimiter,
  maxRequests: process.env.NODE_ENV === 'test' ? 200 : 30,
  windowMs: 60000,
  keyPrefix: 'auth'
});

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_COMPLEXITY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

router.post('/signup', authRateLimit, async (req, res, next) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

    if (!rawEmail || !EMAIL_REGEX.test(rawEmail)) {
      throw new AppError(400, 'A valid email address is required', 'VALIDATION_ERROR');
    }
    if (password.length < 8) {
      throw new AppError(400, 'Password must be at least 8 characters long', 'VALIDATION_ERROR');
    }
    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new AppError(400, 'Password must not exceed 72 UTF-8 bytes', 'VALIDATION_ERROR');
    }
    if (!PASSWORD_COMPLEXITY_REGEX.test(password)) {
      throw new AppError(
        400,
        'Password must include at least one uppercase letter, one lowercase letter, and one number',
        'VALIDATION_ERROR'
      );
    }
    if (!name || name.length < 2 || name.length > 80) {
      throw new AppError(400, 'Name must be between 2 and 80 characters', 'VALIDATION_ERROR');
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(rawEmail);
    if (existing) {
      throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Always force role = 'fan' regardless of any client-supplied role field
    const info = db
      .prepare(`
        INSERT INTO users (email, password_hash, name, role)
        VALUES (?, ?, ?, 'fan')
      `)
      .run(rawEmail, passwordHash, name);

    const userRow = db
      .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
      .get(info.lastInsertRowid);

    const user = sanitizeUser(userRow);
    const token = signToken(user);

    return res.status(201).json({ token, user });
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed')) {
      return next(new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS'));
    }
    return next(err);
  }
});

router.post('/login', authRateLimit, async (req, res, next) => {
  try {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawEmail || !password) {
      throw new AppError(400, 'Email and password are required', 'VALIDATION_ERROR');
    }

    const db = getDb();
    const userRow = db
      .prepare('SELECT id, email, password_hash, name, role, created_at FROM users WHERE email = ?')
      .get(rawEmail);

    if (!userRow) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const passwordValid = await bcrypt.compare(password, userRow.password_hash);
    if (!passwordValid) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = sanitizeUser(userRow);
    const token = signToken(user);

    return res.status(200).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', authenticate, (req, res) => {
  res.status(200).json({ user: sanitizeUser(req.user) });
});

router.patch('/me', authenticate, (req, res, next) => {
  try {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'role')) {
      throw new AppError(403, 'Role cannot be modified via profile update', 'ROLE_IMMUTABLE');
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length < 2 || name.length > 80) {
      throw new AppError(400, 'Name must be between 2 and 80 characters', 'VALIDATION_ERROR');
    }

    const db = getDb();
    db.prepare("UPDATE users SET name = ?, updated_at = datetime('now') WHERE id = ?").run(
      name,
      req.user.id
    );

    const updated = db
      .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
      .get(req.user.id);

    return res.status(200).json({ user: sanitizeUser(updated) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
