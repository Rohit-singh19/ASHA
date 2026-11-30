import { visitTypes } from '@asha/domain';
import type { VisitFields, VisitTypeId } from '@asha/domain';
import { packChain } from '@asha/i18n';
import type { PromptText, SummaryKey } from '@asha/i18n';
import type { SpeakItem } from './types';

/** Prompts get shorter after about 10 successful visits (spec 4.6); configurable in admin. */
export const DEFAULT_SHORT_PROMPT_AFTER = 10;

export function shouldUseShortPrompts(
  completedVisits: number,
  threshold = DEFAULT_SHORT_PROMPT_AFTER,
): boolean {
  return completedVisits >= threshold;
}

function fill(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? ''));
}

function promptText(lang: string, id: SpeakItem['promptId']): PromptText | undefined {
  for (const pack of packChain(lang)) {
    const t = pack.prompts[id];
    if (t) return t;
  }
  return undefined;
}

/**
 * Text for a prompt in the user's language, falling back to Hindi then English
 * for prompts the language pack does not have yet.
 */
export function renderPrompt(lang: string, item: SpeakItem, short: boolean): string {
  const t = promptText(lang, item.promptId);
  if (!t) return '';
  return fill(short ? t.short : t.long, item.vars);
}

function template(lang: string, key: SummaryKey): string {
  for (const pack of packChain(lang)) {
    const t = pack.summary[key];
    if (t) return t;
  }
  return '';
}

/** Spoken read-back of a visit: "7 महीने, बीपी 130 बाय 90, वज़न 54 किलो, पैर में सूजन". */
export function summarizeVisit(lang: string, type: VisitTypeId, f: VisitFields): string {
  const parts: string[] = [];
  const num = (key: SummaryKey, v: number): void => {
    parts.push(fill(template(lang, key), { v }));
  };
  for (const def of visitTypes[type].fields) {
    const v = f[def.key];
    if (v === undefined) continue;
    switch (def.key) {
      case 'bpSystolic':
        if (typeof v === 'number' && typeof f.bpDiastolic === 'number') {
          parts.push(fill(template(lang, 'bp'), { sys: v, dia: f.bpDiastolic }));
        }
        break;
      case 'bpDiastolic':
        break;
      case 'feedingWell':
        parts.push(template(lang, v === true ? 'feedingWell_true' : 'feedingWell_false'));
        break;
      case 'fever':
        if (v === true && f.highFever !== true) parts.push(template(lang, 'fever'));
        break;
      case 'pregnancyMonths':
      case 'weightKg':
      case 'ageDays':
      case 'ageMonths':
        if (typeof v === 'number') num(def.key, v);
        break;
      default:
        if (v === true) parts.push(template(lang, def.key));
    }
  }
  return parts.join(', ');
}
