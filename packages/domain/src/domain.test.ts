import { describe, expect, it } from 'vitest';
import {
  canAccess,
  isValidFieldValue,
  missingAskKeys,
  ModelRegistryEntry,
  RoutingRule,
  Visit,
  type Actor,
} from './index';

const anm: Actor = { userId: 'anm1', role: 'anm', orgPath: ['st', 'd1', 'b1', 'f1'] };

describe('hierarchy-scoped access', () => {
  it('lets an ANM see her facility but not another', () => {
    expect(canAccess(anm, { orgPath: ['st', 'd1', 'b1', 'f1', 'v1'] })).toBe(true);
    expect(canAccess(anm, { orgPath: ['st', 'd1', 'b1', 'f2', 'v9'] })).toBe(false);
  });
  it('lets a district officer see the whole district', () => {
    const d: Actor = { userId: 'd', role: 'district_officer', orgPath: ['st', 'd1'] };
    expect(canAccess(d, { orgPath: ['st', 'd1', 'b2', 'f7', 'v3'] })).toBe(true);
    expect(canAccess(d, { orgPath: ['st', 'd2', 'b1', 'f1', 'v1'] })).toBe(false);
  });
  it('limits an ASHA to her own records', () => {
    const a: Actor = { userId: 'a1', role: 'asha', orgPath: ['st', 'd1', 'b1', 'f1', 'v1'] };
    const path = ['st', 'd1', 'b1', 'f1', 'v1'];
    expect(canAccess(a, { orgPath: path, ownerId: 'a1' })).toBe(true);
    expect(canAccess(a, { orgPath: path, ownerId: 'a2' })).toBe(false);
  });
  it('does not let a narrower actor see a wider record', () => {
    expect(canAccess(anm, { orgPath: ['st', 'd1'] })).toBe(false);
  });
  it('lets super_admin see everything', () => {
    expect(
      canAccess({ userId: 's', role: 'super_admin', orgPath: ['x'] }, { orgPath: ['y'] }),
    ).toBe(true);
  });
});

describe('visit type definitions', () => {
  it('asks BP once even though it is two fields', () => {
    expect(missingAskKeys('pregnancy', { pregnancyMonths: 7 })).toEqual(['bp', 'weightKg']);
  });
  it('returns nothing when all required fields are present', () => {
    expect(
      missingAskKeys('pregnancy', {
        pregnancyMonths: 7,
        bpSystolic: 120,
        bpDiastolic: 80,
        weightKg: 54,
      }),
    ).toEqual([]);
  });
  it('rejects implausible values', () => {
    expect(isValidFieldValue('pregnancy', 'weightKg', 540)).toBe(false);
    expect(isValidFieldValue('pregnancy', 'weightKg', 54)).toBe(true);
    expect(isValidFieldValue('pregnancy', 'swelling', 1)).toBe(false);
    expect(isValidFieldValue('newborn', 'weightKg', 3.2)).toBe(true);
  });
});

describe('schemas', () => {
  it('applies registry defaults', () => {
    const m = ModelRegistryEntry.parse({
      id: 'm',
      name: 'M',
      adapter: 'rules',
      runsOn: 'device',
      capability: 'conversation',
      languages: ['*'],
      timeoutMs: 1000,
      dataLeavesInfrastructure: false,
    });
    expect(m.enabled).toBe(true);
    expect(m.health).toBe('unknown');
    expect(m.keyless).toBe(false);
  });
  it('validates routing rules', () => {
    expect(() =>
      RoutingRule.parse({ id: 'r', name: 'r', capability: 'stt', priority: 1 }),
    ).toThrow();
    expect(
      RoutingRule.parse({ id: 'r', name: 'r', capability: 'stt', priority: 1, primary: 'a' })
        .fallbacks,
    ).toEqual([]);
  });
  it('requires a client UUID and hierarchy path on visits', () => {
    expect(() => Visit.parse({})).toThrow();
  });
});
