PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'T20',
  overs_limit INTEGER NOT NULL DEFAULT 20 CHECK (overs_limit >= 1 AND overs_limit <= 50),
  team_a TEXT NOT NULL,
  team_b TEXT NOT NULL,
  team_a_short TEXT NOT NULL,
  team_b_short TEXT NOT NULL,
  venue TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('upcoming', 'live', 'innings_break', 'completed')),
  current_cycle INTEGER NOT NULL DEFAULT 1,
  current_innings INTEGER NOT NULL DEFAULT 1 CHECK (current_innings IN (1, 2)),
  batting_team TEXT NOT NULL,
  bowling_team TEXT NOT NULL,
  innings1_runs INTEGER NOT NULL DEFAULT 0,
  innings1_wickets INTEGER NOT NULL DEFAULT 0,
  innings1_legal_balls INTEGER NOT NULL DEFAULT 0,
  innings2_runs INTEGER NOT NULL DEFAULT 0,
  innings2_wickets INTEGER NOT NULL DEFAULT 0,
  innings2_legal_balls INTEGER NOT NULL DEFAULT 0,
  target INTEGER,
  result_text TEXT,
  striker TEXT,
  non_striker TEXT,
  current_bowler TEXT,
  last_seq INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS balls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle INTEGER NOT NULL DEFAULT 1,
  seq INTEGER NOT NULL,
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_number INTEGER NOT NULL CHECK (over_number >= 1),
  ball_in_over INTEGER NOT NULL CHECK (ball_in_over >= 1 AND ball_in_over <= 6),
  over_display TEXT NOT NULL,
  batsman TEXT NOT NULL,
  non_striker TEXT NOT NULL,
  bowler TEXT NOT NULL,
  batsman_runs INTEGER NOT NULL DEFAULT 0,
  extra_runs INTEGER NOT NULL DEFAULT 0,
  total_runs INTEGER NOT NULL DEFAULT 0,
  extra_type TEXT CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye') OR extra_type IS NULL),
  is_legal INTEGER NOT NULL DEFAULT 1 CHECK (is_legal IN (0, 1)),
  is_four INTEGER NOT NULL DEFAULT 0 CHECK (is_four IN (0, 1)),
  is_six INTEGER NOT NULL DEFAULT 0 CHECK (is_six IN (0, 1)),
  is_wicket INTEGER NOT NULL DEFAULT 0 CHECK (is_wicket IN (0, 1)),
  wicket_type TEXT,
  dismissed_player TEXT,
  team_runs INTEGER NOT NULL DEFAULT 0,
  team_wickets INTEGER NOT NULL DEFAULT 0,
  team_overs TEXT NOT NULL,
  run_rate REAL NOT NULL DEFAULT 0,
  event_label TEXT NOT NULL,
  ai_commentary TEXT,
  commentary_status TEXT NOT NULL DEFAULT 'pending' CHECK (commentary_status IN ('pending', 'completed', 'fallback')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_over ON balls(match_id, cycle, innings, over_number);

CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  cycle INTEGER NOT NULL DEFAULT 1,
  innings INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_number INTEGER NOT NULL CHECK (over_number >= 1),
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points_awarded INTEGER,
  actual_runs INTEGER,
  actual_bucket TEXT CHECK (actual_bucket IN ('0-5', '6-10', '11+') OR actual_bucket IS NULL),
  scored_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, match_id, cycle, innings, over_number)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_lookup ON predictions(match_id, cycle, innings, over_number);
CREATE INDEX IF NOT EXISTS idx_predictions_leaderboard ON predictions(match_id, points_awarded);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL DEFAULT 'fan',
  text TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_chat_match_id ON chat_messages(match_id, id DESC);
