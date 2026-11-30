import { Router } from 'express';
import { z } from 'zod';
import { SettingsValues } from '@asha/domain';
import { keyStatus } from '../../config';
import type { AppContext } from '../../context';
import { parse } from '../../errors';
import { actorOf, requireAdminPin, requireRole } from '../../middleware/core';
import { listModels } from '../ai/registry';
import { listAudit } from '../audit/audit';
import { currentSettings, listSettingsVersions, rollbackSettings, saveSettings } from './service';

const SaveBody = z.object({ values: SettingsValues, note: z.string().max(200).optional() });
const RollbackBody = z.object({ version: z.number().int().positive() });

/** Public config (no auth: the app needs it before sign-in). Keys are reported as booleans only. */
export function publicConfigRouter(ctx: AppContext): Router {
  const r = Router();
  r.get('/config', async (_req, res) => {
    const s = await currentSettings(ctx);
    // Which models are active and whether each needs (and has) a key: shown on the landing page.
    // Only booleans and names: no keys, URLs or model ids.
    const models = (await listModels(ctx))
      .filter((m) => m.enabled)
      .map((m) => ({
        name: m.name,
        capability: m.capability,
        runsOn: m.runsOn,
        requiresKey: m.requiresKey,
        keySet: m.keySet,
        dataLeavesInfrastructure: m.dataLeavesInfrastructure,
      }));
    res.json({
      settingsVersion: s.version,
      settings: s.values,
      keys: keyStatus(ctx.config),
      models,
    });
  });
  return r;
}

export function adminSettingsRouter(ctx: AppContext): Router {
  const r = Router();
  r.use('/admin', requireRole('programme_admin'), requireAdminPin(ctx));

  /** Lets the admin screen ask "is a PIN needed, and is mine right?" before showing anything. */
  r.get('/admin/session', (_req, res) => {
    res.json({ pinRequired: ctx.config.ADMIN_PIN !== undefined });
  });

  r.get('/admin/settings', async (_req, res) => {
    res.json({ current: await currentSettings(ctx), versions: await listSettingsVersions(ctx) });
  });

  r.put('/admin/settings', async (req, res) => {
    const body = parse(SaveBody, req.body);
    const version = await saveSettings(ctx, actorOf(req).userId, body.values, body.note);
    res.json({ version });
  });

  r.post('/admin/settings/rollback', async (req, res) => {
    const { version } = parse(RollbackBody, req.body);
    res.json({ version: await rollbackSettings(ctx, actorOf(req).userId, version) });
  });

  r.get('/admin/audit-log', async (req, res) => {
    const limit = Number(req.query['limit']);
    res.json({ entries: await listAudit(ctx, Number.isFinite(limit) && limit > 0 ? limit : 100) });
  });

  return r;
}
