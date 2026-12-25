const express = require('express');
const { getDb } = require('../db');
const { AppError } = require('../middleware/errorHandler');
const { authenticate, optionalAuth, requireRole } = require('../middleware/auth');
const { apiRateLimiter, createUserRateLimitMiddleware } = require('../middleware/rateLimit');
const { formatMatchScoreboard } = require('../services/matchFormatter');
const {
  submitPrediction,
  getLeaderboard,
  getUserPredictions
} = require('../services/predictionService');
const { postChatMessage, getRecentChatMessages } = require('../services/chatService');
const { computeAuthoritativeMatchStats } = require('../services/matchStatsService');
const { answerMatchQuestion } = require('../services/geminiService');
const { getRoster } = require('../services/scoringEngine');
const {
  stepMatch,
  startMatchSimulator,
  stopMatchSimulator,
  isSimulatorRunning,
  resetCycle
} = require('../services/simulator');

const router = express.Router();

function requireMatch(matchId) {
  const match = getDb().prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }
  return match;
}

router.get('/', (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM matches ORDER BY is_demo DESC, created_at DESC')
    .all();

  res.status(200).json({
    matches: rows.map(formatMatchScoreboard)
  });
});

router.post('/', authenticate, requireRole('admin'), (req, res, next) => {
  try {
    const id = typeof req.body?.id === 'string' ? req.body.id.trim().toLowerCase() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const teamA = typeof req.body?.team_a === 'string' ? req.body.team_a.trim() : '';
    const teamB = typeof req.body?.team_b === 'string' ? req.body.team_b.trim() : '';
    const teamAShort =
      typeof req.body?.team_a_short === 'string'
        ? req.body.team_a_short.trim().toUpperCase().slice(0, 5)
        : teamA.slice(0, 3).toUpperCase();
    const teamBShort =
      typeof req.body?.team_b_short === 'string'
        ? req.body.team_b_short.trim().toUpperCase().slice(0, 5)
        : teamB.slice(0, 3).toUpperCase();
    const venue = typeof req.body?.venue === 'string' ? req.body.venue.trim() : 'National Cricket Ground';
    const oversLimit = Number(req.body?.overs_limit || 20);

    if (!id || !/^[a-z0-9_-]{2,40}$/.test(id)) {
      throw new AppError(400, 'Match id must be 2-40 lowercase alphanumeric/dash/underscore chars', 'VALIDATION_ERROR');
    }
    if (!title || !teamA || !teamB || teamA === teamB) {
      throw new AppError(400, 'Valid title and two distinct team names are required', 'VALIDATION_ERROR');
    }
    if (!Number.isInteger(oversLimit) || oversLimit < 1 || oversLimit > 50) {
      throw new AppError(400, 'overs_limit must be an integer between 1 and 50', 'VALIDATION_ERROR');
    }

    const db = getDb();
    const exists = db.prepare('SELECT id FROM matches WHERE id = ?').get(id);
    if (exists) {
      throw new AppError(409, `Match '${id}' already exists`, 'MATCH_EXISTS');
    }

    const battingRoster = getRoster(teamA);
    const bowlingRoster = getRoster(teamB);

    db.prepare(`
      INSERT INTO matches (
        id, title, format, overs_limit, team_a, team_b, team_a_short, team_b_short,
        venue, status, current_cycle, current_innings, batting_team, bowling_team,
        striker, non_striker, current_bowler, is_demo
      ) VALUES (?, ?, 'T20', ?, ?, ?, ?, ?, ?, 'live', 1, 1, ?, ?, ?, ?, ?, 0)
    `).run(
      id,
      title,
      oversLimit,
      teamA,
      teamB,
      teamAShort,
      teamBShort,
      venue,
      teamA,
      teamB,
      battingRoster.batters[0],
      battingRoster.batters[1],
      bowlingRoster.bowlers[0]
    );

    const created = db.prepare('SELECT * FROM matches WHERE id = ?').get(id);
    return res.status(201).json({ match: formatMatchScoreboard(created) });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', (req, res, next) => {
  try {
    const match = requireMatch(req.params.id);
    return res.status(200).json({ match: formatMatchScoreboard(match) });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/balls', (req, res, next) => {
  try {
    const match = requireMatch(req.params.id);
    const rawSince = req.query.since;
    const cycleParam = req.query.cycle;
    const rawLimit = req.query.limit;
    let since = 0;

    if (rawSince !== undefined && rawSince !== '') {
      const parsed = Number(rawSince);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new AppError(400, 'Query parameter "since" must be a non-negative integer', 'VALIDATION_ERROR');
      }
      since = parsed;
    }

    let limit = null;
    if (rawLimit !== undefined && rawLimit !== '') {
      const parsedLimit = Number(rawLimit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500) {
        throw new AppError(400, 'Query parameter "limit" must be an integer between 1 and 500', 'VALIDATION_ERROR');
      }
      limit = parsedLimit;
    }

    const db = getDb();
    let balls;

    if (cycleParam === 'current') {
      if (limit !== null) {
        balls = db
          .prepare(
            `SELECT * FROM (
               SELECT * FROM balls
               WHERE match_id = ? AND cycle = ? AND seq > ?
               ORDER BY seq DESC
               LIMIT ?
             ) ORDER BY seq ASC`
          )
          .all(match.id, match.current_cycle, since, limit);
      } else {
        balls = db
          .prepare(
            'SELECT * FROM balls WHERE match_id = ? AND cycle = ? AND seq > ? ORDER BY seq ASC'
          )
          .all(match.id, match.current_cycle, since);
      }
    } else if (limit !== null) {
      balls = db
        .prepare(
          `SELECT * FROM (
             SELECT * FROM balls
             WHERE match_id = ? AND seq > ?
             ORDER BY seq DESC
             LIMIT ?
           ) ORDER BY seq ASC`
        )
        .all(match.id, since, limit);
    } else {
      balls = db
        .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
        .all(match.id, since);
    }

    return res.status(200).json({ balls });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/simulate', authenticate, requireRole('admin'), (req, res, next) => {
  try {
    const match = requireMatch(req.params.id);
    const action = typeof req.body?.action === 'string' ? req.body.action : 'step';

    if (action === 'start') {
      const intervalMs = req.body?.intervalMs ? Number(req.body.intervalMs) : undefined;
      startMatchSimulator(match.id, intervalMs);
      return res.status(200).json({
        status: 'started',
        running: true,
        match: formatMatchScoreboard(requireMatch(match.id))
      });
    }

    if (action === 'stop') {
      stopMatchSimulator(match.id);
      return res.status(200).json({
        status: 'stopped',
        running: false,
        match: formatMatchScoreboard(requireMatch(match.id))
      });
    }

    if (action === 'reset_cycle') {
      const updated = resetCycle(match.id);
      return res.status(200).json({
        status: 'cycle_reset',
        running: isSimulatorRunning(match.id),
        match: formatMatchScoreboard(updated)
      });
    }

    if (action === 'step') {
      const result = stepMatch(match.id, req.body?.delivery || null);
      return res.status(200).json({
        status: 'delivered',
        running: isSimulatorRunning(match.id),
        ball: result.ball,
        match: result.match
      });
    }

    throw new AppError(400, 'Invalid simulate action. Use step, start, stop, or reset_cycle', 'VALIDATION_ERROR');
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/predictions', authenticate, (req, res, next) => {
  try {
    const prediction = submitPrediction({
      userId: req.user.id,
      matchId: req.params.id,
      innings: req.body?.innings,
      over: req.body?.over,
      bucket: req.body?.bucket
    });

    return res.status(201).json({ prediction });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/predictions/me', authenticate, (req, res, next) => {
  try {
    const predictions = getUserPredictions(req.params.id, req.user.id);
    return res.status(200).json({ predictions });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/leaderboard', (req, res, next) => {
  try {
    const leaderboard = getLeaderboard(req.params.id);
    return res.status(200).json({
      matchId: req.params.id,
      leaderboard
    });
  } catch (err) {
    return next(err);
  }
});

const chatRateLimit = createUserRateLimitMiddleware({
  maxRequests: 5,
  windowMs: 10000,
  keyPrefix: 'chat'
});

router.get('/:id/chat', (req, res, next) => {
  try {
    const messages = getRecentChatMessages(req.params.id, req.query.limit);
    return res.status(200).json({ messages });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/chat', authenticate, chatRateLimit, async (req, res, next) => {
  try {
    const message = await postChatMessage({
      matchId: req.params.id,
      user: req.user,
      text: req.body?.text
    });
    return res.status(201).json({ message });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/stats', (req, res, next) => {
  try {
    const stats = computeAuthoritativeMatchStats(req.params.id);
    return res.status(200).json(stats);
  } catch (err) {
    return next(err);
  }
});

const askRateLimit = createUserRateLimitMiddleware({
  limiter: apiRateLimiter,
  maxRequests: Number(process.env.ASK_RATE_LIMIT_MAX || 15),
  windowMs: Number(process.env.ASK_RATE_LIMIT_WINDOW_MS || 60000),
  keyPrefix: 'ask'
});

router.post('/:id/ask', optionalAuth, askRateLimit, async (req, res, next) => {
  try {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 400) {
      throw new AppError(400, 'question must be a non-empty string (max 400 chars)', 'VALIDATION_ERROR');
    }

    const stats = computeAuthoritativeMatchStats(req.params.id);
    const answer = await answerMatchQuestion(question, stats);

    return res.status(200).json({
      answer
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = {
  router,
  requireMatch
};
