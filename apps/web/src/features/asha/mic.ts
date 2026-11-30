import { useCallback, useEffect, useRef, useState } from 'react';
import { networkQuality, chooseSttPath } from '../../voice/stt';
import { playEarcon } from '../../voice/earcons';
import type { AshaRuntime } from './boot';
import type { UiState } from './controller';

/** Phases where a question is waiting for her answer, so the mic opens again by itself. */
const CONVERSATIONAL = new Set<UiState['phase']>([
  'collecting',
  'confirming',
  'onboarding',
  'repair',
  'help',
  'listening',
]);

/** After this many silent turns in a row we stop re-opening: the app never listens on and on. */
const MAX_SILENT_TURNS = 2;

export type MicProblem = 'not-allowed' | 'not-supported' | 'network' | 'none' | null;

/**
 * Push-to-talk (spec 4.1). One tap starts a conversation; the mic then reopens after each
 * question and closes when she stops speaking. It never listens in the background:
 * leaving the screen, two silent turns, or a tap on stop all end it. A tap while the app is
 * talking stops the voice and starts listening (barge-in).
 */
export function useMic(rt: AshaRuntime | null, ui: UiState | null) {
  const [listening, setListening] = useState(false);
  /** Heard her, working out what to do (shown as "समझ रही हूँ" so silence never feels like a hang). */
  const [thinking, setThinking] = useState(false);
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<MicProblem>(null);
  const active = useRef(false);
  const silent = useRef(0);
  const busy = useRef(false);

  const listenOnce = useCallback(async () => {
    if (!rt || busy.current) return;
    busy.current = true;
    try {
      const prefs = rt.ctl.getPrefs();
      const phase = rt.ctl.getUi().phase;
      const intent =
        phase === 'emergency' ? 'emergency' : phase === 'onboarding' ? 'onboarding' : 'visit';
      const path = chooseSttPath({
        policy: rt.policy(),
        language: prefs.language,
        network: networkQuality(),
        intent,
        webSpeechSupported: rt.voice.webSpeechSupported,
      });
      if (path.kind === 'none') {
        // No speech option on this phone right now (or under this privacy setting): tap and text.
        setProblem(rt.voice.webSpeechSupported ? 'none' : 'not-supported');
        active.current = false;
        return;
      }
      setProblem(null);
      playEarcon('mic_start');
      await rt.ctl.micOpened();
      setListening(true);
      const off = rt.voice.onLevel(setLevel);
      const hints = (await rt.store.getBeneficiaries()).map((b) => b.name);
      const out = await rt.voice.listen(path, prefs.language, hints, intent);
      off();
      setListening(false);
      setLevel(0);
      playEarcon('mic_stop');
      if (out.text) {
        silent.current = 0;
        setThinking(true);
        try {
          await rt.ctl.utterance(out.text);
        } finally {
          setThinking(false);
        }
      } else if (out.problem === 'not-allowed' || out.problem === 'not-supported') {
        setProblem(out.problem);
        active.current = false;
        playEarcon('error');
      } else {
        silent.current += 1;
        if (silent.current >= MAX_SILENT_TURNS) active.current = false;
        await rt.ctl.silence();
      }
    } finally {
      busy.current = false;
    }
  }, [rt]);

  const toggle = useCallback(() => {
    if (!rt) return;
    if (listening) {
      active.current = false;
      rt.voice.cancel();
      return;
    }
    rt.ctl.stopSpeaking(); // barge-in
    active.current = true;
    silent.current = 0;
    void listenOnce();
  }, [rt, listening, listenOnce]);

  // Re-open the mic once the app has finished asking its question.
  useEffect(() => {
    if (!ui || !active.current) return;
    if (!CONVERSATIONAL.has(ui.phase)) {
      active.current = false;
      return;
    }
    if (!ui.speaking && !listening && !busy.current) void listenOnce();
  }, [ui, listening, listenOnce]);

  // Leaving the screen ends the conversation and closes the mic.
  useEffect(
    () => () => {
      active.current = false;
      rt?.voice.cancel();
    },
    [rt],
  );

  /** Read by the bars on every animation frame, so it is a getter and not state. */
  const bands = useCallback((): number[] | null => rt?.voice.bands() ?? null, [rt]);

  return { listening, thinking, level, problem, toggle, bands };
}
