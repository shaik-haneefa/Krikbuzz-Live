const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { getDb } = require('../db');
const { AppError } = require('./errorHandler');

function sanitizeUser(userRow) {
  if (!userRow) return null;
  return {
    id: userRow.id,
    email: userRow.email,
    name: userRow.name,
    role: userRow.role,
    created_at: userRow.created_at
  };
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role
    },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: config.jwtExpiresIn }
  );
}

function verifyTokenAndLoadUser(token) {
  let decoded;
  try {
    decoded = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch (err) {
    throw new AppError(401, 'Invalid or expired authentication token', 'INVALID_TOKEN');
  }

  const user = getDb()
    .prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?')
    .get(decoded.sub);

  if (!user) {
    throw new AppError(401, 'Authenticated user no longer exists', 'USER_NOT_FOUND');
  }
  return user;
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }
  return parts[1].trim();
}

function authenticate(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(new AppError(401, 'Authentication required', 'AUTH_REQUIRED'));
  }
  try {
    req.user = verifyTokenAndLoadUser(token);
    return next();
  } catch (err) {
    return next(err);
  }
}

function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    req.user = verifyTokenAndLoadUser(token);
  } catch (_) {
    req.user = null;
  }
  return next();
}

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required', 'AUTH_REQUIRED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'Insufficient permissions for this action', 'FORBIDDEN'));
    }
    return next();
  };
}

module.exports = {
  sanitizeUser,
  signToken,
  verifyTokenAndLoadUser,
  authenticate,
  optionalAuth,
  requireRole
};
