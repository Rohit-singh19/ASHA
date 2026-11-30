import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Automatically locate and parse .env files from project root and current working directory
 * so developers don't have to worry about where the server process was invoked from.
 */
function parseEnvFile(filePath: string): void {
  try {
    if (!fs.existsSync(filePath)) return;
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match) continue;
      const key = match[1];
      let val = match[2]?.trim() ?? '';
      // Strip surrounding single or double quotes
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && (process.env[key] === undefined || process.env[key] === '')) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore read errors
  }
}

function loadAllEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(__dirname, '../../../.env'),
    path.resolve(__dirname, '../../.env'),
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '../dev.env'),
    path.resolve(process.cwd(), 'dev.env'),
  ];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (!seen.has(c)) {
      seen.add(c);
      parseEnvFile(c);
    }
  }
}

// Preload on module import
loadAllEnvFiles();

/**
 * Environment is validated once at startup. Every variable has a safe default so the
 * app starts with no .env file and no keys (hackathon requirement 3). Secrets are only
 * ever reported as booleans.
 */
const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v : undefined));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().default('postgres://asha:asha@localhost:5432/asha'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),
  /** Demo login is the P0 auth. Turn off for anything that is not a demo. */
  DEMO_LOGIN: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /** Folder served as the web app (index.html + assets). Unset: the built-in landing page. */
  WEB_DIR: optionalString,
  /** Per-user limit on the voice and conversation endpoints. */
  VOICE_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).max(600).default(30),
  APP_SECRET: optionalString,
  ADMIN_PIN: optionalString,
  WISPR_API_KEY: optionalString,
  ANTHROPIC_API_KEY: optionalString,
  /** Google AI Studio key for Gemini. GOOGLE_API_KEY is accepted as an alias. */
  GEMINI_API_KEY: optionalString,
  GOOGLE_API_KEY: optionalString,
  /** Optional bearer key for a whisper.cpp server that sits behind a gateway. */
  WHISPER_API_KEY: optionalString,
  LOCAL_STT_INDIC_URL: optionalString,
  LOCAL_STT_WHISPER_URL: optionalString,
  LOCAL_LLM_URL: optionalString,
  LOCAL_LLM_MODEL: optionalString,
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  if (env === process.env) {
    loadAllEnvFiles();
  }
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${problems}`);
  }
  // One name wins: GEMINI_API_KEY, else the GOOGLE_API_KEY alias.
  return {
    ...parsed.data,
    GEMINI_API_KEY: parsed.data.GEMINI_API_KEY ?? parsed.data.GOOGLE_API_KEY,
  };
}

/** Which optional keys are set, as booleans only. Safe to send to clients. */
export function keyStatus(config: Config): Record<string, boolean> {
  return {
    wispr: config.WISPR_API_KEY !== undefined,
    anthropic: config.ANTHROPIC_API_KEY !== undefined,
    gemini: config.GEMINI_API_KEY !== undefined,
    whisperKey: config.WHISPER_API_KEY !== undefined,
    localSttIndic: config.LOCAL_STT_INDIC_URL !== undefined,
    localSttWhisper: config.LOCAL_STT_WHISPER_URL !== undefined,
    localLlm: config.LOCAL_LLM_URL !== undefined,
    appSecret: config.APP_SECRET !== undefined,
  };
}
