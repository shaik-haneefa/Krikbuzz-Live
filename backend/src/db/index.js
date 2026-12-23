const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config/env');

let dbInstance = null;
let currentDbPath = null;

function createDatabase(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

function getDb() {
  const targetPath = process.env.DB_PATH || config.dbPath;
  if (!dbInstance || currentDbPath !== targetPath) {
    if (dbInstance) {
      try {
        dbInstance.close();
      } catch (_) {
        // Ignore close errors during re-init
      }
    }
    dbInstance = createDatabase(targetPath);
    currentDbPath = targetPath;
  }
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentDbPath = null;
  }
}

function runInTransaction(fn) {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch (_) {
      // Ignore rollback failure if transaction already aborted
    }
    throw err;
  }
}

module.exports = {
  getDb,
  closeDb,
  runInTransaction
};
