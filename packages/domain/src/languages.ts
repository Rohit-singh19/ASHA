import { z } from 'zod';

/** Launch set from spec section 5. Adding a language = adding content in packages/i18n. */
export const LANGUAGE_CODES = [
  'hi',
  'bn',
  'mr',
  'te',
  'ta',
  'gu',
  'kn',
  'or',
  'ml',
  'pa',
  'as',
  'en',
] as const;
export const LanguageCode = z.enum(LANGUAGE_CODES);
export type LanguageCode = z.infer<typeof LanguageCode>;
