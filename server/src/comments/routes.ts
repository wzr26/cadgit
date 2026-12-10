/**
 * Bình luận pull request (P7-04).
 *
 * Mọi route đi qua `repoAccess`: repo private mà người gọi không có Read trả
 * 404. Bình luận là văn bản thuần: server lưu và trả nguyên văn, web hiển thị
 * bằng React (không render HTML). Chỉ tác giả được sửa/xóa bình luận của mình.
 */

import { Router, type Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';

import { anonymousRateLimit } from '../auth/rateLimit.js';
import { authenticate, authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { requireVerifiedEmail } from '../auth/verified.js';
import { withTransaction } from '../db.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { notifyRepo } from '../notifications/fanout.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';
import { findPull } from '../pulls/repository.js';

const OID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const createSchema = z.object({
  body: z
    .string()
    .refine((value) => value.trim().length > 0, 'Bình luận không được để trống.')
    .refine((value) => value.length <= 20000, 'Bình luận quá dài.'),
  oid: z
    .string()
    .transform((value) => value.toLowerCase())
    .refine((value) => OID_PATTERN.test(value), 'oid không đúng định dạng.')
    .nullable()
    .optional(),
});

const editSchema = z.object({
  body: createSchema.shape.body,
});

const numberSchema = z.object({ number: z.coerce.number().int().positive() });
const commentParamsSchema = z.object({
  number: z.coerce.number().int().positive(),
  commentId: z.coerce.number().int().positive(),
});
const oidParamsSchema = z.object({
  oid: z
    .string()
    .transform((value) => value.toLowerCase())
    .refine((value) => OID_PATTERN.test(value), 'oid không đúng định dạng.'),
});

interface CommentRow {
  readonly id: string;
  readonly body: string;
  readonly oid: string | null;
  readonly author_id: string;
  readonly author_login: string;
  readonly author_display_name: string | null;
  readonly created_at: Date;
  readonly updated_at: Date | null;
  readonly pull_number: string;
  readonly pull_title: string;
}

const COMMENT_SELECT = `
  SELECT c.id, c.body, c.oid, c.author_id, a.login::text AS author_login,
         a.display_name AS author_display_name, c.created_at, c.updated_at,
         p.number AS pull_number, p.title AS pull_title
    FROM pull_comments c
    JOIN pull_requests p ON p.id = c.pull_id
    JOIN accounts a ON a.id = c.author_id`;

function toCommentBody(row: CommentRow, withTitle: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    id: Number(row.id),
    body: row.body,
    oid: row.oid,
    author: {
      id: Number(row.author_id),
      name: row.author_display_name ?? row.author_login,
      login: row.author_login,
    },
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at === null ? null : row.updated_at.toISOString(),
    pullNumber: Number(row.pull_number),
  };
  if (withTitle) body.pullTitle = row.pull_title;
  return body;
}

async function findComment(
  db: Pool | PoolClient,
  repoId: number,
  pullNumber: number,
  commentId: number,
): Promise<CommentRow | undefined> {
  const result = await db.query<CommentRow>(
    `${COMMENT_SELECT} WHERE c.repo_id = $1 AND p.number = $2 AND c.id = $3`,
    [repoId, pullNumber, commentId],
  );
  return result.rows[0];
}

function requireRepo(req: RepoRequest): NonNullable<RepoRequest['repo']> {
  if (req.repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
  return req.repo;
}

function requireUserId(req: RepoRequest): number {
  if (req.user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
  return req.user.accountId;
}

/** Đăng ký nhóm route bình luận. */
export function commentsRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/repos/:owner/:repo/pulls/:number/comments',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const { number } = parseOrThrow(numberSchema, req.params);
      const pull = await findPull(pool, repo.id, number);
      if (pull === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');
      const result = await pool.query<CommentRow>(
        `${COMMENT_SELECT} WHERE c.pull_id = $1 ORDER BY c.id ASC`,
        [pull.id],
      );
      res.json(result.rows.map((row) => toCommentBody(row, false)));
    },
  );

  router.post(
    '/repos/:owner/:repo/pulls/:number/comments',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const userId = requireUserId(req);
      const { number } = parseOrThrow(numberSchema, req.params);
      const input = parseOrThrow(createSchema, req.body);

      const created = await withTransaction(pool, async (client) => {
        const pull = await findPull(client, repo.id, number);
        if (pull === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO pull_comments (repo_id, pull_id, author_id, body, oid)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [repo.id, pull.id, userId, input.body, input.oid ?? null],
        );
        const id = Number(inserted.rows[0]?.id);

        // Người đã từng bình luận trong PR cùng tác giả PR được báo, dù không theo dõi repo.
        const earlier = await client.query<{ author_id: string }>(
          'SELECT DISTINCT author_id FROM pull_comments WHERE pull_id = $1',
          [pull.id],
        );
        await notifyRepo(client, {
          repoId: repo.id,
          kind: 'pull_comment',
          actorId: userId,
          data: {
            number: pull.number,
            title: pull.title,
            commentId: id,
            oid: input.oid ?? null,
            excerpt: input.body.trim().slice(0, 140),
          },
          alsoNotify: [pull.author_id, ...earlier.rows.map((row) => Number(row.author_id))],
        });
        const row = await findComment(client, repo.id, number, id);
        if (row === undefined) throw new Error('khong doc duoc binh luan vua tao');
        return row;
      });
      res.status(201).json(toCommentBody(created, false));
    },
  );

  router.patch(
    '/repos/:owner/:repo/pulls/:number/comments/:commentId',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const userId = requireUserId(req);
      const params = parseOrThrow(commentParamsSchema, req.params);
      const input = parseOrThrow(editSchema, req.body);
      const row = await findComment(pool, repo.id, params.number, params.commentId);
      if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy bình luận.');
      if (Number(row.author_id) !== userId) {
        throw new ApiError(403, 'forbidden', 'Chỉ tác giả được sửa bình luận của mình.');
      }
      await pool.query('UPDATE pull_comments SET body = $2, updated_at = now() WHERE id = $1', [
        params.commentId,
        input.body,
      ]);
      const updated = await findComment(pool, repo.id, params.number, params.commentId);
      if (updated === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy bình luận.');
      res.json(toCommentBody(updated, false));
    },
  );

  router.delete(
    '/repos/:owner/:repo/pulls/:number/comments/:commentId',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const userId = requireUserId(req);
      const params = parseOrThrow(commentParamsSchema, req.params);
      const row = await findComment(pool, repo.id, params.number, params.commentId);
      if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy bình luận.');
      if (Number(row.author_id) !== userId) {
        throw new ApiError(403, 'forbidden', 'Chỉ tác giả được xóa bình luận của mình.');
      }
      await pool.query('DELETE FROM pull_comments WHERE id = $1', [params.commentId]);
      res.status(204).end();
    },
  );

  // Bình luận gắn một object, qua mọi PR của kho (cho trang lịch sử object, P6-04).
  router.get(
    '/repos/:owner/:repo/objects/:oid/comments',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const { oid } = parseOrThrow(oidParamsSchema, req.params);
      const result = await pool.query<CommentRow>(
        `${COMMENT_SELECT} WHERE c.repo_id = $1 AND c.oid = $2 ORDER BY c.id ASC LIMIT 200`,
        [repo.id, oid],
      );
      res.json(result.rows.map((row) => toCommentBody(row, true)));
    },
  );

  return router;
}
