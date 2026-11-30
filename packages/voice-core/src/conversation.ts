import { z } from 'zod';
import {
  FIELD_KEYS,
  VisitTypeId,
  evaluateDanger,
  isValidFieldValue,
  missingAskKeys,
  visitTypes,
} from '@asha/domain';
import type { DangerSign, FieldKey, VisitFields } from '@asha/domain';
import { COMMAND_INTENTS } from '@asha/i18n';
import { extractVisitFields } from './nlu/fields';
import { detectIntent } from './nlu/intents';

/**
 * The contract every conversation model follows (spec section 8). A model receives the
 * dialog state and what was said, and returns strict JSON: fields it extracted, a short
 * next utterance in the user's language, an intent and a confidence. Output is validated
 * with Zod; anything invalid falls back to the keyless rules engine.
 *
 * Models never decide danger. `evaluateDanger` runs on the merged fields afterwards.
 */

export const INTENT_VALUES = [...COMMAND_INTENTS, 'correction', 'unknown'] as const;

const FieldValues = z.record(z.string(), z.union([z.number(), z.boolean()]));

export const ConversationRequest = z.object({
  language: z.string().min(2).max(8),
  /** What the ASHA just said (a transcript, never audio). */
  text: z.string().max(1000),
  phase: z.string().max(32),
  visitType: VisitTypeId.nullable(),
  /** The question just asked, so a bare number can answer it. */
  askKey: z.string().max(32).nullable(),
  filledFields: FieldValues,
  missingFields: z.array(z.string().max(32)).max(20),
  shortPrompts: z.boolean(),
});
export type ConversationRequest = z.infer<typeof ConversationRequest>;

export const ConversationResponse = z.object({
  extractedFields: FieldValues,
  /** One or two simple sentences in the user's language, or null to use the stored prompt. */
  nextUtterance: z.string().max(400).nullable(),
  /** The stored prompt to use when `nextUtterance` is null. */
  promptId: z.string().max(64).nullable(),
  intent: z.enum(INTENT_VALUES),
  confidence: z.number().min(0).max(1),
});
export type ConversationResponse = z.infer<typeof ConversationResponse>;

/** What `isValidFieldValue` needs: only known keys, right kind, plausible range. */
export function sanitizeFields(
  visitType: VisitTypeId | null,
  fields: Record<string, unknown>,
): VisitFields {
  const out: VisitFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!(FIELD_KEYS as readonly string[]).includes(key)) continue;
    if (typeof value !== 'number' && typeof value !== 'boolean') continue;
    // Without a visit type we cannot range-check, so only the kind is checked.
    if (visitType && !isValidFieldValue(visitType, key as FieldKey, value)) continue;
    out[key as FieldKey] = value;
  }
  return out;
}

export function missingFor(visitType: VisitTypeId | null, filled: VisitFields): string[] {
  return visitType ? missingAskKeys(visitType, filled) : [];
}

/** The keyless, offline conversation "model": the deterministic NLU. Always succeeds. */
export function rulesTurn(req: ConversationRequest): ConversationResponse {
  const intent = detectIntent(req.text, req.language);
  const extracted = extractVisitFields(req.text, req.language, {
    ...(req.visitType ? { visitType: req.visitType } : {}),
    askKey: req.askKey,
  }).fields;
  const merged = { ...req.filledFields, ...extracted } as VisitFields;
  const next = missingFor(req.visitType, merged)[0];
  return {
    extractedFields: extracted as Record<string, number | boolean>,
    nextUtterance: null,
    promptId: next ? `ask_${next}` : req.visitType ? 'confirm_readback' : 'ask_who',
    intent: intent.intent,
    confidence:
      intent.intent === 'unknown' && Object.keys(extracted).length === 0
        ? 0
        : Math.max(intent.confidence, 0.6),
  };
}

/** Danger is decided here, from the merged fields, never by the model that produced them. */
export function dangerFor(req: ConversationRequest, res: ConversationResponse): DangerSign[] {
  return evaluateDanger({ ...req.filledFields, ...res.extractedFields } as VisitFields);
}

/** Field keys and their kinds across all visit types, for building a model's output schema. */
export function fieldKinds(): Record<FieldKey, 'number' | 'boolean'> {
  const kinds = {} as Record<FieldKey, 'number' | 'boolean'>;
  for (const type of Object.values(visitTypes)) for (const f of type.fields) kinds[f.key] = f.kind;
  return kinds;
}
