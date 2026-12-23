const bcrypt = require('bcrypt');
const config = require('../config/env');
const { getDb } = require('./index');
const { migrate } = require('./migrate');

const DEMO_MATCH = {
  id: 'demo',
  title: 'Mumbai Strikers vs Bengaluru Royals — Live T20 Showdown',
  format: 'T20',
  overs_limit: 20,
  team_a: 'Mumbai Strikers',
  team_b: 'Bengaluru Royals',
  team_a_short: 'MS',
  team_b_short: 'BR',
  venue: 'Marine Drive Cricket Stadium',
  status: 'live',
  current_cycle: 1,
  current_innings: 1,
  batting_team: 'Mumbai Strikers',
  bowling_team: 'Bengaluru Royals',
  striker: 'Aarav Sharma',
  non_striker: 'Rohan Verma',
  current_bowler: 'Vikram Nair',
  is_demo: 1
};

async function seed() {
  migrate();
  const db = getDb();

  const existingDemo = db.prepare('SELECT id FROM matches WHERE id = ?').get(DEMO_MATCH.id);
  if (!existingDemo) {
    db.prepare(`
      INSERT INTO matches (
        id, title, format, overs_limit, team_a, team_b, team_a_short, team_b_short,
        venue, status, current_cycle, current_innings, batting_team, bowling_team,
        striker, non_striker, current_bowler, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      DEMO_MATCH.id,
      DEMO_MATCH.title,
      DEMO_MATCH.format,
      DEMO_MATCH.overs_limit,
      DEMO_MATCH.team_a,
      DEMO_MATCH.team_b,
      DEMO_MATCH.team_a_short,
      DEMO_MATCH.team_b_short,
      DEMO_MATCH.venue,
      DEMO_MATCH.status,
      DEMO_MATCH.current_cycle,
      DEMO_MATCH.current_innings,
      DEMO_MATCH.batting_team,
      DEMO_MATCH.bowling_team,
      DEMO_MATCH.striker,
      DEMO_MATCH.non_striker,
      DEMO_MATCH.current_bowler,
      DEMO_MATCH.is_demo
    );
  }

  if (config.adminSeedPassword) {
    const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(config.adminSeedEmail);
    if (!existingAdmin) {
      const hash = await bcrypt.hash(config.adminSeedPassword, 10);
      db.prepare(`
        INSERT INTO users (email, password_hash, name, role)
        VALUES (?, ?, ?, 'admin')
      `).run(config.adminSeedEmail, hash, 'Match Admin');
    }
  }
}

if (require.main === module) {
  seed()
    .then(() => {
      console.log('Database seed completed.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Database seed failed:', err.message);
      process.exit(1);
    });
}

module.exports = { seed, DEMO_MATCH };
