import { ModelRegistryEntry, RoutingRule } from '@asha/domain';

/**
 * Seed registry and preset rules. The server seeds these into the database on first
 * start (admin can edit them); the client uses them as the offline default.
 *
 * Honest data-flow notes (shown in admin):
 * - Chrome's Web Speech API sends audio to the browser vendor's servers, so it is
 *   flagged `dataLeavesInfrastructure: true`. Under "Privacy first" it is excluded, and
 *   until the whisper.cpp offline pack (P1) exists, STT then has no option and the app
 *   falls back to tap/text input.
 * - Per-unit costs are null until pricing is verified from each provider.
 */

const LAUNCH_REGIONAL = ['hi', 'bn', 'mr', 'te', 'ta', 'gu', 'kn', 'or', 'ml', 'pa', 'as'];

const base = { timeoutMs: 8000, baseUrl: null, costPerUnit: null, recentLatencyMs: null } as const;

export const SEED_REGISTRY: ModelRegistryEntry[] = [
  {
    ...base,
    id: 'stt-browser-webspeech',
    name: 'Browser speech (Web Speech API)',
    adapter: 'browser-webspeech',
    runsOn: 'device',
    capability: 'stt',
    // Support varies by Android/Chrome version; verified per device at runtime.
    languages: ['hi', 'en', 'mr', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'pa'],
    dataLeavesInfrastructure: true,
    keyless: true,
    worksOffline: false,
    health: 'healthy',
  },
  {
    ...base,
    id: 'stt-whispercpp-wasm',
    name: 'whisper.cpp on device (offline speech pack)',
    adapter: 'whispercpp-wasm',
    runsOn: 'device',
    capability: 'stt',
    languages: ['*'],
    dataLeavesInfrastructure: false,
    keyless: true,
    worksOffline: true,
    enabled: false, // P1: not built yet
  },
  {
    ...base,
    id: 'stt-whispercpp-server',
    name: 'whisper.cpp (regional speech, self-hosted)',
    adapter: 'whispercpp-server',
    runsOn: 'self-hosted',
    capability: 'stt',
    languages: ['hi', 'mr', 'en', 'bn', 'ta', 'te', 'gu', 'kn', 'ml', 'pa'],
    // Informational: the file the server loads (set WHISPER_MODEL_FILE to change it).
    modelId: 'ggml-small-q5_1',
    timeoutMs: 25000,
    dataLeavesInfrastructure: false,
    // Switched on at first start when LOCAL_STT_WHISPER_URL is set; otherwise an admin enables it.
    enabled: false,
  },
  {
    ...base,
    id: 'stt-indicconformer',
    name: 'AI4Bharat IndicConformer server',
    adapter: 'indicconformer-server',
    runsOn: 'self-hosted',
    capability: 'stt',
    languages: LAUNCH_REGIONAL,
    dataLeavesInfrastructure: false,
    enabled: false,
  },
  {
    ...base,
    id: 'stt-wispr',
    name: 'Wispr Flow',
    adapter: 'wispr',
    runsOn: 'cloud',
    capability: 'stt',
    languages: ['*'],
    dataLeavesInfrastructure: true,
    requiresKey: true,
    keySet: false,
  },
  {
    ...base,
    id: 'stt-bhashini',
    name: 'Bhashini (stub)',
    adapter: 'bhashini',
    runsOn: 'cloud',
    capability: 'stt',
    languages: LAUNCH_REGIONAL,
    dataLeavesInfrastructure: true,
    requiresKey: true,
    enabled: false, // P2 stub
  },
  {
    ...base,
    id: 'conv-rules',
    name: 'Rules engine',
    adapter: 'rules',
    runsOn: 'device',
    capability: 'conversation',
    languages: ['*'],
    dataLeavesInfrastructure: false,
    keyless: true,
    worksOffline: true,
    health: 'healthy',
  },
  {
    ...base,
    id: 'conv-anthropic',
    name: 'Claude (Anthropic API)',
    adapter: 'anthropic',
    runsOn: 'cloud',
    capability: 'conversation',
    languages: ['*'],
    // Model IDs live here, never hard-coded in the adapter. Sonnet selectable in admin.
    modelId: 'claude-haiku-5-5',
    dataLeavesInfrastructure: true,
    requiresKey: true,
    keySet: false,
    timeoutMs: 10000,
  },
  {
    ...base,
    id: 'conv-gemini',
    name: 'Google Gemini (free tier available)',
    adapter: 'google-gemini',
    runsOn: 'cloud',
    capability: 'conversation',
    languages: ['*'],
    // The cheapest stable model with a free tier when this was written. Registry data, not code:
    // check Google AI Studio and change it in Admin.
    modelId: 'gemini-3.1-flash-lite',
    dataLeavesInfrastructure: true,
    requiresKey: true,
    keySet: false,
    timeoutMs: 10000,
  },
  {
    ...base,
    id: 'conv-ollama',
    name: 'Local LLM (Ollama)',
    adapter: 'openai-compatible-llm',
    runsOn: 'self-hosted',
    capability: 'conversation',
    languages: ['*'],
    dataLeavesInfrastructure: false,
    enabled: false, // P1, profile local-ai
    timeoutMs: 15000,
  },
  {
    ...base,
    id: 'tts-audio-pack',
    name: 'Audio pack (pre-recorded prompts)',
    adapter: 'audio-pack',
    runsOn: 'device',
    capability: 'tts',
    languages: ['*'],
    dataLeavesInfrastructure: false,
    keyless: true,
    worksOffline: true,
    health: 'healthy',
  },
  {
    ...base,
    id: 'tts-browser',
    name: 'Browser speech synthesis',
    adapter: 'browser-tts',
    runsOn: 'device',
    capability: 'tts',
    languages: ['*'],
    dataLeavesInfrastructure: false,
    keyless: true,
    worksOffline: true,
    health: 'healthy',
  },
  {
    ...base,
    id: 'tts-indic-server',
    name: 'Indic TTS server (stub)',
    adapter: 'indic-tts-server',
    runsOn: 'self-hosted',
    capability: 'tts',
    languages: LAUNCH_REGIONAL,
    dataLeavesInfrastructure: false,
    enabled: false, // P2 stub
  },
].map((m) => ModelRegistryEntry.parse(m));

const rule = (r: Record<string, unknown>): RoutingRule =>
  RoutingRule.parse({ capability: 'stt', ...r });

/**
 * Ordered rules per capability. Lower priority number runs first. Preset rules sit
 * above the catch-all default (priority 100), which is keyless and works everywhere.
 */
export const SEED_RULES: RoutingRule[] = [
  // --- Speech to text ---
  rule({
    id: 'stt-whisper-regional',
    name: 'Regional speech first: whisper.cpp on our server',
    priority: 8,
    presets: ['cost_saver', 'privacy_first'],
    primary: 'stt-whispercpp-server',
    fallbacks: ['stt-indicconformer', 'stt-browser-webspeech'],
  }),
  rule({
    id: 'stt-escalate-low-confidence',
    name: 'Escalate low confidence to cloud',
    priority: 5,
    presets: ['cost_saver'],
    conditions: { previousConfidenceBelow: 0.6 },
    primary: 'stt-wispr',
    fallbacks: ['stt-indicconformer', 'stt-browser-webspeech'],
  }),
  rule({
    id: 'stt-cost-saver',
    name: 'Self-hosted first',
    priority: 10,
    presets: ['cost_saver'],
    primary: 'stt-indicconformer',
    fallbacks: ['stt-whispercpp-server', 'stt-browser-webspeech'],
  }),
  rule({
    id: 'stt-best-accuracy',
    name: 'Best accuracy: Wispr first',
    priority: 10,
    presets: ['best_accuracy'],
    primary: 'stt-wispr',
    fallbacks: ['stt-indicconformer', 'stt-whispercpp-server', 'stt-browser-webspeech'],
  }),
  rule({
    id: 'stt-privacy-first',
    name: 'Privacy first: our infrastructure only',
    priority: 10,
    presets: ['privacy_first'],
    primary: 'stt-indicconformer',
    fallbacks: ['stt-whispercpp-server', 'stt-whispercpp-wasm'],
  }),
  rule({
    id: 'stt-low-network',
    name: 'Low network: on device first',
    priority: 10,
    presets: ['low_network'],
    primary: 'stt-whispercpp-wasm',
    fallbacks: ['stt-browser-webspeech'],
  }),
  rule({
    id: 'stt-default',
    name: 'Default: browser speech',
    priority: 100,
    primary: 'stt-browser-webspeech',
    fallbacks: ['stt-whispercpp-wasm'],
  }),
  // --- Conversation ---
  rule({
    capability: 'conversation',
    id: 'conv-escalate-gemini',
    name: 'Escalate to Gemini on low confidence',
    priority: 4,
    presets: ['cost_saver', 'low_network'],
    conditions: { previousConfidenceBelow: 0.6 },
    primary: 'conv-gemini',
    fallbacks: ['conv-anthropic', 'conv-ollama'],
  }),
  rule({
    capability: 'conversation',
    id: 'conv-gemini-best',
    name: 'Best accuracy: Gemini first',
    priority: 9,
    presets: ['best_accuracy'],
    primary: 'conv-gemini',
    fallbacks: ['conv-anthropic', 'conv-ollama'],
  }),
  rule({
    capability: 'conversation',
    id: 'conv-escalate-low-confidence',
    name: 'Escalate to Claude on low confidence',
    priority: 5,
    presets: ['cost_saver'],
    conditions: { previousConfidenceBelow: 0.6 },
    primary: 'conv-anthropic',
    fallbacks: ['conv-ollama'],
  }),
  rule({
    capability: 'conversation',
    id: 'conv-best-accuracy',
    name: 'Best accuracy: Claude first',
    priority: 10,
    presets: ['best_accuracy'],
    primary: 'conv-anthropic',
    fallbacks: ['conv-ollama'],
  }),
  rule({
    capability: 'conversation',
    id: 'conv-privacy-first',
    name: 'Privacy first: local model',
    priority: 10,
    presets: ['privacy_first'],
    primary: 'conv-ollama',
    fallbacks: [],
  }),
  rule({
    capability: 'conversation',
    id: 'conv-default',
    name: 'Default: rules engine',
    priority: 100,
    primary: 'conv-rules',
    fallbacks: [],
  }),
  // --- Text to speech ---
  rule({
    capability: 'tts',
    id: 'tts-default',
    name: 'Audio pack, then browser voice',
    priority: 100,
    primary: 'tts-audio-pack',
    fallbacks: ['tts-browser'],
  }),
];
