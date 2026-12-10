/**
 * `requestId`: mỗi request có một mã để tra log, trả về trong header
 * `X-Request-Id` và trong `details.requestId` của lỗi 500.
 */

import { randomUUID } from 'node:crypto';

import type { NextFunction, RequestHandler, Response } from 'express';

import type { RequestWithId } from './errors.js';

/** Middleware gán `req.id`. */
export function requestId(): RequestHandler {
  return (req: RequestWithId, res: Response, next: NextFunction): void => {
    const incoming = req.header('x-request-id');
    const id = incoming !== undefined && incoming.length > 0 && incoming.length <= 64 ? incoming : randomUUID();
    req.id = id;
    res.setHeader('X-Request-Id', id);
    next();
  };
}
