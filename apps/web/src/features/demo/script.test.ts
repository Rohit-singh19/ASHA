import { describe, expect, it } from 'vitest';
import { evaluateDanger } from '@asha/domain';
import {
  DEMO_DURATION_MS,
  DEMO_STEPS,
  STEP_STARTS,
  demoBands,
  stateAt,
  voiceLevel,
} from './script';

describe('guided demo script', () => {
  it('starts with the assistant asking who is being visited, and nothing filled in', () => {
    const s = stateAt(0);
    expect(s.step).toBe('speak');
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0]).toMatchObject({ from: 'bot' });
    expect(s.name).toBeNull();
    expect(s.fields).toEqual({});
    expect(s.alert).toBe('none');
  });

  it('shows the wave only while she is speaking, with a moving level', () => {
    expect(stateAt(1_000).listening).toBe(false);
    const talking = stateAt(2_500);
    expect(talking.listening).toBe(true);
    expect(talking.level).toBeGreaterThan(0);
    expect(stateAt(5_000).listening).toBe(false);
    expect(stateAt(5_000).level).toBe(0);
    expect(
      new Set([2_500, 2_700, 3_100, 3_700].map((t) => stateAt(t).level.toFixed(2))).size,
    ).toBeGreaterThan(1);
  });

  it('fills the card as she speaks, and the readings really are a danger sign', () => {
    const s = stateAt(9_000);
    expect(s.fields).toEqual({
      pregnancyMonths: 7,
      bpSystolic: 150,
      bpDiastolic: 100,
      weightKg: 60,
    });
    expect(s.name).toBe('गीता कुमारी');
    // The demo does not fake the warning: the same rules the real app uses flag these readings.
    expect(evaluateDanger(s.fields).map((d) => d.code)).toContain('high_bp');
  });

  it('asks for confirmation, then saves, then syncs, then alerts the ANM, then the ANM handles it', () => {
    expect(stateAt(11_000).phase).toBe('confirming');
    expect(stateAt(12_500).tapYes).toBe(true);
    const saved = stateAt(13_500);
    expect([saved.phase, saved.synced, saved.alert]).toEqual(['saved', false, 'none']);
    expect(stateAt(14_800).synced).toBe(true);
    expect(stateAt(16_000).alert).toBe('open');
    expect(stateAt(19_000).alert).toBe('handled');
    expect(stateAt(DEMO_DURATION_MS).done).toBe(true);
  });

  it('is a pure function of time: the same moment always looks the same, in any order', () => {
    const a = stateAt(8_000);
    stateAt(20_000);
    expect(stateAt(8_000)).toEqual(a);
    expect(stateAt(-500)).toEqual(stateAt(0));
    expect(stateAt(10 ** 9).t).toBe(DEMO_DURATION_MS);
  });

  it('never repeats a message id, so the chat does not re-animate old bubbles', () => {
    const ids = stateAt(DEMO_DURATION_MS).messages.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(stateAt(8_000).messages.map((m) => m.id)).toEqual(
      ids.slice(0, stateAt(8_000).messages.length),
    );
  });

  it('every step has a start time that lands on that step, in order', () => {
    let last = -1;
    for (const { id } of DEMO_STEPS) {
      expect(STEP_STARTS[id]).toBeGreaterThan(last);
      last = STEP_STARTS[id];
      expect(stateAt(STEP_STARTS[id] + 1).step).toBe(id);
    }
  });

  it('keeps the voice level inside 0..1', () => {
    for (let t = 0; t < 10_000; t += 37) {
      const v = voiceLevel(t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe('demo spectrum', () => {
  it('has one band per bar, inside 0..1, and is silent when nobody is speaking', () => {
    const talking = demoBands(3_000, 0.8);
    expect(talking).toHaveLength(24);
    expect(Math.min(...talking)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...talking)).toBeLessThanOrEqual(1);
    expect(demoBands(3_000, 0).every((v) => v === 0)).toBe(true);
  });

  it('looks like a voice, not a flat block: some bands high, some low, and it moves', () => {
    const a = demoBands(3_000, 0.9);
    expect(Math.max(...a) - Math.min(...a)).toBeGreaterThan(0.3);
    expect(demoBands(3_200, 0.9)).not.toEqual(a);
  });
});
