import { eq } from 'drizzle-orm';
import { timingSafeEqual } from 'node:crypto';
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import type { Role } from '@asha/domain';
import type { AppContext } from '../context';
import { sessions, users } from '../db/schema';
import { AppError, forbidden, unauthorized } from '../errors';

/** Gives every request an id (honours an incoming one) and logs it on one line at the end. */
export function requestContext(ctx: AppContext): RequestHandler {
  return (req, res, next) => {
    const incoming = req.header('x-request-id');
    req.requestId = incoming && incoming.length <= 64 ? incoming : ctx.newId();
    res.setHeader('x-request-id', req.requestId);
    const end = ctx.metrics.httpDuration.startTimer();
    res.on('finish', () => {
      // Use the route pattern, not the URL, so ids never become metric labels.
      const route = (req.route as { path?: string } | undefined)?.path ?? 'unmatched';
      end({ method: req.method, route, status: String(res.statusCode) });
      ctx.logger.info(
        {
          requestId: req.requestId,
          method: req.method,
          path: req.baseUrl + route,
          status: res.statusCode,
        },
        'request',
      );
    });
    next();
  };
}

function tokenFrom(req: Request): string | undefined {
  const h = req.header('authorization');
  if (h?.startsWith('Bearer ')) return h.slice(7);
  // EventSource cannot set headers, so the live stream passes the token in the query.
  const q = req.query['token'];
  return typeof q === 'string' ? q : undefined;
}

/** Resolves the session to an actor. Sessions live in the database so they survive restarts. */
export function authenticate(ctx: AppContext): RequestHandler {
  return async (req, _res, next) => {
    const token = tokenFrom(req);
    if (!token) throw unauthorized();
    const rows = await ctx.db
      .select({ u: users })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.token, token))
      .limit(1);
    const u = rows[0]?.u;
    if (!u) throw unauthorized('Your session has ended. Please sign in again.');
    req.actor = {
      userId: u.id,
      role: u.role as Role,
      orgPath: u.orgPath,
      name: u.name,
      language: u.language,
    };
    next();
  };
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.actor) throw unauthorized();
    if (req.actor.role !== 'super_admin' && !roles.includes(req.actor.role)) throw forbidden();
    next();
  };
}

/**
 * When ADMIN_PIN is set, admin endpoints also need it (header `x-admin-pin`), on top of the
 * admin role: a shared laptop left signed in is not enough to change settings or keys.
 * Compared in constant time. Without ADMIN_PIN this does nothing (the role alone protects).
 */
export function requireAdminPin(ctx: AppContext): RequestHandler {
  return (req, _res, next) => {
    const pin = ctx.config.ADMIN_PIN;
    if (!pin) return next();
    const given = Buffer.from(req.header('x-admin-pin') ?? '');
    const want = Buffer.from(pin);
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      throw new AppError(403, 'ADMIN_PIN_REQUIRED', 'Enter the admin PIN.');
    }
    next();
  };
}

/** The signed-in actor; throws if auth middleware did not run. */
export function actorOf(req: Request) {
  if (!req.actor) throw unauthorized();
  return req.actor;
}

/** A path parameter as a string (Express types it as string | string[] once middleware sits in the route). */
export function param(req: Request, name: string): string {
  const v = req.params[name];
  if (typeof v !== 'string' || v === '') throw new AppError(400, 'BAD_REQUEST', `Missing ${name}.`);
  return v;
}

export function notFoundHandler(): RequestHandler {
  return (_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'No such endpoint.'));
}

export function errorHandler(ctx: AppContext): ErrorRequestHandler {
  // Express only treats a function as an error handler if it declares four parameters.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: err.message } });
      return;
    }
    const status = (err as { status?: number }).status;
    if (status === 413) {
      res.status(413).json({ error: { code: 'TOO_LARGE', message: 'That request is too large.' } });
      return;
    }
    if (status === 400) {
      res
        .status(400)
        .json({ error: { code: 'BAD_REQUEST', message: 'The request could not be read.' } });
      return;
    }
    ctx.logger.error({ requestId: req.requestId, err }, 'unhandled error');
    res
      .status(500)
      .json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.' } });
  };
}
