const http = require('http');
const config = require('./config/env');
const { seed } = require('./db/seed');
const { closeDb } = require('./db');
const { createApp } = require('./app');
const { createWebSocketHub, setActiveHub } = require('./ws/hub');
const { startMatchSimulator, stopAllSimulators } = require('./services/simulator');

async function startServer() {
  await seed();

  const app = createApp();
  const server = http.createServer(app);
  const wsHub = createWebSocketHub();
  wsHub.attach(server);
  setActiveHub(wsHub);

  server.listen(config.port, config.host, () => {
    console.log(`Krikbuzz Live backend listening on http://${config.host}:${config.port}`);
    if (config.enableDemoSimulator) {
      startMatchSimulator('demo', config.simulatorIntervalMs);
      console.log(`Demo match simulator running every ${Math.min(3000, config.simulatorIntervalMs)}ms`);
    }
  });

  const shutdown = () => {
    stopAllSimulators();
    wsHub.close();
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { app, server };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

module.exports = { startServer };
