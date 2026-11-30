import { eq } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { modelRegistry } from '../../db/schema';
import { listModels } from './registry';
import type { ModelView } from './registry';

export interface ProbeResult {
  id: string;
  ok: boolean;
  detail: string;
}

const PROBE_TIMEOUT_MS = 3000;

/**
 * Self-hosted services (IndicConformer, whisper.cpp, Ollama) expose `GET /health`. A
 * reachable service is marked healthy, an unreachable one down. Probing never switches a
 * model on: that needs a server adapter, which arrives with the local-ai profile (Phase 8).
 */
export async function probeModel(ctx: AppContext, m: ModelView): Promise<ProbeResult> {
  if (!m.baseUrl) return { id: m.id, ok: false, detail: 'No base URL is set.' };
  const base = m.baseUrl.replace(/\/$/, '');
  // /health where the service has one; otherwise its root page. Any answer below 500 means up.
  const tryUrl = async (url: string): Promise<Response | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      return await ctx.ai.fetch(url, { signal: controller.signal });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  let res = await tryUrl(`${base}/health`);
  if (res && res.status === 404) res = await tryUrl(base);
  const result: ProbeResult = !res
    ? { id: m.id, ok: false, detail: 'Could not be reached.' }
    : res.status < 500 && (res.ok || res.status === 404 || res.status === 405)
      ? { id: m.id, ok: true, detail: 'Reachable.' }
      : { id: m.id, ok: false, detail: `Health check returned ${res.status}.` };
  await ctx.db
    .update(modelRegistry)
    .set({ health: result.ok ? 'healthy' : 'down', healthCheckedAt: ctx.now() })
    .where(eq(modelRegistry.id, m.id));
  return result;
}

/** Startup step: probe every self-hosted model that has a base URL. */
export async function probeSelfHosted(ctx: AppContext): Promise<ProbeResult[]> {
  const targets = (await listModels(ctx)).filter((m) => m.runsOn === 'self-hosted' && m.baseUrl);
  const results = await Promise.all(targets.map((m) => probeModel(ctx, m)));
  for (const r of results)
    ctx.logger.info({ model: r.id, ok: r.ok }, 'self-hosted AI service probe');
  return results;
}
