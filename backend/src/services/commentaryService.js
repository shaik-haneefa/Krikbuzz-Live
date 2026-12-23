const { getDb } = require('../db');
const { generateBallCommentary } = require('./geminiService');

const inFlightTasks = new Set();

async function processCommentaryForBall(ball) {
  if (!ball || !ball.id) return null;

  const { commentary, status } = await generateBallCommentary(ball);

  try {
    const db = getDb();
    const existing = db.prepare('SELECT id FROM balls WHERE id = ?').get(ball.id);
    if (!existing) return null;

    db.prepare(`
      UPDATE balls
      SET ai_commentary = ?, commentary_status = ?
      WHERE id = ?
    `).run(commentary, status, ball.id);

    const { getActiveHub } = require('../ws/hub');
    const hub = getActiveHub();
    if (hub) {
      hub.broadcastToMatch(ball.match_id, {
        type: 'commentary',
        matchId: ball.match_id,
        seq: ball.seq,
        ballId: ball.id,
        commentary,
        status
      });
    }

    return { ballId: ball.id, seq: ball.seq, commentary, status };
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('[Commentary DB update error]:', err.message);
    }
    return null;
  }
}

function scheduleCommentaryForBall(ball) {
  if (!ball || !ball.id) return;

  const task = new Promise((resolve) => {
    setImmediate(async () => {
      try {
        const res = await processCommentaryForBall(ball);
        resolve(res);
      } catch (_) {
        resolve(null);
      }
    });
  });

  inFlightTasks.add(task);
  task.finally(() => {
    inFlightTasks.delete(task);
  });
}

async function flushPendingCommentary() {
  if (inFlightTasks.size === 0) return;
  await Promise.allSettled(Array.from(inFlightTasks));
}

module.exports = {
  scheduleCommentaryForBall,
  processCommentaryForBall,
  flushPendingCommentary
};
