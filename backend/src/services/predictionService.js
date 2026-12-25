const { getDb, runInTransaction } = require('../db');
const { AppError } = require('../middleware/errorHandler');

const VALID_BUCKETS = ['0-5', '6-10', '11+'];

function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

function calculatePredictionPoints(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const predictedIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const actualIdx = VALID_BUCKETS.indexOf(actualBucket);

  if (predictedIdx === -1 || actualIdx === -1) {
    return { points: 0, actualBucket };
  }

  const diff = Math.abs(predictedIdx - actualIdx);
  let points = 0;
  if (diff === 0) points = 10;
  else if (diff === 1) points = 3;

  return { points, actualBucket };
}

function submitPrediction({ userId, matchId, innings, over, bucket }) {
  const inningsNum = Number(innings);
  const overNum = Number(over);

  if (!Number.isInteger(inningsNum) || (inningsNum !== 1 && inningsNum !== 2)) {
    throw new AppError(400, 'innings must be 1 or 2', 'VALIDATION_ERROR');
  }
  if (!Number.isInteger(overNum) || overNum < 1) {
    throw new AppError(400, 'over must be a positive integer', 'VALIDATION_ERROR');
  }
  if (!VALID_BUCKETS.includes(bucket)) {
    throw new AppError(400, 'bucket must be one of "0-5", "6-10", "11+"', 'VALIDATION_ERROR');
  }

  return runInTransaction((db) => {
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) {
      throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
    }

    if (match.status === 'completed') {
      throw new AppError(409, 'Predictions are closed because the match is completed', 'PREDICTION_LOCKED');
    }
    if (overNum > match.overs_limit) {
      throw new AppError(400, `over cannot exceed match overs_limit (${match.overs_limit})`, 'VALIDATION_ERROR');
    }
    if (inningsNum < match.current_innings) {
      throw new AppError(409, `Innings ${inningsNum} has already finished`, 'PREDICTION_LOCKED');
    }

    if (inningsNum === match.current_innings) {
      const legalBalls =
        inningsNum === 1 ? match.innings1_legal_balls : match.innings2_legal_balls;
      const completedOvers = Math.floor(legalBalls / 6);

      if (overNum <= completedOvers) {
        throw new AppError(409, `Over ${overNum} is already completed and locked`, 'PREDICTION_LOCKED');
      }

      const startedCheck = db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_number = ?'
        )
        .get(match.id, match.current_cycle, inningsNum, overNum);

      if (startedCheck.cnt > 0) {
        throw new AppError(409, `Over ${overNum} has already started and predictions are locked`, 'PREDICTION_LOCKED');
      }
    }

    const duplicate = db
      .prepare(
        'SELECT id FROM predictions WHERE user_id = ? AND match_id = ? AND cycle = ? AND innings = ? AND over_number = ?'
      )
      .get(userId, match.id, match.current_cycle, inningsNum, overNum);

    if (duplicate) {
      throw new AppError(409, 'You have already submitted a prediction for this over', 'DUPLICATE_PREDICTION');
    }

    try {
      const info = db
        .prepare(`
          INSERT INTO predictions (user_id, match_id, cycle, innings, over_number, bucket)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(userId, match.id, match.current_cycle, inningsNum, overNum, bucket);

      return db.prepare('SELECT * FROM predictions WHERE id = ?').get(info.lastInsertRowid);
    } catch (err) {
      if (String(err.message).includes('UNIQUE constraint failed')) {
        throw new AppError(409, 'You have already submitted a prediction for this over', 'DUPLICATE_PREDICTION');
      }
      throw err;
    }
  });
}

function scoreCompletedOverInTx(db, { matchId, cycle, innings, overNumber }) {
  const runsRow = db
    .prepare(
      'SELECT COALESCE(SUM(total_runs), 0) AS over_runs FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_number = ?'
    )
    .get(matchId, cycle, innings, overNumber);

  const actualRuns = runsRow ? runsRow.over_runs : 0;
  const actualBucket = getBucketForRuns(actualRuns);

  const pendingPredictions = db
    .prepare(
      'SELECT id, user_id, bucket FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_number = ? AND points_awarded IS NULL'
    )
    .all(matchId, cycle, innings, overNumber);

  if (pendingPredictions.length === 0) {
    return {
      scoredCount: 0,
      actualRuns,
      actualBucket
    };
  }

  const updateStmt = db.prepare(`
    UPDATE predictions
    SET points_awarded = ?, actual_runs = ?, actual_bucket = ?, scored_at = datetime('now')
    WHERE id = ?
  `);

  for (const pred of pendingPredictions) {
    const { points } = calculatePredictionPoints(pred.bucket, actualRuns);
    updateStmt.run(points, actualRuns, actualBucket, pred.id);
  }

  return {
    scoredCount: pendingPredictions.length,
    actualRuns,
    actualBucket
  };
}

function settleUnplayedOversInInningsTx(db, { matchId, cycle, innings, afterOverNumber }) {
  const info = db
    .prepare(`
      UPDATE predictions
      SET points_awarded = 0, actual_runs = NULL, actual_bucket = NULL, scored_at = datetime('now')
      WHERE match_id = ? AND cycle = ? AND innings = ? AND over_number > ? AND points_awarded IS NULL
    `)
    .run(matchId, cycle, innings, afterOverNumber);

  return {
    voidedCount: Number(info.changes || 0)
  };
}

function getLeaderboard(matchId) {
  const db = getDb();
  const match = db.prepare('SELECT id, current_cycle FROM matches WHERE id = ?').get(matchId);
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const rows = db
    .prepare(`
      SELECT
        u.id AS user_id,
        u.name AS name,
        COALESCE(SUM(COALESCE(p.points_awarded, 0)), 0) AS total_points,
        COUNT(p.id) AS predictions_count,
        SUM(CASE WHEN p.points_awarded IS NOT NULL THEN 1 ELSE 0 END) AS scored_count,
        SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END) AS exact_hits
      FROM predictions p
      INNER JOIN users u ON u.id = p.user_id
      WHERE p.match_id = ?
      GROUP BY u.id, u.name
      ORDER BY total_points DESC, exact_hits DESC, predictions_count ASC, u.id ASC
      LIMIT 50
    `)
    .all(matchId);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    user_id: row.user_id,
    name: row.name,
    total_points: row.total_points,
    predictions_count: row.predictions_count,
    scored_count: row.scored_count,
    exact_hits: row.exact_hits
  }));
}

function getUserPredictions(matchId, userId) {
  const db = getDb();
  const match = db.prepare('SELECT id, current_cycle FROM matches WHERE id = ?').get(matchId);
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  return db
    .prepare(`
      SELECT * FROM predictions
      WHERE match_id = ? AND user_id = ? AND cycle = ?
      ORDER BY innings DESC, over_number DESC
    `)
    .all(matchId, userId, match.current_cycle);
}

module.exports = {
  VALID_BUCKETS,
  getBucketForRuns,
  calculatePredictionPoints,
  submitPrediction,
  scoreCompletedOverInTx,
  settleUnplayedOversInInningsTx,
  getLeaderboard,
  getUserPredictions
};
