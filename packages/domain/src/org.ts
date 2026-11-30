import { z } from 'zod';

/** state > district > block > facility (PHC / sub-centre) > village/ward. */
export const ORG_LEVELS = ['state', 'district', 'block', 'facility', 'village'] as const;
export const OrgLevel = z.enum(ORG_LEVELS);
export type OrgLevel = z.infer<typeof OrgLevel>;

export const OrgUnit = z.object({
  id: z.string(),
  level: OrgLevel,
  parentId: z.string().nullable(),
  name: z.string(),
});
export type OrgUnit = z.infer<typeof OrgUnit>;

export const ROLES = [
  'asha',
  'anm',
  'block_officer',
  'district_officer',
  'programme_admin',
  'super_admin',
] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

/**
 * Every record carries `orgPath`: ids from the state down to its village,
 * e.g. ['st1','d1','b1','f1','v2']. Why a path: scope checks become a prefix
 * comparison, with no recursive queries, in both API and tests.
 */
export type OrgPath = readonly string[];

export interface Actor {
  userId: string;
  role: Role;
  /** Path to the unit this user is scoped to (an ANM: her facility). */
  orgPath: OrgPath;
}

/**
 * Hierarchy-scoped read access. An ASHA additionally only sees records she owns
 * (pass `ownerId`), so two ASHAs in one village do not see each other's records.
 */
export function canAccess(actor: Actor, target: { orgPath: OrgPath; ownerId?: string }): boolean {
  if (actor.role === 'super_admin') return true;
  if (actor.role === 'asha' && target.ownerId !== undefined && target.ownerId !== actor.userId) {
    return false;
  }
  if (actor.orgPath.length > target.orgPath.length) return false;
  return actor.orgPath.every((id, i) => target.orgPath[i] === id);
}
