import type { LanguageCode, ReviewStatus } from '@asha/domain';

/** Every prompt the dialog engine can ask for. Hindi must define all of them (tested). */
export const PROMPT_IDS = [
  'screen_home',
  'screen_due_list',
  'due_list_intro',
  'due_list_empty',
  'screen_record_visit',
  'ask_who',
  'disambiguate',
  'beneficiary_not_found',
  'ask_pregnancyMonths',
  'ask_bp',
  'ask_weightKg',
  'ask_ageDays',
  'ask_ageMonths',
  'ask_feedingWell',
  'consent_ask',
  'consent_recorded',
  'consent_declined',
  'confirm_readback',
  'ask_what_wrong',
  'corrected',
  'saved',
  'saved_offline',
  'danger_detected',
  'danger_urgent_offline',
  'undone',
  'undo_nothing',
  'emergency_calling',
  'emergency_patient_set',
  'incentives_summary',
  'incentives_loading',
  'repair_reask',
  'repair_choices',
  'repair_call_anm',
  'help_idle',
  'help_collecting',
  'help_confirming',
  'help_undo_window',
  'help_saved',
  'help_emergency',
  'help_onboarding',
  'onboarding_greet',
  'onboarding_mic',
  'onboarding_practice',
  'onboarding_done',
  'went_home',
  'went_back',
  'stopped',
  'slower_ok',
  'quiet_on',
  'quiet_off',
  'full_guidance_on',
  'nothing_to_repeat',
  'listening',
] as const;
export type PromptId = (typeof PROMPT_IDS)[number];

/** Long = full guidance for new users. Short = after ~10 successful visits. */
export interface PromptText {
  long: string;
  short: string;
}

export const UI_STRING_KEYS = [
  'app_name',
  'tagline',
  'home_today_list',
  'home_record_visit',
  'home_my_money',
  'emergency',
  'help',
  'back',
  'home',
  'yes',
  'no',
  'undo',
  'sync_ok',
  'sync_waiting',
  'mic_listening',
  'mic_thinking',
  'mic_saving',
  'danger_label',
  'done_label',
  'pending_label',
  'text_fallback_hint',
  'no_voice_hint',
  'mic_idle',
  'mic_speaking',
  'greeting',
  'what_today',
  'speak_hint',
  'type_instead',
  'today_label',
  'houses',
  'next_visit',
  'saved_title',
  'sent_label',
  'outbox_title',
  'outbox_empty',
  'sync_now',
  'close',
  'settings',
  'this_month',
  'who_visit',
  'details',
  'on',
  'off',
  'tab_home',
  'tab_list',
  'tab_money',
  'tab_settings',
  'listening_hint',
  'tap_when_done',
  'type_here',
  'next_up',
  'see_all',
  'visits_done',
  'visits_left',
  'earned_label',
  'tap_to_start',
  'start_visit_hint',
  'all_done_today',
  'logout',
  'language_label',
  'voice_label',
] as const;
export type UiStringKey = (typeof UI_STRING_KEYS)[number];

/**
 * How a number word combines:
 * - complete: a whole value 1-99 on its own (Hindi/Marathi, English teens)
 * - unit / tens: English-style, "twenty" + "one" = 21
 * - mult: 100 / 1000 multiplier ("एक सौ तीस")
 * - half: standalone fraction (डेढ़ = 1.5)
 * - add_half: "साढ़े सात" = 7.5, adds 0.5 to the next number
 */
export type NumberKind = 'complete' | 'unit' | 'tens' | 'mult' | 'half' | 'add_half';
export interface NumberWord {
  value: number;
  kind: NumberKind;
}

export const COMMAND_INTENTS = [
  'due_list',
  'record_visit',
  'emergency',
  'incentives',
  'help',
  'back',
  'home',
  'repeat',
  'slower',
  'stop',
  'undo',
  'full_guidance',
  'quiet_mode',
  'confirm_yes',
  'confirm_no',
] as const;
export type CommandIntent = (typeof COMMAND_INTENTS)[number];

export const CONCEPTS = [
  'swelling',
  'bleeding',
  'fits',
  'fever',
  'highFever',
  'notFeeding',
  'feeding',
] as const;
export type Concept = (typeof CONCEPTS)[number];

/** Templates for reading a saved visit back, per field. `{v}`, `{sys}`, `{dia}` are filled in. */
export const SUMMARY_KEYS = [
  'pregnancyMonths',
  'bp',
  'weightKg',
  'swelling',
  'bleeding',
  'fits',
  'fever',
  'highFever',
  'feedingWell_true',
  'feedingWell_false',
  'ageDays',
  'ageMonths',
  'vaccineGiven',
] as const;
export type SummaryKey = (typeof SUMMARY_KEYS)[number];

export interface Grammar {
  negations: string[];
  bpWords: string[];
  /** Words spoken between systolic and diastolic: "130 by 90", "130 ऊपर 90". */
  bpConnectors: string[];
  weightWords: string[];
  weightUnits: string[];
  monthUnits: string[];
  dayUnits: string[];
  /** Name parts that are common to many people (Devi, Kumari): matched with low weight. */
  honorifics: string[];
  /** Ordinals used to pick one of several candidates: "पहली", "दूसरी". Maps word to 1-based index. */
  ordinals: Record<string, number>;
}

/**
 * Everything a language needs, as data. Adding a language = adding a pack, no code
 * changes (spec section 5). Non-Hindi packs are Partial and fall back to Hindi.
 */
export interface LanguagePack {
  code: LanguageCode;
  englishName: string;
  nativeName: string;
  review: ReviewStatus;
  strings: Partial<Record<UiStringKey, string>>;
  prompts: Partial<Record<PromptId, PromptText>>;
  numbers: Record<string, NumberWord>;
  commands: Partial<Record<CommandIntent, string[]>>;
  grammar: Grammar;
  synonyms: Partial<Record<Concept, string[]>>;
  summary: Partial<Record<SummaryKey, string>>;
  /** What each danger sign is called, in everyday words, for the warning banner. */
  dangerLabels?: Partial<Record<string, string>>;
  /** Hints for speech recognition (names are added at runtime). */
  vocabulary: string[];
}
