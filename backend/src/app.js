const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config/env');
const healthRouter = require('./routes/health');
const authRouter = require('./routes/auth');
const { router: matchesRouter } = require('./routes/matches');
const { AppError, notFoundHandler, errorHandler } = require('./middleware/errorHandler');

function createApp(appConfig = config) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());

  const allowedOrigins = appConfig.corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter((o) => Boolean(o) && o !== '*');

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new AppError(403, 'Origin not allowed by CORS', 'CORS_FORBIDDEN'));
      },
      credentials: true
    })
  );

  app.use(express.json({ limit: '64kb' }));

  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchesRouter);

  const distPath = path.resolve(__dirname, '../../frontend/dist');
  if (process.env.SERVE_FRONTEND === 'true' && fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      return res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
