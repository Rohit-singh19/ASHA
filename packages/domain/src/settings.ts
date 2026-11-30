import { z } from 'zod';
import { LANGUAGE_CODES } from './languages';
import { Preset } from './routing';

/**
 * Remote configuration: versioned on the server, applied without restart, read by
 * clients on load and periodically. Contains no secrets.
 */
export const SettingsValues = z.object({
  voice: z.object({
    /** Silero VAD speech probability threshold. */
    speechThreshold: z.number().min(0.1).max(0.95),
    minSpeechMs: z.number().int().min(50).max(2000),
    /** Silence that ends a turn. Longer for people who pause while thinking. */
    endSilenceMs: z.number().int().min(500).max(5000),
    preSpeechPadMs: z.number().int().min(0).max(1000),
    maxTurnMs: z.number().int().min(5000).max(60000),
    speechRate: z.number().min(0.5).max(1.5),
    /** Prompts get shorter after this many successful visits. */
    shortPromptAfterVisits: z.number().int().min(0).max(100),
    quietModeDefault: z.boolean(),
  }),
  privacy: z.object({
    /**
     * May health data go to cloud models (including the browser vendor's speech service)?
     * The demo default is true so the app works with no keys; set false for a
     * privacy-first district, which then needs self-hosted speech.
     */
    districtAllowsCloud: z.boolean(),
    routingPreset: Preset,
  }),
  languages: z.object({
    enabled: z.array(z.enum(LANGUAGE_CODES)).min(1),
    default: z.enum(LANGUAGE_CODES),
  }),
  features: z.record(z.string(), z.boolean()),
});
export type SettingsValues = z.infer<typeof SettingsValues>;

export const DEFAULT_SETTINGS: SettingsValues = {
  voice: {
    speechThreshold: 0.5,
    minSpeechMs: 250,
    endSilenceMs: 1500,
    preSpeechPadMs: 300,
    maxTurnMs: 20000,
    speechRate: 1,
    shortPromptAfterVisits: 10,
    quietModeDefault: false,
  },
  privacy: { districtAllowsCloud: true, routingPreset: 'cost_saver' },
  languages: { enabled: ['hi', 'mr', 'en'], default: 'hi' },
  features: { demoMode: true, offlineSpeechPack: false, voiceBargeIn: false },
};
