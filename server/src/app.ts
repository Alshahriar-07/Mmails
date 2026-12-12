import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config/env';
import { isAllowedOrigin } from './lib/origins';
import { pingDatabase } from './db/pool';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { asyncHandler } from './middleware/async-handler';
import { attachAccount, attachAuthContext } from './middleware/auth';
import { verifyOrigin } from './middleware/origin-check';
import { requestLogger } from './middleware/request-logger';
import { authRouter } from './routes/auth';
import { categoriesRouter } from './routes/categories';
import { composeRouter } from './routes/compose';
import { meRouter } from './routes/me';
import { messagesRouter } from './routes/messages';
import { otpRouter } from './routes/otp';
import { rulesRouter } from './routes/rules';
import { savedRouter, updatesRouter } from './routes/library';
import { searchRouter } from './routes/search';
import { settingsRouter } from './routes/settings';
import { syncRouter } from './routes/sync';

function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  next();
}

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestLogger);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        return callback(null, isAllowedOrigin(origin));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: config.jsonBodyLimit }));
  app.use(securityHeaders);
  app.use(verifyOrigin);
  app.use(asyncHandler(attachAuthContext));
  app.use(asyncHandler(attachAccount));

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      let database: 'ok' | 'unavailable' = 'ok';
      try {
        await pingDatabase();
      } catch {
        database = 'unavailable';
      }
      res.status(database === 'ok' ? 200 : 503).json({
        status: database === 'ok' ? 'ok' : 'degraded',
        service: 'Mmails API',
        version: config.version,
        database,
      });
    }),
  );

  app.use('/api/auth', authRouter);
  app.use('/api/me', meRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/categories', categoriesRouter);
  app.use('/api/rules', rulesRouter);
  app.use('/api/sync', syncRouter);
  app.use('/api/otp', otpRouter);
  app.use('/api/search', searchRouter);
  app.use('/api/updates', updatesRouter);
  app.use('/api/saved', savedRouter);
  app.use('/api', composeRouter);

  // Serve the built web client in production deployments when present.
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use('/api', notFoundHandler);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
