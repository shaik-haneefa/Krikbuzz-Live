const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'krikbuzz-test-'));
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key-for-jest-runs-2026';
process.env.ENABLE_DEMO_SIMULATOR = 'false';
process.env.DB_PATH = path.join(tmpDir, 'test.db');

const { closeDb } = require('../src/db');
const { seed } = require('../src/db/seed');
const { flushPendingCommentary } = require('../src/services/commentaryService');

beforeAll(async () => {
  await seed();
});

afterAll(async () => {
  await flushPendingCommentary();
  closeDb();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (_) {
    // Ignore cleanup errors on Windows file locks
  }
});
