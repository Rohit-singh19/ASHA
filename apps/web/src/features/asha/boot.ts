import type { ApiClient, SessionUser } from '@asha/api-client';
import { DEFAULT_SETTINGS } from '@asha/domain';
import type { LanguageCode, SettingsValues } from '@asha/domain';
import { DEFAULT_VAD_CONFIG } from '@asha/voice-core';
import type { VadConfig } from '@asha/voice-core';
import { IdbStore } from '../../offline/store';
import type { Store } from '../../offline/store';
import { SyncEngine } from '../../offline/sync';
import type { SyncStatus } from '../../offline/sync';
import { createBrowserSpeaker } from '../../voice/speaker';
import { DEFAULT_POLICY, VoiceInput } from '../../voice/stt';
import type { PolicySnapshot } from '../../voice/stt';
import { AshaController } from './controller';
import type { Prefs } from './controller';
import { DEMO_BENEFICIARIES, DEMO_DUE_LIST } from './demoData';

/** Everything the ASHA screens need, built once per sign-in. */
export interface AshaRuntime {
  ctl: AshaController;
  sync: SyncEngine;
  voice: VoiceInput;
  store: Store;
  policy: () => PolicySnapshot;
  village: string | null;
  /** True if there is nothing cached and no network: she must connect once first. */
  needsFirstConnection: boolean;
  stop: () => void;
}

export function vadConfigFrom(s: SettingsValues): VadConfig {
  return {
    ...DEFAULT_VAD_CONFIG,
    speechThreshold: s.voice.speechThreshold,
    minSpeechMs: s.voice.minSpeechMs,
    endSilenceMs: s.voice.endSilenceMs,
    preSpeechPadMs: s.voice.preSpeechPadMs,
    maxTurnMs: s.voice.maxTurnMs,
  };
}

/**
 * Start the ASHA app for a signed-in user. Cached data is used first so it opens at once, even
 * with no network; fresh data is fetched when there is one and cached for next time. A
 * different person signing in on a shared phone gets a clean slate.
 */
export async function bootAsha(
  api: ApiClient,
  user: SessionUser,
  onSyncStatus: (s: SyncStatus) => void,
  store: Store = new IdbStore(),
): Promise<AshaRuntime> {
  if ((await store.getKv<string>('userId')) !== user.id) {
    await store.clearUserData();
    await store.setKv('userId', user.id);
  }

  // 1. Refresh from the server if we can; otherwise carry on with what the phone has.
  if (navigator.onLine) {
    const [people, due, profile, config, policy, tree] = await Promise.allSettled([
      api.beneficiaries(),
      api.dueList(user.id),
      api.profile(user.id),
      api.config(),
      api.policy(),
      api.orgTree(),
    ]);
    if (people.status === 'fulfilled') await store.setBeneficiaries(people.value.beneficiaries);
    if (due.status === 'fulfilled') await store.setKv('dueList', due.value.dueList);
    if (profile.status === 'fulfilled') await store.setKv('profile', profile.value);
    if (config.status === 'fulfilled') await store.setKv('settings', config.value.settings);
    if (policy.status === 'fulfilled') await store.setKv('policy', policy.value);
    if (tree.status === 'fulfilled') {
      const id = user.orgPath[user.orgPath.length - 1];
      await store.setKv('village', tree.value.units.find((u) => u.id === id)?.name ?? null);
    }
  }

  const [settings, profile, policy, village, cachedPeople] = await Promise.all([
    store.getKv<SettingsValues>('settings'),
    store.getKv<{
      onboarded: boolean;
      shortPrompts: boolean;
      quietMode: boolean;
      speechRate: number;
      completedVisits: number;
    }>('profile'),
    store.getKv<PolicySnapshot>('policy'),
    store.getKv<string | null>('village'),
    store.getBeneficiaries(),
  ]);

  // If local store has no beneficiaries (e.g. offline first use or static deployment), seed realistic demo visits
  let people = cachedPeople;
  if (!people || people.length === 0) {
    people = DEMO_BENEFICIARIES;
    await store.setBeneficiaries(DEMO_BENEFICIARIES);
    const existingDue = await store.getKv<unknown[]>('dueList');
    if (!existingDue || existingDue.length === 0) {
      await store.setKv('dueList', DEMO_DUE_LIST);
    }
  }

  const cfg = settings ?? DEFAULT_SETTINGS;

  // 2. Her own settings: what is on the phone wins; the server profile is the starting point.
  const saved = await store.getKv<Prefs>('prefs');
  const prefs: Prefs = saved ?? {
    language: (cfg.languages.enabled.includes(user.language as LanguageCode)
      ? user.language
      : cfg.languages.default) as LanguageCode,
    quietMode: profile?.quietMode ?? cfg.voice.quietModeDefault,
    shortPrompts: null,
    speechRate: profile?.speechRate ?? cfg.voice.speechRate,
    onboarded: profile?.onboarded ?? false,
  };
  // The server knows she finished onboarding even if this phone's copy was wiped.
  if (profile?.onboarded && !prefs.onboarded) prefs.onboarded = true;
  await store.setKv('prefs', prefs);

  // 3. Sending: outbox to server, whenever there is a network.
  // "Online" means the server answers, not merely that the phone shows a network.
  const isOnline = (): boolean => navigator.onLine && sync.isReachable();
  const sync: SyncEngine = new SyncEngine({
    store,
    api,
    now: () => new Date(),
    isOnline: () => navigator.onLine,
    onStatus: onSyncStatus,
  });
  const checkReachable = async (timeoutMs: number): Promise<boolean> => {
    if (!navigator.onLine) {
      sync.setReachable(false);
      return false;
    }
    try {
      const res = await fetch('/api/health', {
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
      sync.setReachable(res.ok);
      return res.ok;
    } catch {
      sync.setReachable(false);
      return false;
    }
  };
  const kick = (): void => {
    void sync.syncNow();
    // A cheap probe keeps the flag honest even when nothing is waiting to be sent.
    void checkReachable(3000);
  };
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', kick);
  const interval = window.setInterval(kick, 20_000);
  void sync.refresh();
  kick();

  const speaker = createBrowserSpeaker();
  const ctl = new AshaController(
    {
      store,
      sync,
      api,
      speaker,
      nav: (p) => window.dispatchEvent(new CustomEvent('asha:navigate', { detail: p })),
      tel: (n) => {
        window.location.href = `tel:${n}`;
      },
      now: () => new Date(),
      newId: () => crypto.randomUUID(),
      isOnline,
      checkReachable,
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (h) => window.clearTimeout(h as number),
    },
    {
      user: { id: user.id, name: user.name },
      prefs,
      village: village ?? null,
      completedVisits: profile?.completedVisits ?? 0,
      shortPromptAfterVisits: cfg.voice.shortPromptAfterVisits,
    },
  );

  const voice = new VoiceInput(api, () => vadConfigFrom(cfg));
  return {
    ctl,
    sync,
    voice,
    store,
    policy: () => policy ?? DEFAULT_POLICY,
    village: village ?? null,
    needsFirstConnection: cachedPeople.length === 0 && !isOnline(),
    stop: () => {
      window.removeEventListener('online', kick);
      document.removeEventListener('visibilitychange', kick);
      window.clearInterval(interval);
      voice.cancel();
    },
  };
}
