import type { DangerSign, LanguageCode, VisitFields, VisitTypeId } from '@asha/domain';
import type { CommandIntent, PromptId } from '@asha/i18n';
import type { BeneficiaryRef } from '../nlu/beneficiary';

export type Phase =
  | 'idle'
  | 'onboarding'
  | 'listening'
  | 'collecting'
  | 'confirming'
  | 'saved'
  | 'undo_window'
  | 'emergency'
  | 'help'
  | 'repair';

/** A prompt to speak. The UI renders it with `renderPrompt` and plays audio pack or TTS. */
export interface SpeakItem {
  promptId: PromptId;
  vars?: Record<string, string | number>;
  /** Private details: in quiet mode show on screen instead of speaking aloud. */
  sensitive?: boolean;
}

export interface SavedVisit {
  clientId: string;
  beneficiaryId: string;
  visitType: VisitTypeId;
  fields: VisitFields;
  recordedAt: string;
  /** Source transcript for traceability. Audio is never stored. */
  transcript: string;
  dangerSigns: DangerSign[];
}

export interface DialogState {
  phase: Phase;
  lang: LanguageCode;
  userName: string;
  shortPrompts: boolean;
  quietMode: boolean;
  /** Overlay phases (listening, help, repair) hand control back to this phase. */
  returnTo: Phase | null;
  beneficiary: BeneficiaryRef | null;
  /** Look-alike names the ASHA must choose between. */
  candidates: BeneficiaryRef[];
  visitType: VisitTypeId | null;
  fields: VisitFields;
  /** Snapshots of `fields` before each change, for "पिछला बदलो". */
  history: VisitFields[];
  /** The question just asked; lets a bare number answer it. */
  askKey: string | null;
  awaitingCorrection: boolean;
  /** Utterances heard before we knew who the visit was about. */
  pendingTexts: string[];
  transcript: string[];
  /** 0 = fine. 1 = re-asked, 2 = offered choices, 3 = offered to call ANM. */
  repairLevel: 0 | 1 | 2 | 3;
  lastSpoken: SpeakItem[];
  lastSaved: SavedVisit | null;
  emergencyId: string | null;
}

export interface DialogContext {
  beneficiaries: readonly BeneficiaryRef[];
  online: boolean;
  onboarded: boolean;
  /** Supplied by the caller so the reducer stays pure. */
  newId: () => string;
  nowIso: string;
  dueCount: number;
  incentiveMonthTotal: number | null;
}

export type DialogEvent =
  | { type: 'start' }
  | { type: 'utterance'; text: string }
  /** A large on-screen button that maps to a command. */
  | { type: 'intent'; intent: CommandIntent }
  | { type: 'micOpened' }
  /** The mic closed with no speech detected. */
  | { type: 'silence' }
  | { type: 'undoExpired' };

export type NavTarget = 'home' | 'due_list' | 'incentives' | 'record_visit';

export type DialogEffect =
  | { type: 'navigate'; to: NavTarget }
  | { type: 'saveVisit'; record: SavedVisit }
  | { type: 'raiseAlert'; visitClientId: string; signs: DangerSign[]; urgent: boolean }
  | { type: 'undoSave'; visitClientId: string }
  | { type: 'startUndoTimer'; ms: number }
  | {
      type: 'raiseEmergency';
      emergencyId: string;
      beneficiaryId: string | null;
      transcript: string;
    }
  | { type: 'updateEmergency'; emergencyId: string; beneficiaryId: string }
  | { type: 'dial'; number: string }
  | { type: 'notifyAnm'; emergencyId: string }
  | { type: 'offerCallAnm' }
  | { type: 'showIncentives' }
  | { type: 'stopSpeech' }
  | { type: 'setSpeechRate'; change: 'slower' }
  | { type: 'setQuietMode'; on: boolean }
  | { type: 'setShortPrompts'; on: boolean }
  | { type: 'recordConsent'; consentId: string; beneficiaryId: string }
  | { type: 'completeOnboarding' };

export interface DialogResult {
  state: DialogState;
  speak: SpeakItem[];
  effects: DialogEffect[];
}
