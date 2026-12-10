/**
 * Theo dõi repo và thông báo trong ứng dụng (P7-04).
 *
 * `/notifications` chỉ trả thông báo của người đang đăng nhập, và chỉ những
 * thông báo của repo mà người đó **hiện còn** quyền Read (mất quyền thì thông
 * báo bị ẩn, không bị lộ). Thông báo đọc/chưa đọc theo từng người.
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { anonymousRateLimit } from '../auth/rateLimit.js';
import { authenticate, type AuthenticatedRequest, type RouteOptions } from '../auth/middleware.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { listEffectivePermissions } from '../permissions/effective.js';
import { permissionRank } from '../permissions/levels.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

import { subscriptionState } from './fanout.js';

const listQuerySchema = z.object({
  unread: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.coerce.number().int().positive().optional(),
});

const readSchema = z
  .object({
    ids: z.array(z.number().int().positive()).max(200).optional(),
    all: z.boolean().optional(),
  })
  .refine((value) => value.all === true || (value.ids !== undefined && value.ids.length > 0), {
    message: 'Cần `ids` hoặc `all: true`.',
  });

const subscriptionBodySchema = z.object({ subscribed: z.boolean().default(true) }).default({ subscribed: true });

function requireAccount(req: AuthenticatedRequest): { accountId: number; isSiteAdmin: boolean } {
  if (req.user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
  return { accountId: req.user.accountId, isSiteAdmin: req.user.isSiteAdmin };
}

/** Mã các repo mà người này hiện còn quyền Read. */
async function readableRepoIds(pool: Pool, accountId: number, isSiteAdmin: boolean): Promise<number[]> {
  const all = await listEffectivePermissions(pool, accountId, isSiteAdmin);
  const ids: number[] = [];
  for (const [repoId, effective] of all) {
    if (permissionRank(effective.permission) >= 0) ids.push(repoId);
  }
  return ids;
}

async function unreadCount(pool: Pool, accountId: number, repoIds: number[]): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM notifications
      WHERE account_id = $1 AND read_at IS NULL AND repo_id = ANY($2::bigint[])`,
    [accountId, repoIds],
  );
  return Number(result.rows[0]?.count ?? '0');
}

interface NotificationRow {
  readonly id: string;
  readonly kind: string;
  readonly data: Record<string, unknown>;
  readonly created_at: Date;
  readonly read_at: Date | null;
  readonly repo_owner: string;
  readonly repo_name: string;
  readonly actor_id: string | null;
  readonly actor_login: string | null;
  readonly actor_display_name: string | null;
}

/** Đăng ký nhóm route theo dõi và thông báo. */
export function notificationsRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/notifications',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    async (req: AuthenticatedRequest, res: Response) => {
      const { accountId, isSiteAdmin } = requireAccount(req);
      const query = parseOrThrow(listQuerySchema, req.query);
      const repoIds = await readableRepoIds(pool, accountId, isSiteAdmin);
      const values: unknown[] = [accountId, repoIds, query.limit];
      let extra = '';
      if (query.unread) extra += ' AND n.read_at IS NULL';
      if (query.before !== undefined) {
        values.push(query.before);
        extra += ` AND n.id < $${values.length}`;
      }
      const rows = await pool.query<NotificationRow>(
        `SELECT n.id, n.kind, n.data, n.created_at, n.read_at, n.actor_id,
                o.login::text AS repo_owner, r.name::text AS repo_name,
                act.login::text AS actor_login, act.display_name AS actor_display_name
           FROM notifications n
           JOIN repos r ON r.id = n.repo_id
           JOIN accounts o ON o.id = r.owner_id
           LEFT JOIN accounts act ON act.id = n.actor_id
          WHERE n.account_id = $1 AND n.repo_id = ANY($2::bigint[])${extra}
          ORDER BY n.id DESC
          LIMIT $3`,
        values,
      );
      res.json({
        unreadCount: await unreadCount(pool, accountId, repoIds),
        items: rows.rows.map((row) => ({
          id: Number(row.id),
          kind: row.kind,
          repo: { owner: row.repo_owner, name: row.repo_name },
          actor:
            row.actor_id === null || row.actor_login === null
              ? null
              : {
                  id: Number(row.actor_id),
                  name: row.actor_display_name ?? row.actor_login,
                  login: row.actor_login,
                },
          data: row.data,
          createdAt: row.created_at.toISOString(),
          read: row.read_at !== null,
        })),
      });
    },
  );

  router.get(
    '/notifications/unread-count',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    async (req: AuthenticatedRequest, res: Response) => {
      const { accountId, isSiteAdmin } = requireAccount(req);
      const repoIds = await readableRepoIds(pool, accountId, isSiteAdmin);
      res.json({ unreadCount: await unreadCount(pool, accountId, repoIds) });
    },
  );

  router.post(
    '/notifications/read',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    async (req: AuthenticatedRequest, res: Response) => {
      const { accountId, isSiteAdmin } = requireAccount(req);
      const input = parseOrThrow(readSchema, req.body);
      const repoIds = await readableRepoIds(pool, accountId, isSiteAdmin);
      // Chỉ đánh dấu thông báo của chính mình (id của người khác bị bỏ qua).
      if (input.all === true) {
        await pool.query(
          `UPDATE notifications SET read_at = now()
            WHERE account_id = $1 AND read_at IS NULL AND repo_id = ANY($2::bigint[])`,
          [accountId, repoIds],
        );
      } else {
        await pool.query(
          `UPDATE notifications SET read_at = now()
            WHERE account_id = $1 AND read_at IS NULL AND id = ANY($2::bigint[])
              AND repo_id = ANY($3::bigint[])`,
          [accountId, input.ids ?? [], repoIds],
        );
      }
      res.json({ unreadCount: await unreadCount(pool, accountId, repoIds) });
    },
  );

  router.get(
    '/repos/:owner/:repo/subscription',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const { accountId } = requireAccount(req);
      const hasWrite = permissionRank(req.permission ?? null) >= permissionRank('write');
      res.json(await subscriptionState(pool, repo.id, accountId, hasWrite));
    },
  );

  router.put(
    '/repos/:owner/:repo/subscription',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const { accountId } = requireAccount(req);
      const input = parseOrThrow(subscriptionBodySchema, req.body ?? undefined);
      await setSubscription(pool, repo.id, accountId, input.subscribed);
      res.json({ subscribed: input.subscribed, source: 'explicit' });
    },
  );

  // Bỏ theo dõi: ghi dòng `subscribed = false` (không xóa dòng), để người có
  // quyền Write vẫn thoát được khỏi chế độ theo dõi mặc định.
  router.delete(
    '/repos/:owner/:repo/subscription',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const { accountId } = requireAccount(req);
      await setSubscription(pool, repo.id, accountId, false);
      res.json({ subscribed: false, source: 'explicit' });
    },
  );

  return router;
}

async function setSubscription(
  pool: Pool,
  repoId: number,
  accountId: number,
  subscribed: boolean,
): Promise<void> {
  await pool.query(
    `INSERT INTO repo_subscriptions (account_id, repo_id, subscribed) VALUES ($1, $2, $3)
       ON CONFLICT (account_id, repo_id) DO UPDATE SET subscribed = EXCLUDED.subscribed, updated_at = now()`,
    [accountId, repoId, subscribed],
  );
}
