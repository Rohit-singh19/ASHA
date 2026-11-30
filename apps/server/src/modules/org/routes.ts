import { Router } from 'express';
import type { AppContext } from '../../context';
import { actorOf } from '../../middleware/core';
import { visibleAshas, visibleOrgUnits } from './service';

export function orgRouter(ctx: AppContext): Router {
  const r = Router();

  r.get('/org/tree', async (req, res) => {
    res.json({ units: await visibleOrgUnits(ctx.db, actorOf(req)) });
  });

  r.get('/ashas', async (req, res) => {
    const rows = await visibleAshas(ctx.db, actorOf(req));
    res.json({
      ashas: rows.map((u) => ({
        id: u.id,
        name: u.name,
        language: u.language,
        orgPath: u.orgPath,
      })),
    });
  });

  return r;
}
