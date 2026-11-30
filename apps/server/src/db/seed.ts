import { count } from 'drizzle-orm';
import { DEFAULT_SETTINGS, evaluateDanger, hasUrgentSign } from '@asha/domain';
import type { VisitFields } from '@asha/domain';
import type { AppContext } from '../context';
import {
  alerts,
  ashaProfiles,
  beneficiaries,
  consents,
  households,
  incentiveTasks,
  orgUnits,
  settingsVersions,
  users,
  visits,
} from './schema';

const DAY = 86_400_000;

const STATE = 'st-demo';
const DISTRICT = 'd-demo';
const BLOCK = 'b-demo';
const FACILITY = 'f-demo';
const FAC_PATH = [STATE, DISTRICT, BLOCK, FACILITY];
const villagePath = (v: string) => [...FAC_PATH, v];

/** Demo people. Names are fictional. Rajpur is the demo ASHA's village. */
const VILLAGES = [
  { id: 'v-rajpur', name: 'राजपुर' },
  { id: 'v-shivpur', name: 'शिवपुर' },
  { id: 'v-nayagaon', name: 'नयागाँव' },
];

interface Person {
  id: string;
  name: string;
  category: 'pregnant' | 'newborn' | 'child';
  asha: string;
  village: string;
  husband?: string;
  /** Days ago of each past visit, oldest first, with the readings taken. */
  visits: { daysAgo: number; fields: VisitFields }[];
}

const preg = (
  months: number,
  sys: number,
  dia: number,
  kg: number,
  extra: VisitFields = {},
): VisitFields => ({
  pregnancyMonths: months,
  bpSystolic: sys,
  bpDiastolic: dia,
  weightKg: kg,
  ...extra,
});

const PEOPLE: Person[] = [
  // Rajpur, ASHA Rekha. Two women whose names sound the same (the near-duplicate case).
  {
    id: 'ben-sunita-r',
    name: 'सुनीता देवी',
    category: 'pregnant',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'रमेश',
    visits: [
      { daysAgo: 62, fields: preg(5, 118, 76, 52) },
      { daysAgo: 33, fields: preg(6, 126, 82, 53) },
    ],
  },
  {
    id: 'ben-sunita-d',
    name: 'सुनिता देवी',
    category: 'pregnant',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'दिनेश',
    visits: [{ daysAgo: 12, fields: preg(4, 112, 72, 49) }],
  },
  {
    id: 'ben-geeta',
    name: 'गीता कुमारी',
    category: 'pregnant',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'अजय',
    visits: [
      { daysAgo: 40, fields: preg(7, 134, 86, 58) },
      { daysAgo: 8, fields: preg(8, 142, 92, 60, { swelling: true }) },
    ],
  },
  {
    id: 'ben-radha',
    name: 'राधा देवी',
    category: 'newborn',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'विजय',
    visits: [{ daysAgo: 6, fields: { ageDays: 4, weightKg: 3, feedingWell: true } }],
  },
  {
    id: 'ben-pinki',
    name: 'पिंकी',
    category: 'child',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    visits: [{ daysAgo: 45, fields: { ageMonths: 9, weightKg: 8, vaccineGiven: true } }],
  },
  {
    id: 'ben-meera',
    name: 'मीरा बाई',
    category: 'pregnant',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'दीपक',
    visits: [{ daysAgo: 38, fields: preg(5, 120, 78, 54) }],
  },
  {
    id: 'ben-anjali',
    name: 'अंजलि शर्मा',
    category: 'newborn',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'अमित',
    visits: [{ daysAgo: 5, fields: { ageDays: 14, weightKg: 3.4, feedingWell: true } }],
  },
  {
    id: 'ben-pooja',
    name: 'पूजा वर्मा',
    category: 'pregnant',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'संजय',
    visits: [],
  },
  {
    id: 'ben-ritu',
    name: 'रितु देवी',
    category: 'child',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'रोहित',
    visits: [{ daysAgo: 42, fields: { ageMonths: 18, weightKg: 9.5 } }],
  },
  {
    id: 'ben-shanti',
    name: 'शांति देवी',
    category: 'pregnant',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'मनोज',
    visits: [{ daysAgo: 34, fields: preg(6, 138, 88, 56) }],
  },
  {
    id: 'ben-aarav',
    name: 'आरव',
    category: 'newborn',
    asha: 'asha-rekha',
    village: 'v-rajpur',
    husband: 'सतीश',
    visits: [{ daysAgo: 4, fields: { ageDays: 21, weightKg: 3.8, feedingWell: true } }],
  },
  // Shivpur, ASHA Meena.
  {
    id: 'ben-kamla',
    name: 'कमला देवी',
    category: 'pregnant',
    asha: 'asha-meena',
    village: 'v-shivpur',
    husband: 'सुरेश',
    visits: [{ daysAgo: 31, fields: preg(3, 110, 70, 50) }],
  },
  {
    id: 'ben-rani',
    name: 'रानी',
    category: 'newborn',
    asha: 'asha-meena',
    village: 'v-shivpur',
    husband: 'मनोज',
    visits: [{ daysAgo: 5, fields: { ageDays: 2, weightKg: 2.8, feedingWell: true } }],
  },
  {
    id: 'ben-guddu',
    name: 'गुड्डू',
    category: 'child',
    asha: 'asha-meena',
    village: 'v-shivpur',
    visits: [{ daysAgo: 20, fields: { ageMonths: 14, weightKg: 10, vaccineGiven: true } }],
  },
  // Nayagaon, ASHA Poonam.
  {
    id: 'ben-mamta',
    name: 'ममता देवी',
    category: 'pregnant',
    asha: 'asha-poonam',
    village: 'v-nayagaon',
    husband: 'राजेश',
    visits: [{ daysAgo: 28, fields: preg(8, 122, 80, 62) }],
  },
  {
    id: 'ben-sita',
    name: 'सीता',
    category: 'newborn',
    asha: 'asha-poonam',
    village: 'v-nayagaon',
    husband: 'संजय',
    visits: [],
  },
  {
    id: 'ben-anju',
    name: 'अंजू कुमारी',
    category: 'pregnant',
    asha: 'asha-poonam',
    village: 'v-nayagaon',
    husband: 'प्रदीप',
    visits: [{ daysAgo: 3, fields: preg(5, 116, 74, 54) }],
  },
  {
    id: 'ben-chhotu',
    name: 'छोटू',
    category: 'child',
    asha: 'asha-poonam',
    village: 'v-nayagaon',
    visits: [{ daysAgo: 50, fields: { ageMonths: 20, weightKg: 11 } }],
  },
];

const VISIT_TYPE = { pregnant: 'pregnancy', newborn: 'newborn', child: 'child' } as const;
const TASK = {
  pregnancy: { taskType: 'anc_visit', rupees: 100 },
  newborn: { taskType: 'hbnc_visit', rupees: 250 },
  child: { taskType: 'immunisation_followup', rupees: 100 },
} as const;

/**
 * Seed demo data on first start only. Idempotent: does nothing if users already exist.
 * Everything here is fictional; incentive rates are MOCK.
 */
export async function seedIfEmpty(ctx: AppContext): Promise<boolean> {
  const [{ n } = { n: 0 }] = await ctx.db.select({ n: count() }).from(users);
  if (n > 0) return false;
  const now = ctx.now();

  await ctx.db.transaction(async (tx) => {
    await tx
      .insert(orgUnits)
      .values([
        { id: STATE, level: 'state', parentId: null, name: 'डेमो राज्य' },
        { id: DISTRICT, level: 'district', parentId: STATE, name: 'डेमो ज़िला' },
        { id: BLOCK, level: 'block', parentId: DISTRICT, name: 'डेमो ब्लॉक' },
        { id: FACILITY, level: 'facility', parentId: BLOCK, name: 'डेमो प्राथमिक स्वास्थ्य केंद्र' },
        ...VILLAGES.map((v) => ({ id: v.id, level: 'village', parentId: FACILITY, name: v.name })),
      ]);

    await tx.insert(users).values([
      {
        id: 'asha-rekha',
        name: 'रेखा कुमारी',
        role: 'asha',
        language: 'hi',
        orgPath: villagePath('v-rajpur'),
      },
      {
        id: 'asha-meena',
        name: 'मीना देवी',
        role: 'asha',
        language: 'hi',
        orgPath: villagePath('v-shivpur'),
      },
      {
        id: 'asha-poonam',
        name: 'पूनम सिंह',
        role: 'asha',
        language: 'mr',
        orgPath: villagePath('v-nayagaon'),
      },
      {
        id: 'anm-sarita',
        name: 'सरिता वर्मा (एएनएम)',
        role: 'anm',
        language: 'hi',
        orgPath: FAC_PATH,
      },
      {
        id: 'admin-demo',
        name: 'प्रोग्राम एडमिन',
        role: 'programme_admin',
        language: 'en',
        orgPath: [STATE],
      },
    ]);

    const ashaVillage: Record<string, string> = {
      'asha-rekha': 'v-rajpur',
      'asha-meena': 'v-shivpur',
      'asha-poonam': 'v-nayagaon',
    };
    await tx.insert(ashaProfiles).values(
      Object.entries(ashaVillage).map(([userId, villageId]) => ({
        userId,
        anmUserId: 'anm-sarita',
        villageId,
        // Rekha has not done onboarding, so the demo can show it; the others have.
        onboardedAt: userId === 'asha-rekha' ? null : now,
      })),
    );

    await tx.insert(households).values(
      VILLAGES.map((v) => ({
        id: `hh-${v.id}`,
        headName: 'डेमो परिवार',
        landmark: 'पंचायत भवन के पास',
        orgPath: villagePath(v.id),
      })),
    );

    for (const p of PEOPLE) {
      await tx.insert(beneficiaries).values({
        id: p.id,
        name: p.name,
        category: p.category,
        householdId: `hh-${p.village}`,
        ashaUserId: p.asha,
        husbandName: p.husband ?? null,
        expectedDeliveryDate: p.category === 'pregnant' ? new Date(now.getTime() + 60 * DAY) : null,
        dateOfBirth: p.category === 'pregnant' ? null : new Date(now.getTime() - 200 * DAY),
        consentGiven: true,
        orgPath: villagePath(p.village),
      });
      await tx.insert(consents).values({
        id: `consent-${p.id}`,
        beneficiaryId: p.id,
        purpose: 'home-visit health records',
        givenAt: new Date(now.getTime() - 90 * DAY),
        recordedBy: p.asha,
      });
      for (const [i, v] of p.visits.entries()) {
        const clientId = `seed-${p.id}-${i}`;
        const recordedAt = new Date(now.getTime() - v.daysAgo * DAY);
        const signs = evaluateDanger(v.fields);
        const type = VISIT_TYPE[p.category];
        await tx.insert(visits).values({
          clientId,
          version: 1,
          beneficiaryId: p.id,
          ashaUserId: p.asha,
          visitType: type,
          fields: v.fields as Record<string, number | boolean>,
          recordedAt,
          receivedAt: recordedAt,
          dangerCodes: signs.map((s) => s.code),
          orgPath: villagePath(p.village),
        });
        if (signs.length > 0) {
          // Old danger visits are already handled, so the demo dashboard starts calm.
          await tx.insert(alerts).values({
            id: `alert-${clientId}`,
            visitClientId: clientId,
            beneficiaryId: p.id,
            codes: signs.map((s) => s.code),
            urgent: hasUrgentSign(signs),
            status: 'handled',
            createdAt: recordedAt,
            handledAt: new Date(recordedAt.getTime() + 3_600_000),
            handledBy: 'anm-sarita',
            orgPath: villagePath(p.village),
          });
        }
        const month = recordedAt.toISOString().slice(0, 7);
        const thisMonth = now.toISOString().slice(0, 7);
        await tx.insert(incentiveTasks).values({
          id: `inc-${clientId}`,
          ashaUserId: p.asha,
          taskType: TASK[type].taskType,
          amountRupees: TASK[type].rupees,
          status: month === thisMonth ? 'complete' : 'paid',
          visitClientId: clientId,
          month,
          orgPath: villagePath(p.village),
        });
      }
    }
    // A pending task so the incentive screen shows all three states (mock).
    await tx.insert(incentiveTasks).values({
      id: 'inc-pending-rekha',
      ashaUserId: 'asha-rekha',
      taskType: 'anc_visit',
      amountRupees: 100,
      status: 'pending',
      visitClientId: null,
      month: now.toISOString().slice(0, 7),
      orgPath: villagePath('v-rajpur'),
    });
    await tx.insert(settingsVersions).values({
      version: 1,
      values: DEFAULT_SETTINGS,
      changedBy: 'admin-demo',
      changedAt: now,
      note: 'initial defaults',
    });
  });
  return true;
}
