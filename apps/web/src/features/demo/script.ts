import type { VisitFields } from '@asha/domain';

/**
 * The guided demo: one scripted home visit, from the ASHA's first word to the ANM acting on
 * the alert. It is a pure function of time (`stateAt`), so pausing, replaying and jumping
 * around need no bookkeeping, and the whole story is testable without a browser. Nothing here
 * touches the server, the microphone or any key: the demo works with the stack switched off.
 */
export type DemoStep = 'speak' | 'check' | 'confirm' | 'saved' | 'alert' | 'handled';
export const DEMO_STEPS: { id: DemoStep; en: string; hi: string }[] = [
  { id: 'speak', en: 'Speak', hi: 'बोलिए' },
  { id: 'check', en: 'Check', hi: 'जाँचिए' },
  { id: 'confirm', en: 'Confirm', hi: 'पक्का करें' },
  { id: 'saved', en: 'Saved', hi: 'लिख लिया' },
  { id: 'alert', en: 'Alert', hi: 'अलर्ट' },
  { id: 'handled', en: 'Handled', hi: 'कार्रवाई' },
];

export interface DemoMessage {
  id: number;
  from: 'bot' | 'me';
  text: string;
  textEn?: string;
}

export interface DemoState {
  t: number;
  step: DemoStep;
  messages: DemoMessage[];
  name: string | null;
  village: string | null;
  fields: VisitFields;
  asking: string | null;
  listening: boolean;
  /** A made-up voice level for the wave, 0..1. */
  level: number;
  phase: 'collecting' | 'confirming' | 'saved';
  tapYes: boolean;
  synced: boolean;
  alert: 'none' | 'open' | 'handled';
  caption: { en: string; hi: string };
  done: boolean;
}

export const DEMO_DURATION_MS = 21_500;

export const PERSON = { name: 'गीता कुमारी', village: 'राजपुर' } as const;

type Patch = (s: DemoState, nextId: () => number) => void;
interface Beat {
  at: number;
  apply: Patch;
}

const say =
  (from: 'bot' | 'me', text: string, textEn?: string): Patch =>
  (s, id) => {
    s.messages.push({ id: id(), from, text, textEn });
  };

const CAPTIONS: Record<DemoStep, { en: string; hi: string }> = {
  speak: {
    en: 'She taps the mic and speaks. No typing, no forms.',
    hi: 'माइक दबाकर बोलिए। लिखना नहीं पड़ता।',
  },
  check: {
    en: 'The card fills in as she speaks. High blood pressure is flagged at once.',
    hi: 'बोलते ही जानकारी भरती जाती है। ज़्यादा बीपी तुरंत दिखता है।',
  },
  confirm: {
    en: 'It reads everything back. One tap to say yes.',
    hi: 'सब पढ़कर सुनाया जाता है। एक दबाव से "हाँ"।',
  },
  saved: {
    en: 'Saved on the phone first, with 10 seconds to undo. The danger sign is shown in red.',
    hi: 'पहले फ़ोन में सुरक्षित। गलती हो तो 10 सेकंड में वापस ले सकती हैं।',
  },
  alert: {
    en: 'The moment there is a network, the ANM’s dashboard lights up.',
    hi: 'नेटवर्क आते ही एएनएम की स्क्रीन पर अलर्ट आ जाता है।',
  },
  handled: {
    en: 'The ANM acts and marks it handled. Nothing was missed.',
    hi: 'एएनएम कार्रवाई करती हैं। कोई मामला छूटा नहीं।',
  },
};

const step =
  (id: DemoStep): Patch =>
  (s) => {
    s.step = id;
    s.caption = CAPTIONS[id];
  };

const BEATS: Beat[] = [
  {
    at: 0,
    apply: (s, id) => {
      step('speak')(s, id);
      say(
        'bot',
        'विज़िट लिखनी है। किसकी विज़िट है? नाम और बीपी वगैरह बोलिए।',
        'Recording a visit. Whose visit is it? Please say the name and BP.',
      )(s, id);
    },
  },
  {
    at: 1_500,
    apply: (s) => {
      s.listening = true;
    },
  },
  {
    at: 4_300,
    apply: (s, id) => {
      s.listening = false;
      say(
        'me',
        'गीता कुमारी, 7 महीने, बीपी 150/100',
        'Geeta Kumari, 7 months, BP 150/100',
      )(s, id);
      s.name = PERSON.name;
      s.village = PERSON.village;
      Object.assign(s.fields, { pregnancyMonths: 7, bpSystolic: 150, bpDiastolic: 100 });
      step('check')(s, id);
    },
  },
  {
    at: 5_600,
    apply: (s, id) => {
      say(
        'bot',
        'गीता कुमारी का वज़न कितना था?',
        'What was Geeta Kumari’s weight?',
      )(s, id);
      s.asking = 'weightKg';
    },
  },
  {
    at: 6_800,
    apply: (s) => {
      s.listening = true;
    },
  },
  {
    at: 8_800,
    apply: (s, id) => {
      s.listening = false;
      say('me', '60 किलो', '60 kg')(s, id);
      s.fields.weightKg = 60;
      s.asking = null;
    },
  },
  {
    at: 10_000,
    apply: (s, id) => {
      say(
        'bot',
        'गीता कुमारी: 7 महीने, बीपी 150/100, वज़न 60 किलो। सही है?',
        'Geeta Kumari: 7 months, BP 150/100, weight 60 kg. Is this correct?',
      )(s, id);
      s.phase = 'confirming';
      s.asking = 'consent';
      step('confirm')(s, id);
    },
  },
  {
    at: 12_200,
    apply: (s) => {
      s.tapYes = true;
    },
  },
  {
    at: 12_900,
    apply: (s, id) => {
      s.tapYes = false;
      s.asking = null;
      s.phase = 'saved';
      step('saved')(s, id);
    },
  },
  {
    at: 14_400,
    apply: (s) => {
      s.synced = true;
    },
  },
  {
    at: 15_200,
    apply: (s, id) => {
      s.alert = 'open';
      step('alert')(s, id);
    },
  },
  {
    at: 18_000,
    apply: (s, id) => {
      s.alert = 'handled';
      step('handled')(s, id);
    },
  },
  {
    at: 20_500,
    apply: (s) => {
      s.done = true;
    },
  },
];

const initial = (t: number): DemoState => ({
  t,
  step: 'speak',
  messages: [],
  name: null,
  village: null,
  fields: {},
  asking: null,
  listening: false,
  level: 0,
  phase: 'collecting',
  tapYes: false,
  synced: false,
  alert: 'none',
  caption: CAPTIONS.speak,
  done: false,
});

/** A smooth, uneven "voice": two slow waves multiplied, so it swells and dips like speech. */
export function voiceLevel(t: number): number {
  return Math.min(1, Math.abs(Math.sin(t / 190) * 0.55 + Math.sin(t / 470) * 0.45) * 0.9 + 0.08);
}

/**
 * A made-up voice spectrum for the demo, which has no microphone: energy in the low and mid
 * bands with a few moving peaks (like vowels), scaled by the voice level. 24 bands, low to high.
 */
export function demoBands(t: number, level: number, count = 24): number[] {
  if (level <= 0) return new Array(count).fill(0);
  const bump = (i: number, centre: number, width: number): number =>
    Math.exp(-(((i - centre) / width) ** 2));
  return Array.from({ length: count }, (_, i) => {
    // Dynamic acoustic formants that dance with human voice harmonics
    const peak1 = 1.05 * bump(i, 5 + 2 * Math.sin(t / 260), 2.6);
    const peak2 = 0.85 * bump(i, 12 + 2.5 * Math.sin(t / 380), 3.2);
    const peak3 = 0.55 * bump(i, 18 + Math.cos(t / 460) * 2, 3.2);
    const shape = peak1 + peak2 + peak3;
    const flutter = 0.7 + 0.3 * Math.sin(t / 75 + i * 1.5);
    const cadence = 0.85 + 0.15 * Math.sin(t / 180);
    return Math.max(0, Math.min(1, level * shape * flutter * cadence));
  });
}

/** Everything on screen at time `t` (milliseconds into the demo). */
export function stateAt(t: number): DemoState {
  const time = Math.max(0, Math.min(DEMO_DURATION_MS, t));
  const s = initial(time);
  let n = 1;
  const nextId = (): number => n++;
  for (const b of BEATS) if (b.at <= time) b.apply(s, nextId);
  s.level = s.listening ? voiceLevel(time) : 0;
  return s;
}

/** Where each step begins, for the progress chips and "jump to step". */
export const STEP_STARTS: Record<DemoStep, number> = {
  speak: 0,
  check: 4_300,
  confirm: 10_000,
  saved: 12_900,
  alert: 15_200,
  handled: 18_000,
};
