import { getPack, hi } from '@asha/i18n';
import type { UiStringKey } from '@asha/i18n';

/** A UI word in her language, falling back to Hindi, so a half-translated pack never shows blanks. */
export function t(lang: string, key: UiStringKey): string {
  return getPack(lang).strings[key] ?? hi.strings[key] ?? key;
}

export const LANGUAGE_CHOICES = [
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' },
  { code: 'en', label: 'English' },
] as const;

/** A danger sign in everyday words, falling back to Hindi then to the code itself. */
export function dangerLabel(lang: string, code: string): string {
  return getPack(lang).dangerLabels?.[code] ?? hi.dangerLabels?.[code] ?? code;
}
