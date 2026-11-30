import { and, eq } from 'drizzle-orm';
import type { Actor } from '@asha/domain';
import type { Db } from '../../db/client';
import { orgUnits, users } from '../../db/schema';
import { orgScope } from '../../scope';

/** id -> name for every village, for turning an `org_path` into something an ASHA can read. */
export async function villageNames(db: Db): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: orgUnits.id, name: orgUnits.name })
    .from(orgUnits)
    .where(eq(orgUnits.level, 'village'));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export const villageOf = (path: readonly string[]): string => path[path.length - 1] ?? '';

/** Org units the actor may see: their own unit, everything below it, and the chain above it. */
export async function visibleOrgUnits(db: Db, actor: Actor) {
  const all = await db.select().from(orgUnits);
  if (actor.role === 'super_admin') return all;
  const mine = new Set(actor.orgPath);
  const scopeRoot = actor.orgPath[actor.orgPath.length - 1];
  const byParent = new Map<string | null, typeof all>();
  for (const u of all) byParent.set(u.parentId, [...(byParent.get(u.parentId) ?? []), u]);
  const visible = new Set<string>(mine);
  const stack = scopeRoot ? [scopeRoot] : [];
  while (stack.length) {
    const id = stack.pop() as string;
    for (const child of byParent.get(id) ?? []) {
      visible.add(child.id);
      stack.push(child.id);
    }
  }
  return all.filter((u) => visible.has(u.id));
}

/** ASHA users the actor may see (an ASHA sees only herself). */
export async function visibleAshas(db: Db, actor: Actor) {
  const base = and(eq(users.role, 'asha'), orgScope(actor, users.orgPath));
  const rows = await db.select().from(users).where(base);
  return actor.role === 'asha' ? rows.filter((u) => u.id === actor.userId) : rows;
}
