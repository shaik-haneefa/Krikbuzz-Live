const path = require('path');
const dotenv = require('dotenv');

const backendRoot = path.resolve(__dirname, '../..');
dotenv.config({ path: path.join(backendRoot, '.env') });
dotenv.config({ path: path.resolve(backendRoot, '../.env') });

function buildConfig(envObj = process.env) {
  const nodeEnv = envObj.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';
  const jwtSecret = envObj.JWT_SECRET || (isProd ? '' : 'krikbuzz-dev-secret-change-in-production-2026');

  if (isProd && (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32)) {
    throw new Error('JWT_SECRET must be at least 32 UTF-8 bytes in production.');
  }

  const rawCorsOrigin = envObj.CORS_ORIGIN;
  if (isProd) {
    const origins = (rawCorsOrigin || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
    if (origins.length === 0 || origins.includes('*')) {
      throw new Error('CORS_ORIGIN must explicitly list allowed origins (wildcard "*" is disallowed) in production.');
    }
  }

  return {
    nodeEnv,
    isProd,
    port: Number(envObj.PORT || 4000),
    host: envObj.HOST || '0.0.0.0',
    dbPath: envObj.DB_PATH
      ? path.resolve(backendRoot, envObj.DB_PATH)
      : path.join(backendRoot, 'data/krikbuzz.db'),
    jwtSecret,
    jwtExpiresIn: envObj.JWT_EXPIRES_IN || '7d',
    corsOrigin: rawCorsOrigin || 'http://localhost:5173',
    geminiApiKey: envObj.GEMINI_API_KEY || '',
    geminiModel: envObj.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    simulatorIntervalMs: Math.max(500, Number(envObj.SIMULATOR_INTERVAL_MS || 2500)),
    enableDemoSimulator: envObj.ENABLE_DEMO_SIMULATOR !== 'false',
    adminSeedEmail: envObj.ADMIN_SEED_EMAIL || 'admin@krikbuzz.live',
    adminSeedPassword: envObj.ADMIN_SEED_PASSWORD || '',
    wsMaxPayloadBytes: Math.max(1024, Number(envObj.WS_MAX_PAYLOAD_BYTES || 16384)),
    wsMaxConnectionsPerIp: Math.max(1, Number(envObj.WS_MAX_CONNECTIONS_PER_IP || 50)),
    wsTrustedProxies: envObj.WS_TRUSTED_PROXIES || ''
  };
}

const config = buildConfig(process.env);
config.buildConfig = buildConfig;

module.exports = config;
