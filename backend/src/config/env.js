const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const isProd = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET || (isProd ? '' : 'krikbuzz-dev-secret-change-in-production-2026');

if (isProd && (!jwtSecret || jwtSecret.length < 16)) {
  throw new Error('JWT_SECRET must be set to a strong secret in production.');
}

const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DB_PATH
    ? path.resolve(process.cwd(), process.env.DB_PATH)
    : path.resolve(__dirname, '../../data/krikbuzz.db'),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  simulatorIntervalMs: Math.max(500, Number(process.env.SIMULATOR_INTERVAL_MS || 2500)),
  enableDemoSimulator: process.env.ENABLE_DEMO_SIMULATOR !== 'false',
  adminSeedEmail: process.env.ADMIN_SEED_EMAIL || 'admin@krikbuzz.live',
  adminSeedPassword: process.env.ADMIN_SEED_PASSWORD || ''
};

module.exports = config;
