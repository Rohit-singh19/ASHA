/**
 * Short sounds and vibration that tell her, without words or reading, what the app is
 * doing: the mic opened, the mic closed, something was saved, something went wrong
 * (spec 4.3). Failure to make a sound (autoplay rules, no vibration motor) is never an error.
 */
export type Earcon = 'mic_start' | 'mic_stop' | 'ok' | 'error' | 'alert';

const TONES: Record<Earcon, { freqs: number[]; ms: number; vibrate: number[] }> = {
  mic_start: { freqs: [660, 880], ms: 90, vibrate: [40] },
  mic_stop: { freqs: [660, 440], ms: 90, vibrate: [25, 40, 25] },
  ok: { freqs: [523, 659, 784], ms: 80, vibrate: [30] },
  error: { freqs: [330, 247], ms: 140, vibrate: [120] },
  // A new alert on the ANM's dashboard: three clear notes, unmistakable but not alarming.
  alert: { freqs: [784, 587, 784], ms: 130, vibrate: [60, 40, 60] },
};

let ctx: AudioContext | null = null;

export function playEarcon(kind: Earcon, enabled = true): void {
  if (!enabled) return;
  const t = TONES[kind];
  try {
    navigator.vibrate?.(t.vibrate);
  } catch {
    /* no vibration motor */
  }
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    const audio = ctx;
    void audio.resume();
    let at = audio.currentTime;
    for (const f of t.freqs) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + t.ms / 1000);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + t.ms / 1000 + 0.02);
      at += t.ms / 1000;
    }
  } catch {
    /* sound is a nicety, never a requirement */
  }
}
