const http = require('http');
const WebSocket = require('ws');
const { createApp } = require('../src/app');
const { createWebSocketHub, setActiveHub } = require('../src/ws/hub');
const { stepMatch } = require('../src/services/simulator');

function openWs(url) {
  return new Promise((resolve, reject) => {
    const messages = [];
    const ws = new WebSocket(url);
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()));
    });
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

function waitForCondition(fn, timeoutMs = 3000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (fn()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for WebSocket condition'));
      }
    }, 15);
  });
}

describe('Phase 4: WebSocket Hub, Broadcast & Reconnect Replay', () => {
  let server;
  let hub;
  let baseUrl;

  beforeAll((done) => {
    const app = createApp();
    server = http.createServer(app);
    hub = createWebSocketHub();
    hub.attach(server);
    setActiveHub(hub);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `ws://127.0.0.1:${addr.port}/ws`;
      done();
    });
  });

  afterAll((done) => {
    hub.close();
    setActiveHub(null);
    server.close(done);
  });

  test('Rejects unknown matchId and negative since with close code 1008', async () => {
    await new Promise((resolve) => {
      const ws = new WebSocket(`${baseUrl}?matchId=unknown-match&since=0`);
      ws.once('close', (code) => {
        expect(code).toBe(1008);
        resolve();
      });
    });

    await new Promise((resolve) => {
      const ws = new WebSocket(`${baseUrl}?matchId=demo&since=-5`);
      ws.once('close', (code) => {
        expect(code).toBe(1008);
        resolve();
      });
    });
  });

  test('Broadcasts ball events to multiple connected clients within 1 second', async () => {
    const c1 = await openWs(`${baseUrl}?matchId=demo&since=0`);
    const c2 = await openWs(`${baseUrl}?matchId=demo&since=0`);

    await waitForCondition(
      () =>
        c1.messages.some((m) => m.type === 'sync') &&
        c2.messages.some((m) => m.type === 'sync')
    );

    const startTime = Date.now();
    const res1 = stepMatch('demo', { batsman_runs: 4 });
    const res2 = stepMatch('demo', { batsman_runs: 1 });

    await waitForCondition(() => {
      const b1 = c1.messages.filter((m) => m.type === 'ball');
      const b2 = c2.messages.filter((m) => m.type === 'ball');
      return b1.length >= 2 && b2.length >= 2;
    });
    const elapsed = Date.now() - startTime;
    expect(elapsed).toBeLessThan(1000);

    const c1Balls = c1.messages.filter((m) => m.type === 'ball');
    const c2Balls = c2.messages.filter((m) => m.type === 'ball');

    expect(c1Balls.map((m) => m.seq)).toEqual([res1.ball.seq, res2.ball.seq]);
    expect(c2Balls.map((m) => m.seq)).toEqual([res1.ball.seq, res2.ball.seq]);

    c1.ws.close();
    c2.ws.close();
  });

  test('Reconnecting client receives every missed ball in ascending seq order without duplicates', async () => {
    const c1 = await openWs(`${baseUrl}?matchId=demo&since=0`);
    await waitForCondition(() => c1.messages.some((m) => m.type === 'sync'));

    const initialSeqs = c1.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    const lastSeenSeq = initialSeqs[initialSeqs.length - 1] || 0;
    c1.ws.close();

    // Generate 3 missed balls while disconnected
    const m1 = stepMatch('demo', { batsman_runs: 2 });
    const m2 = stepMatch('demo', { extra_type: 'wide', extra_runs: 1 });
    const m3 = stepMatch('demo', { batsman_runs: 6 });

    // Reconnect passing since=lastSeenSeq
    const c2 = await openWs(`${baseUrl}?matchId=demo&since=${lastSeenSeq}`);
    await waitForCondition(() => c2.messages.some((m) => m.type === 'sync'));

    // Also deliver one live ball right after reconnect
    const live = stepMatch('demo', { batsman_runs: 0 });
    await waitForCondition(() =>
      c2.messages.some((m) => m.type === 'ball' && m.seq === live.ball.seq)
    );

    const receivedBalls = c2.messages.filter((m) => m.type === 'ball');
    const receivedSeqs = receivedBalls.map((m) => m.seq);

    expect(receivedSeqs).toEqual([m1.ball.seq, m2.ball.seq, m3.ball.seq, live.ball.seq]);
    // Verify strictly ascending and no duplicates
    expect(new Set(receivedSeqs).size).toBe(receivedSeqs.length);
    for (let i = 1; i < receivedSeqs.length; i += 1) {
      expect(receivedSeqs[i]).toBeGreaterThan(receivedSeqs[i - 1]);
    }

    c2.ws.close();
  });

  test('Fresh since=0 connection replays only current cycle while since>0 reconnects across cycle rollover', async () => {
    const { getDb } = require('../src/db');
    const preRolloverBall = stepMatch('demo', { batsman_runs: 1 });

    // Force demo cycle rollover and deliver 1 ball in the new cycle
    getDb().prepare("UPDATE matches SET status = 'completed' WHERE id = 'demo'").run();
    const newCycleBall = stepMatch('demo', { batsman_runs: 4 });
    expect(newCycleBall.ball.cycle).toBeGreaterThan(preRolloverBall.ball.cycle);

    // 1. Fresh connection (since=0) gets only the active cycle ball
    const fresh = await openWs(`${baseUrl}?matchId=demo&since=0`);
    await waitForCondition(() => fresh.messages.some((m) => m.type === 'sync'));
    const freshSeqs = fresh.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(freshSeqs).toEqual([newCycleBall.ball.seq]);
    fresh.ws.close();

    // 2. Reconnecting client (since = preRolloverBall.seq - 1) replays across cycle boundary
    const reconnected = await openWs(
      `${baseUrl}?matchId=demo&since=${preRolloverBall.ball.seq - 1}`
    );
    await waitForCondition(() => reconnected.messages.some((m) => m.type === 'sync'));
    const reconnectedSeqs = reconnected.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(reconnectedSeqs).toEqual([preRolloverBall.ball.seq, newCycleBall.ball.seq]);
    reconnected.ws.close();
  });

  test('P1 WebSocket protection: enforces maxPayload, rejects unexpected messages, limits per-IP without proxy spoofing, and releases once', async () => {
    const guardedServer = http.createServer(createApp());
    const guardedHub = createWebSocketHub({
      maxPayloadBytes: 1024,
      maxConnectionsPerIp: 2,
      trustedProxies: '10.0.0.1' // explicit allowlist; 127.0.0.1 is NOT trusted here
    });
    const guardedWss = guardedHub.attach(guardedServer);
    const serverSockets = [];
    guardedWss.on('connection', (serverWs) => {
      serverSockets.push(serverWs);
    });
    await new Promise((r) => guardedServer.listen(0, '127.0.0.1', r));
    const guardedUrl = `ws://127.0.0.1:${guardedServer.address().port}/ws`;

    try {
      // 1. Multi-tab (2 connections) allowed from 127.0.0.1
      const s1 = await openWs(`${guardedUrl}?matchId=demo&since=0`);
      const s2 = await openWs(`${guardedUrl}?matchId=demo&since=0`);
      await waitForCondition(
        () => s1.messages.some((m) => m.type === 'sync') && s2.messages.some((m) => m.type === 'sync')
      );
      expect(guardedHub.getIpConnectionCount('127.0.0.1')).toBe(2);

      // 2. 3rd connection even with spoofed X-Forwarded-For MUST be rejected and NOT decrement existing count
      await new Promise((resolve) => {
        const s3 = new WebSocket(`${guardedUrl}?matchId=demo&since=0`, {
          headers: { 'X-Forwarded-For': '203.0.113.99' }
        });
        s3.once('close', (code) => {
          expect(code).toBe(1008);
          resolve();
        });
      });
      expect(guardedHub.getIpConnectionCount('127.0.0.1')).toBe(2);

      // 3. Wait explicitly for the SERVER-SIDE close event on s1 and verify slot releases exactly once
      const serverSocket1 = serverSockets[0];
      await new Promise((resolve) => {
        serverSocket1.once('close', resolve);
        s1.ws.close();
      });
      expect(guardedHub.getIpConnectionCount('127.0.0.1')).toBe(1);

      // Triggering a duplicate close/error on an already-closed server socket must NOT double-decrement
      serverSocket1.emit('close');
      expect(guardedHub.getIpConnectionCount('127.0.0.1')).toBe(1);

      const s4 = await openWs(`${guardedUrl}?matchId=demo&since=0`);
      await waitForCondition(() => s4.messages.some((m) => m.type === 'sync'));
      expect(guardedHub.getIpConnectionCount('127.0.0.1')).toBe(2);

      // 4. Unexpected inbound message closes socket safely on server-side with 1008
      const serverSocket4 = serverSockets[serverSockets.length - 1];
      await new Promise((resolve) => {
        serverSocket4.once('close', resolve);
        s4.ws.send('unexpected client message');
      });
      expect(guardedHub.getIpConnectionCount('127.0.0.1')).toBe(1);

      // 5. Oversized payload (> 1024 bytes) terminates safely with 1009 without crashing
      const serverSocket2 = serverSockets[1];
      await new Promise((resolve) => {
        let clientClosedCode = null;
        let serverClosed = false;
        const done = () => {
          if (clientClosedCode !== null && serverClosed) resolve();
        };
        s2.ws.once('close', (code) => {
          clientClosedCode = code;
          expect(code).toBe(1009);
          done();
        });
        serverSocket2.once('close', () => {
          serverClosed = true;
          done();
        });
        s2.ws.send('x'.repeat(2048));
      });
      expect(guardedHub.getIpConnectionCount('127.0.0.1')).toBe(0);
    } finally {
      guardedHub.close();
      await new Promise((r) => guardedServer.close(r));
    }
  });

  test('P1 WebSocket trusted proxy allowlist honors X-Forwarded-For only from configured trusted proxy', async () => {
    const proxyServer = http.createServer(createApp());
    const proxyHub = createWebSocketHub({
      maxConnectionsPerIp: 1,
      trustedProxies: '127.0.0.1'
    });
    proxyHub.attach(proxyServer);
    await new Promise((r) => proxyServer.listen(0, '127.0.0.1', r));
    const proxyUrl = `ws://127.0.0.1:${proxyServer.address().port}/ws`;

    try {
      const cA = await openWs(`${proxyUrl}?matchId=demo&since=0`, );
      await waitForCondition(() => cA.messages.some((m) => m.type === 'sync'));
      // Without X-Forwarded-For, remoteAddress 127.0.0.1 holds 1 slot
      expect(proxyHub.getIpConnectionCount('127.0.0.1')).toBe(1);

      // With trusted proxy 127.0.0.1 forwarding client IP 198.51.100.10, separate client IP gets its own slot
      const cB = await new Promise((resolve, reject) => {
        const messages = [];
        const ws = new WebSocket(`${proxyUrl}?matchId=demo&since=0`, {
          headers: { 'X-Forwarded-For': '198.51.100.10' }
        });
        ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
        ws.once('open', () => resolve({ ws, messages }));
        ws.once('error', reject);
      });
      await waitForCondition(() => cB.messages.some((m) => m.type === 'sync'));
      expect(proxyHub.getIpConnectionCount('198.51.100.10')).toBe(1);

      cA.ws.close();
      cB.ws.close();
    } finally {
      proxyHub.close();
      await new Promise((r) => proxyServer.close(r));
    }
  });
});
