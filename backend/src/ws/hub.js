const { WebSocketServer, WebSocket } = require('ws');
const { URL } = require('url');
const config = require('../config/env');
const { getDb } = require('../db');
const { formatMatchScoreboard } = require('../services/matchFormatter');
const { onBallDelivered } = require('../services/simulator');

function normalizeIp(addr) {
  if (!addr || typeof addr !== 'string') return '';
  const trimmed = addr.trim();
  return trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
}

function createWebSocketHub(options = {}) {
  // matchId -> Set<ClientContext>
  const rooms = new Map();
  // clientIp -> active connection count
  const ipConnections = new Map();
  const maxPayloadBytes = Math.max(1024, Number(options.maxPayloadBytes ?? config.wsMaxPayloadBytes ?? 16384));
  const maxConnectionsPerIp = Math.max(
    1,
    Number(options.maxConnectionsPerIp ?? config.wsMaxConnectionsPerIp ?? 50)
  );
  const trustedProxyRaw = options.trustedProxies ?? config.wsTrustedProxies ?? '';
  const trustedProxySet = new Set(
    String(trustedProxyRaw)
      .split(',')
      .map(normalizeIp)
      .filter(Boolean)
  );

  let wss = null;
  let unsubscribeSimulator = null;
  let heartbeatTimer = null;

  function extractClientIp(req) {
    const remoteIp = normalizeIp(req.socket?.remoteAddress) || 'unknown';
    if (trustedProxySet.size === 0 || !trustedProxySet.has(remoteIp)) {
      return remoteIp;
    }

    const xff = req.headers?.['x-forwarded-for'];
    if (typeof xff !== 'string' || !xff.trim()) {
      return remoteIp;
    }

    const hops = xff.split(',').map(normalizeIp).filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      if (!trustedProxySet.has(hops[i])) {
        return hops[i];
      }
    }
    return hops[0] || remoteIp;
  }

  function addClientToRoom(matchId, client) {
    if (!rooms.has(matchId)) {
      rooms.set(matchId, new Set());
    }
    rooms.get(matchId).add(client);
  }

  function removeClientFromRoom(matchId, client) {
    const room = rooms.get(matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      rooms.delete(matchId);
    }
  }

  function sendJson(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function buildBallPayload(matchId, ball, match, replayed = false) {
    return {
      type: 'ball',
      seq: ball.seq,
      matchId,
      ball,
      match: match || undefined,
      replayed
    };
  }

  function deliverEventToClient(client, payload) {
    if (client.ws.readyState !== WebSocket.OPEN) return;

    if (payload.type === 'ball') {
      if (payload.seq <= client.lastSentSeq) {
        return; // Deduplicate strictly by monotonic sequence
      }
      client.lastSentSeq = payload.seq;
    }

    sendJson(client.ws, payload);
  }

  function broadcastToMatch(matchId, payload) {
    const room = rooms.get(matchId);
    if (!room) return;

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.state === 'replaying') {
        client.pendingQueue.push(payload);
      } else {
        deliverEventToClient(client, payload);
      }
    }
  }

  function broadcastBall(deliveryResult) {
    if (!deliveryResult || !deliveryResult.ball) return;
    const matchId = deliveryResult.ball.match_id;
    const payload = buildBallPayload(matchId, deliveryResult.ball, deliveryResult.match, false);
    broadcastToMatch(matchId, payload);

    if ((deliveryResult.overCompleted || deliveryResult.inningsEnded) && deliveryResult.predictionScoring) {
      broadcastToMatch(matchId, {
        type: 'prediction_scored',
        matchId,
        innings: deliveryResult.completedInnings,
        over: deliveryResult.completedOverNumber,
        actual_runs: deliveryResult.predictionScoring.actualRuns,
        actual_bucket: deliveryResult.predictionScoring.actualBucket,
        scored_count: deliveryResult.predictionScoring.scoredCount,
        voided_count: deliveryResult.predictionScoring.voidedCount || 0,
        innings_ended: Boolean(deliveryResult.inningsEnded)
      });
    }
  }

  function handleConnection(ws, req) {
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url, 'http://localhost');
    } catch (_) {
      ws.close(1008, 'Invalid connection URL');
      return;
    }

    if (parsedUrl.pathname !== '/ws') {
      ws.close(1008, 'Invalid WebSocket path');
      return;
    }

    const matchId = (parsedUrl.searchParams.get('matchId') || '').trim();
    const rawSince = parsedUrl.searchParams.get('since');

    if (!matchId) {
      ws.close(1008, 'matchId query parameter is required');
      return;
    }

    let since = 0;
    if (rawSince !== null && rawSince !== '') {
      const parsedSince = Number(rawSince);
      if (!Number.isInteger(parsedSince) || parsedSince < 0) {
        ws.close(1008, 'since query parameter must be a non-negative integer');
        return;
      }
      since = parsedSince;
    }

    const db = getDb();
    const matchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (!matchRow) {
      ws.close(1008, `Match '${matchId}' not found`);
      return;
    }

    // Enforce per-IP connection limit BEFORE allocating a slot or attaching release handlers
    // so rejected sockets cannot consume or decrement another connection's IP slot.
    const clientIp = extractClientIp(req);
    const activeForIp = ipConnections.get(clientIp) || 0;
    if (activeForIp >= maxConnectionsPerIp) {
      ws.close(1008, 'Too many WebSocket connections from this IP');
      return;
    }

    ipConnections.set(clientIp, activeForIp + 1);
    let slotReleased = false;
    const releaseIpSlot = () => {
      if (slotReleased) return;
      slotReleased = true;
      const current = ipConnections.get(clientIp) || 0;
      if (current <= 1) {
        ipConnections.delete(clientIp);
      } else {
        ipConnections.set(clientIp, current - 1);
      }
    };

    const client = {
      ws,
      matchId,
      clientIp,
      releaseIpSlot,
      state: 'replaying',
      pendingQueue: [],
      lastSentSeq: since,
      isAlive: true
    };

    // Register BEFORE querying DB so no live events are missed during replay
    addClientToRoom(matchId, client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', () => {
      ws.close(1008, 'Unexpected client message');
    });

    ws.on('close', () => {
      releaseIpSlot();
      removeClientFromRoom(matchId, client);
    });

    ws.on('error', () => {
      releaseIpSlot();
      removeClientFromRoom(matchId, client);
    });

    // Step 1: Replay missed balls strictly in ascending seq order.
    // For initial fresh connections (since === 0), bound replay to the active cycle
    // (latest 200 balls) while keeping full seq > since replay for all reconnects (since > 0).
    let missedBalls;
    if (since === 0) {
      missedBalls = db
        .prepare(
          `SELECT * FROM (
             SELECT * FROM balls
             WHERE match_id = ? AND cycle = ?
             ORDER BY seq DESC
             LIMIT 200
           ) ORDER BY seq ASC`
        )
        .all(matchId, matchRow.current_cycle);
    } else {
      missedBalls = db
        .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
        .all(matchId, since);
    }

    for (const ball of missedBalls) {
      deliverEventToClient(client, buildBallPayload(matchId, ball, null, true));
    }

    // If current cycle has 0 balls yet after a rollover, advance watermark to matchRow.last_seq
    if (since === 0 && matchRow.last_seq > client.lastSentSeq) {
      client.lastSentSeq = matchRow.last_seq;
    }

    // Step 2: Drain any live events queued while replay was running
    while (client.pendingQueue.length > 0) {
      const queuedEvent = client.pendingQueue.shift();
      deliverEventToClient(client, queuedEvent);
    }

    // Step 3: Transition safely to live mode
    client.state = 'live';

    // Notify client that initial sync is complete with authoritative match snapshot
    const latestMatchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    sendJson(ws, {
      type: 'sync',
      matchId,
      since,
      replayedCount: missedBalls.length,
      lastSeq: client.lastSentSeq,
      match: formatMatchScoreboard(latestMatchRow)
    });
  }

  function attach(httpServer) {
    wss = new WebSocketServer({
      server: httpServer,
      path: '/ws',
      maxPayload: maxPayloadBytes
    });

    wss.on('connection', handleConnection);
    unsubscribeSimulator = onBallDelivered(broadcastBall);

    heartbeatTimer = setInterval(() => {
      if (!wss) return;
      for (const room of rooms.values()) {
        for (const client of room) {
          if (!client.isAlive) {
            client.releaseIpSlot?.();
            client.ws.terminate();
            removeClientFromRoom(client.matchId, client);
            continue;
          }
          client.isAlive = false;
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          }
        }
      }
    }, 30000);

    if (typeof heartbeatTimer.unref === 'function') {
      heartbeatTimer.unref();
    }

    return wss;
  }

  function getClientCount(matchId) {
    if (matchId) {
      return rooms.get(matchId)?.size || 0;
    }
    let total = 0;
    for (const room of rooms.values()) total += room.size;
    return total;
  }

  function getIpConnectionCount(ip) {
    if (!ip) {
      let total = 0;
      for (const count of ipConnections.values()) total += count;
      return total;
    }
    return ipConnections.get(normalizeIp(ip)) || 0;
  }

  function close() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (unsubscribeSimulator) {
      unsubscribeSimulator();
      unsubscribeSimulator = null;
    }
    if (wss) {
      for (const client of wss.clients) {
        client.terminate();
      }
      wss.close();
      wss = null;
    }
    rooms.clear();
    ipConnections.clear();
  }

  return {
    attach,
    broadcastBall,
    broadcastToMatch,
    getClientCount,
    getIpConnectionCount,
    close
  };
}

// Singleton hub reference so services (chat, commentary, predictions) can broadcast events cleanly
let activeHub = null;

function setActiveHub(hub) {
  activeHub = hub;
}

function getActiveHub() {
  return activeHub;
}

module.exports = {
  createWebSocketHub,
  setActiveHub,
  getActiveHub
};
