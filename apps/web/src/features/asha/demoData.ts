import type { BeneficiaryDto } from '@asha/api-client';

export interface DueItem {
  beneficiaryId: string;
  name: string;
  category: string;
  village: string | null;
  lastVisitAt: string | null;
  daysSinceLastVisit: number | null;
  overdue: boolean;
}

export const DEMO_BENEFICIARIES: BeneficiaryDto[] = [
  {
    id: 'ben-geeta',
    name: 'गीता कुमारी (Geeta Kumari)',
    category: 'pregnant',
    village: 'राजपुर',
    husbandName: 'अजय',
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-sunita-r',
    name: 'सुनीता देवी (Sunita Devi)',
    category: 'pregnant',
    village: 'राजपुर',
    husbandName: 'रमेश',
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-radha',
    name: 'राधा देवी (Radha Devi)',
    category: 'newborn',
    village: 'राजपुर',
    husbandName: 'विजय',
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-anjali',
    name: 'अंजलि शर्मा (Anjali Sharma)',
    category: 'newborn',
    village: 'राजपुर',
    husbandName: 'अमित',
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-aarav',
    name: 'आरव (Aarav)',
    category: 'newborn',
    village: 'राजपुर',
    husbandName: 'सतीश',
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-meera',
    name: 'मीरा बाई (Meera Bai)',
    category: 'pregnant',
    village: 'राजपुर',
    husbandName: 'दीपक',
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-shanti',
    name: 'शांति देवी (Shanti Devi)',
    category: 'pregnant',
    village: 'राजपुर',
    husbandName: 'मनोज',
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-pooja',
    name: 'पूजा वर्मा (Pooja Verma)',
    category: 'pregnant',
    village: 'राजपुर',
    husbandName: 'संजय',
    consentGiven: false,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-pinki',
    name: 'पिंकी (Pinki)',
    category: 'child',
    village: 'राजपुर',
    husbandName: null,
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
  {
    id: 'ben-ritu',
    name: 'रितु देवी (Ritu Devi)',
    category: 'child',
    village: 'राजपुर',
    husbandName: null,
    consentGiven: true,
    ashaUserId: 'asha-rekha',
  },
];

const now = Date.now();
const DAY = 86_400_000;

export const DEMO_DUE_LIST: DueItem[] = [
  {
    beneficiaryId: 'ben-geeta',
    name: 'गीता कुमारी (Geeta Kumari)',
    category: 'pregnant',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 8 * DAY).toISOString(),
    daysSinceLastVisit: 8,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-radha',
    name: 'राधा देवी (Radha Devi)',
    category: 'newborn',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 6 * DAY).toISOString(),
    daysSinceLastVisit: 6,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-anjali',
    name: 'अंजलि शर्मा (Anjali Sharma)',
    category: 'newborn',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 5 * DAY).toISOString(),
    daysSinceLastVisit: 5,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-aarav',
    name: 'आरव (Aarav)',
    category: 'newborn',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 4 * DAY).toISOString(),
    daysSinceLastVisit: 4,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-meera',
    name: 'मीरा बाई (Meera Bai)',
    category: 'pregnant',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 38 * DAY).toISOString(),
    daysSinceLastVisit: 38,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-shanti',
    name: 'शांति देवी (Shanti Devi)',
    category: 'pregnant',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 34 * DAY).toISOString(),
    daysSinceLastVisit: 34,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-sunita-r',
    name: 'सुनीता देवी (Sunita Devi)',
    category: 'pregnant',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 33 * DAY).toISOString(),
    daysSinceLastVisit: 33,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-pinki',
    name: 'पिंकी (Pinki)',
    category: 'child',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 45 * DAY).toISOString(),
    daysSinceLastVisit: 45,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-ritu',
    name: 'रितु देवी (Ritu Devi)',
    category: 'child',
    village: 'राजपुर',
    lastVisitAt: new Date(now - 42 * DAY).toISOString(),
    daysSinceLastVisit: 42,
    overdue: true,
  },
  {
    beneficiaryId: 'ben-pooja',
    name: 'पूजा वर्मा (Pooja Verma)',
    category: 'pregnant',
    village: 'राजपुर',
    lastVisitAt: null,
    daysSinceLastVisit: null,
    overdue: false,
  },
];
