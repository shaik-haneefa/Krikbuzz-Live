const config = require('../config/env');
const { recordNextDelivery, resetDemoMatchForNewCycle } = require('./scoringEngine');
const { scheduleCommentaryForBall } = require('./commentaryService');
const { getDb, runInTransaction } = require('../db');

// Global singleton guard prevents duplicate intervals across repeated imports or hot reloads
if (!globalThis.__krikbuzzSimulators) {
  globalThis.__krikbuzzSimulators = new Map();
}
if (!globalThis.__krikbuzzDeliveryListeners) {
  globalThis.__krikbuzzDeliveryListeners = new Set();
}

const simulators = globalThis.__krikbuzzSimulators;
const deliveryListeners = globalThis.__krikbuzzDeliveryListeners;

function onBallDelivered(listener) {
  deliveryListeners.add(listener);
  return () => deliveryListeners.delete(listener);
}

function emitDeliveryResult(result) {
  for (const listener of deliveryListeners) {
    try {
      listener(result);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.error('[Simulator listener error]:', err.message);
      }
    }
  }
}

function stepMatch(matchId = 'demo', customDelivery = null) {
  const result = recordNextDelivery(matchId, customDelivery);
  // Persisted BEFORE broadcasting/notifying listeners
  emitDeliveryResult(result);
  // Asynchronous AI commentary generation never blocks live ball delivery
  scheduleCommentaryForBall(result.ball);
  return result;
}

function startMatchSimulator(matchId = 'demo', intervalMs = config.simulatorIntervalMs) {
  if (simulators.has(matchId)) {
    return simulators.get(matchId);
  }

  const effectiveInterval = Math.min(3000, Math.max(250, Number(intervalMs) || 2500));
  let isTicking = false;

  const timer = setInterval(() => {
    if (isTicking) return;
    isTicking = true;
    try {
      stepMatch(matchId);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.error(`[Simulator:${matchId}] tick failed:`, err.message);
      }
    } finally {
      isTicking = false;
    }
  }, effectiveInterval);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  const entry = {
    matchId,
    intervalMs: effectiveInterval,
    timer
  };
  simulators.set(matchId, entry);
  return entry;
}

function stopMatchSimulator(matchId = 'demo') {
  const entry = simulators.get(matchId);
  if (!entry) return false;
  clearInterval(entry.timer);
  simulators.delete(matchId);
  return true;
}

function stopAllSimulators() {
  for (const [id, entry] of simulators.entries()) {
    clearInterval(entry.timer);
    simulators.delete(id);
  }
}

function isSimulatorRunning(matchId = 'demo') {
  return simulators.has(matchId);
}

function resetCycle(matchId) {
  return runInTransaction((db) => {
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!match) return null;
    return resetDemoMatchForNewCycle(db, match);
  });
}

module.exports = {
  stepMatch,
  startMatchSimulator,
  stopMatchSimulator,
  stopAllSimulators,
  isSimulatorRunning,
  resetCycle,
  onBallDelivered
};
