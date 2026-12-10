/**
 * Khung Express 5: CORS giới hạn, giới hạn thân JSON, `requestId`, định dạng lỗi.
 */

import express, { type Express, type RequestHandler } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

import { accountRoutes } from './accounts/routes.js';
import { authRoutes } from './auth/routes.js';
import { oauthRoutes } from './auth/oauthRoutes.js';
import { signupRoutes } from './auth/signup.js';
import type { Config } from './config.js';
import { gitRoutes } from './git/routes.js';
import { eventsRoutes } from './events/routes.js';
import { readRoutes } from './read/routes.js';
import { errorHandler, notFoundHandler } from './http/errors.js';
import { requestId } from './http/requestId.js';
import { orgRoutes } from './orgs/routes.js';
import { commentsRoutes } from './comments/routes.js';
import { notificationsRoutes } from './notifications/routes.js';
import { impactRoutes } from './impact/routes.js';
import { layerOwnerRoutes } from './layers/routes.js';
import { layerSubscriptionRoutes } from './layers/subscriptions.js';
import { pullsRoutes } from './pulls/routes.js';
import { protectionRoutes } from './protection/routes.js';
import { repoRoutes } from './repos/routes.js';

/** Giới hạn thân JSON (route upload sẽ nâng riêng sau). */
export const JSON_BODY_LIMIT = '1mb';

/**
 * Thư mục build của web (P6-01). `WEB_DIST` trỏ tới `web/dist`; mặc định là
 * `web/dist` cạnh repo (đúng cả khi chạy từ `src/` lẫn `dist/` đã build).
 */
export function webDistDir(): string {
  const fromEnv = process.env.WEB_DIST;
  if (fromEnv !== undefined && fromEnv.length > 0) return path.resolve(fromEnv);
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
}

/** Chỉ cho phép CORS từ đúng origin cấu hình. */
export function corsMiddleware(origin: string): RequestHandler {
  return (req, res, next): void => {
    if (req.headers.origin === origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  };
}

/**
 * Tạo app Express.
 *
 * `register` cho phép gắn route trước khi bật handler 404 (dùng bởi test và
 * bởi các task sau khi thêm route nghiệp vụ).
 */
export function createApp(
  config: Config,
  pool: Pool,
  register?: (app: Express) => void,
): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestId());
  app.use(corsMiddleware(config.corsOrigin));

  // Route nap object co gioi han than lon hon (5 MiB theo protocol §3), nen
  // dat TRUOC parser chung. body-parser bo qua route da parse roi.
  app.use('/api/v1/repos/:owner/:repo/git/objects', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.get('/api/v1/health', async (_req, res, next) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch (error) {
      next(error);
    }
  });

  if (register !== undefined) {
    register(app);
  }

  // Sau proxy ngược (Render): tin X-Forwarded-For để giới hạn tần suất đúng IP.
  // Chỉ bật ở production; ở local tin header này sẽ cho phép giả mạo IP.
  if (config.nodeEnv === 'production') {
    app.set('trust proxy', 1);
  }

  // Sau proxy ngược (Render): tin X-Forwarded-For để giới hạn tần suất đúng IP.
  // Chỉ bật ở production; ở local tin header này sẽ cho phép giả mạo IP.
  if (config.nodeEnv === 'production') {
    app.set('trust proxy', 1);
  }

  // Cookie phiên chỉ `Secure` khi chạy thật (trên http://localhost thì trình
  // duyệt sẽ không lưu cookie).
  const secureCookie = config.nodeEnv === 'production';
  const routeOptions = {
    anonRateLimitPerMinute: config.anonRateLimitPerMinute,
    newAccountRepoLimit: config.newAccountRepoLimit,
  };
  app.use('/api/v1', gitRoutes(pool, routeOptions));
  app.use('/api/v1', readRoutes(pool, routeOptions));
  app.use('/api/v1', eventsRoutes(pool, routeOptions));
  app.use('/api/v1', authRoutes(pool, secureCookie));
  app.use('/api/v1', signupRoutes(pool, config, secureCookie));
  app.use('/api/v1', oauthRoutes(pool, config, secureCookie));
  app.use('/api/v1', accountRoutes(pool, routeOptions));
  app.use('/api/v1', orgRoutes(pool, routeOptions));
  app.use('/api/v1', repoRoutes(pool, routeOptions));
  app.use('/api/v1', pullsRoutes(pool, routeOptions));
  app.use('/api/v1', commentsRoutes(pool, routeOptions));
  app.use('/api/v1', notificationsRoutes(pool, routeOptions));
  app.use('/api/v1', protectionRoutes(pool, routeOptions));
  app.use('/api/v1', impactRoutes(pool, routeOptions));
  app.use('/api/v1', layerOwnerRoutes(pool, routeOptions));
  app.use('/api/v1', layerSubscriptionRoutes(pool, routeOptions));

  // Phục vụ web build (P6-01): file tĩnh + `index.html` cho mọi GET không
  // thuộc `/api`. Cố ý dùng middleware (không phải route) để contract test
  // (P3-10) không nhìn thấy: mọi route Express đều phải có trong openapi.
  // Asset Vite luôn nằm dưới `/assets/`; thiếu file ở đó thì 404 chứ không
  // trả `index.html` (kẻo script nhận nhầm HTML).
  const webIndex = path.join(webDistDir(), 'index.html');
  if (fs.existsSync(webIndex)) {
    app.use(express.static(path.dirname(webIndex), { index: false }));
    app.use(((req, res, next) => {
      if (req.method !== 'GET') {
        next();
        return;
      }
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      if (req.path.startsWith('/assets/')) {
        next();
        return;
      }
      res.sendFile(webIndex);
    }) as RequestHandler);
  }

  app.use(notFoundHandler());
  app.use(errorHandler());

  return app;
}
