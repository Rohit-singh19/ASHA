import type { CommandIntent } from '@asha/i18n';
import { extractVisitFields } from './fields';
import { getLexicon } from './lexicon';
import { contentTokens, findPhrase, tokenize } from './text';

export type Intent = CommandIntent | 'correction' | 'unknown';

export interface IntentResult {
  intent: Intent;
  /** 1 = the whole utterance was the command; lower = found inside a longer sentence. */
  confidence: number;
}

/**
 * Order matters: safety first (emergency), then the commands that must always work,
 * then navigation, and yes/no last because "ठीक है" appears in many sentences.
 */
const PRIORITY: CommandIntent[] = [
  'emergency',
  'undo',
  'full_guidance',
  'quiet_mode',
  'slower',
  'repeat',
  'help',
  'home',
  'back',
  'stop',
  'due_list',
  'record_visit',
  'incentives',
  'confirm_no',
  'confirm_yes',
];

/** Extra words allowed around a command phrase before we stop calling it a command. */
const SLACK = 2;

export function detectIntent(text: string, lang: string): IntentResult {
  const lex = getLexicon(lang);
  const all = tokenize(text);
  const tokens = contentTokens(all);
  if (tokens.length === 0) return { intent: 'unknown', confidence: 0 };

  // "नहीं, वज़न 54": a denial that carries a replacement value is a correction.
  const first = tokens[0] ?? '';
  if (tokens.length > 1 && lex.negations.has(first)) {
    const rest = all.slice(all.indexOf(first) + 1).join(' ');
    if (Object.keys(extractVisitFields(rest, lang).fields).length > 0) {
      return { intent: 'correction', confidence: 0.85 };
    }
  }

  for (const intent of PRIORITY) {
    for (const phrase of lex.commands.get(intent) ?? []) {
      if (findPhrase(tokens, phrase) < 0) continue;
      if (intent === 'emergency') {
        // An emergency word anywhere counts: a missed emergency costs far more than a false alarm.
        return { intent, confidence: tokens.length === phrase.length ? 1 : 0.95 };
      }
      if (tokens.length <= phrase.length + SLACK) {
        return { intent, confidence: tokens.length === phrase.length ? 1 : 0.85 };
      }
    }
  }

  // No command word, but the sentence carries visit data: she is dictating a visit.
  if (Object.keys(extractVisitFields(text, lang).fields).length > 0) {
    return { intent: 'record_visit', confidence: 0.6 };
  }
  return { intent: 'unknown', confidence: 0 };
}
