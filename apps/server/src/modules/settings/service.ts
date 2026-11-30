import { desc, eq } from 'drizzle-orm';
import { DEFAULT_SETTINGS, SettingsValues } from '@asha/domain';
import type { AppContext } from '../../context';
import { settingsVersions } from '../../db/schema';
import { notFound } from '../../errors';
import { recordAudit } from '../audit/audit';

/** Latest settings. Falls back to defaults if the stored row is unreadable, so a bad edit cannot brick the app. */
export async function currentSettings(
  ctx: AppContext,
): Promise<{ version: number; values: SettingsValues }> {
  const [row] = await ctx.db
    .select()
    .from(settingsVersions)
    .orderBy(desc(settingsVersions.version))
    .limit(1);
  if (!row) return { version: 0, values: DEFAULT_SETTINGS };
  const parsed = SettingsValues.safeParse(row.values);
  return { version: row.version, values: parsed.success ? parsed.data : DEFAULT_SETTINGS };
}

export async function listSettingsVersions(ctx: AppContext) {
  return ctx.db.select().from(settingsVersions).orderBy(desc(settingsVersions.version)).limit(50);
}

/** Every change is a new version, so history is kept and any version can be restored. */
export async function saveSettings(
  ctx: AppContext,
  actorId: string,
  values: SettingsValues,
  note?: string,
): Promise<number> {
  const [latest] = await ctx.db
    .select()
    .from(settingsVersions)
    .orderBy(desc(settingsVersions.version))
    .limit(1);
  const version = (latest?.version ?? 0) + 1;
  await ctx.db.insert(settingsVersions).values({
    version,
    values,
    changedBy: actorId,
    changedAt: ctx.now(),
    note: note ?? null,
  });
  await recordAudit(ctx, {
    actorId,
    action: 'settings.change',
    targetType: 'settings',
    targetId: String(version),
  });
  return version;
}

export async function rollbackSettings(
  ctx: AppContext,
  actorId: string,
  toVersion: number,
): Promise<number> {
  const [row] = await ctx.db
    .select()
    .from(settingsVersions)
    .where(eq(settingsVersions.version, toVersion))
    .limit(1);
  if (!row) throw notFound('No such settings version.');
  return saveSettings(ctx, actorId, SettingsValues.parse(row.values), `rollback to v${toVersion}`);
}
