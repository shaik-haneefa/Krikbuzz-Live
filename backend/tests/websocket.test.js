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
});
