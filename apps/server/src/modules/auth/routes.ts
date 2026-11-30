import { randomBytes } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { AppContext } from '../../context';
import { sessions, users } from '../../db/schema';
import { AppError, notFound, parse } from '../../errors';
import { actorOf, authenticate } from '../../middleware/core';

const DemoLogin = z.object({ userId: z.string().min(1).max(64) });

/**
 * P0 auth: demo login with role selection (one tap, no typing, no password). Sessions
 * are stored in the database. Phone + PIN login for low-literacy users is P1.
 * Demo login must be switched off (DEMO_LOGIN=false) for anything but a demo.
 */
export function authRouter(ctx: AppContext): Router {
  const r = Router();
  const demoOnly = (): void => {
    if (!ctx.config.DEMO_LOGIN) throw new AppError(404, 'NOT_FOUND', 'Demo login is switched off.');
  };
  // Slows down guessing of user ids; the demo list is public anyway, so this mostly guards abuse.
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many tries. Please wait a minute.' },
      });
    },
  });

  r.get('/demo-users', async (_req, res) => {
    demoOnly();
    const rows = await ctx.db
      .select({ id: users.id, name: users.name, role: users.role, language: users.language })
      .from(users);
    res.json({ users: rows });
  });

  r.post('/demo', limiter, async (req, res) => {
    demoOnly();
    const { userId } = parse(DemoLogin, req.body);
    const [user] = await ctx.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw notFound('No such demo user.');
    const token = randomBytes(24).toString('base64url');
    await ctx.db.insert(sessions).values({ token, userId, createdAt: ctx.now() });
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        language: user.language,
        orgPath: user.orgPath,
      },
    });
  });

  r.get('/me', authenticate(ctx), (req, res) => {
    const a = actorOf(req);
    res.json({
      user: { id: a.userId, name: a.name, role: a.role, language: a.language, orgPath: a.orgPath },
    });
  });

  r.post('/logout', authenticate(ctx), async (req, res) => {
    const h = req.header('authorization');
    if (h?.startsWith('Bearer '))
      await ctx.db.delete(sessions).where(inArray(sessions.token, [h.slice(7)]));
    res.status(204).end();
  });

  return r;
}
