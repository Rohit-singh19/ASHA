import type { IconName } from '@asha/design-tokens';
import { visitTypes } from '@asha/domain';
import type { DangerCode, VisitFields, VisitTypeId } from '@asha/domain';
import { getPack, hi } from '@asha/i18n';
import { Badge } from '../../components/ui/controls';
import { Icon } from '../../components/ui/Icon';
import { dangerLabel, t } from '../../i18n';
import type { MicProblem } from './mic';

/** Pieces shared by the ASHA screens. Big, few, and always an icon next to words. */

// ---- The visit card: slots that fill in as she speaks ---------------------------------------

const SLOT_LABEL: Record<string, Record<string, string>> = {
  pregnancyMonths: { hi: 'महीने', en: 'months', mr: 'महिने' },
  bp: { hi: 'बीपी', en: 'BP', mr: 'बीपी' },
  weightKg: { hi: 'वज़न (किलो)', en: 'weight (kg)', mr: 'वजन (किलो)' },
  ageDays: { hi: 'दिन', en: 'days', mr: 'दिवस' },
  ageMonths: { hi: 'महीने', en: 'months', mr: 'महिने' },
  feedingWell: { hi: 'दूध', en: 'feeding', mr: 'दूध' },
};
const SLOT_ICON: Record<string, IconName> = {
  pregnancyMonths: 'pregnant-woman',
  bp: 'heart',
  weightKg: 'scale',
  ageDays: 'baby',
  ageMonths: 'child',
  feedingWell: 'baby',
};

export interface Slot {
  key: string;
  icon: IconName;
  label: string;
  value: string | null;
  danger: boolean;
}

/** The details this kind of visit needs, in the order they are asked, with what we have so far. */
export function slotsFor(lang: string, type: VisitTypeId | null, f: VisitFields): Slot[] {
  if (!type) return [];
  const keys: string[] = [];
  for (const def of visitTypes[type].fields)
    if (def.required && !keys.includes(def.askKey)) keys.push(def.askKey);
  return keys.map((key) => {
    let value: string | null = null;
    let danger = false;
    if (key === 'bp') {
      if (typeof f.bpSystolic === 'number' && typeof f.bpDiastolic === 'number') {
        value = `${f.bpSystolic}/${f.bpDiastolic}`;
        danger = f.bpSystolic >= 140 || f.bpDiastolic >= 90;
      }
    } else if (key === 'feedingWell') {
      if (typeof f.feedingWell === 'boolean') {
        value = f.feedingWell ? '✓' : '✗';
        danger = !f.feedingWell;
      }
    } else {
      const v = f[key as keyof VisitFields];
      if (typeof v === 'number') value = String(v);
    }
    return {
      key,
      icon: SLOT_ICON[key] ?? 'list',
      label: SLOT_LABEL[key]?.[lang] ?? SLOT_LABEL[key]?.['hi'] ?? key,
      value,
      danger,
    };
  });
}

export function SlotGrid({ slots, asking }: { slots: Slot[]; asking: string | null }) {
  return (
    <div className="slots">
      {slots.map((s) => {
        const filled = s.value !== null;
        const cls = [
          'slot',
          filled ? 'is-filled' : '',
          !filled && asking === s.key ? 'is-asking' : '',
          s.danger ? 'is-danger' : '',
        ].join(' ');
        return (
          // Re-keyed when the value changes so a corrected number pops in again.
          <div key={`${s.key}:${s.value ?? ''}`} className={cls}>
            <span className="slot-head">
              <Icon name={s.icon} size={24} />
              {s.label}
            </span>
            {filled && (
              <span className="check">
                <Icon name={s.danger ? 'warning' : 'check'} size={22} />
              </span>
            )}
            <span className={`slot-value${filled ? '' : ' empty'}`}>{s.value ?? '—'}</span>
          </div>
        );
      })}
    </div>
  );
}

const SYMPTOMS = ['swelling', 'bleeding', 'fits', 'highFever', 'fever'] as const;

export function SymptomChips({ lang, fields }: { lang: string; fields: VisitFields }) {
  const pack = getPack(lang);
  const on = SYMPTOMS.filter(
    (k) => fields[k] === true && !(k === 'fever' && fields.highFever === true),
  );
  if (on.length === 0) return null;
  return (
    <div className="chips">
      {on.map((k) => (
        <Badge key={k} tone={k === 'swelling' ? 'pending' : 'danger'} icon="warning">
          {pack.summary[k] ?? hi.summary[k] ?? k}
        </Badge>
      ))}
    </div>
  );
}

export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div
      className="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-label={label}
    >
      <span>
        {label} {done}/{total}
      </span>
      <span className="bar">
        <i style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}

// ---- Saved moment -----------------------------------------------------------------------------------

export function SuccessMark() {
  return (
    <div className="success-mark" aria-hidden="true">
      <svg
        width="52"
        height="52"
        viewBox="0 0 24 24"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </div>
  );
}

export function DangerBanner({
  lang,
  codes,
  urgent,
}: {
  lang: string;
  codes: DangerCode[];
  urgent: boolean;
}) {
  return (
    <div className="danger-banner" role="alert">
      <Icon name="warning" size={48} />
      <div style={{ flex: 1 }}>
        <strong>{t(lang, 'danger_label')}</strong>
        <span>{codes.map((c) => dangerLabel(lang, c)).join(' · ')}</span>
      </div>
      {urgent && <Icon name="phone" size={40} />}
    </div>
  );
}

export function micMessage(lang: string, p: MicProblem): string | null {
  void lang;
  if (p === 'not-allowed')
    return 'माइक की अनुमति नहीं मिली। फ़ोन की सेटिंग में माइक चालू करें, या नीचे लिखिए।';
  if (p === 'not-supported') return 'इस फ़ोन पर बोलना काम नहीं कर रहा। नीचे लिखिए।';
  if (p === 'none') return 'अभी इस सेटिंग में बोलना बंद है। नीचे लिखिए।';
  if (p === 'network') return 'नेटवर्क नहीं है। दोबारा कोशिश कीजिए, या नीचे लिखिए।';
  return null;
}
