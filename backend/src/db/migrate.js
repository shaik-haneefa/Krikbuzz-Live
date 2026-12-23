const fs = require('fs');
const path = require('path');
const { getDb } = require('./index');

function migrate() {
  const db = getDb();
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);
  return db;
}

if (require.main === module) {
  migrate();
  console.log('Database migration completed.');
}

module.exports = { migrate };
