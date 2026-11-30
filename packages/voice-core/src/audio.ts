/**
 * Audio helpers shared by device and server. All speech engines we target take 16 kHz
 * mono; Wispr takes 16-bit PCM WAV. Pure functions, no browser or Node APIs.
 */

export const SAMPLE_RATE = 16_000;
const HEADER = 44;

/** Wrap 16 kHz mono float samples (-1..1) in a 16-bit PCM WAV container. */
export function floatToWav(samples: Float32Array): Uint8Array {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(HEADER + dataBytes);
  const v = new DataView(out.buffer);
  const ascii = (offset: number, s: string): void => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, SAMPLE_RATE, true);
  v.setUint32(28, SAMPLE_RATE * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  v.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(HEADER + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return out;
}

export interface WavInfo {
  seconds: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}

export type WavCheck = { ok: true; info: WavInfo } | { ok: false; reason: string };

/**
 * Check that bytes are a 16 kHz mono 16-bit PCM WAV of sensible length. The server
 * calls this before sending audio anywhere, so a bad upload fails fast and cheaply.
 */
export function inspectWav(bytes: Uint8Array, maxSeconds = 60): WavCheck {
  if (bytes.length < HEADER)
    return { ok: false, reason: 'The audio is too short to be a WAV file.' };
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number): string =>
    String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE')
    return { ok: false, reason: 'The audio is not a WAV file.' };
  if (tag(12) !== 'fmt ') return { ok: false, reason: 'The WAV file has an unexpected layout.' };
  const format = v.getUint16(20, true);
  const channels = v.getUint16(22, true);
  const sampleRate = v.getUint32(24, true);
  const bitsPerSample = v.getUint16(34, true);
  if (format !== 1 || bitsPerSample !== 16)
    return { ok: false, reason: 'The audio must be 16-bit PCM.' };
  if (sampleRate !== SAMPLE_RATE) return { ok: false, reason: 'The audio must be 16 kHz.' };
  if (channels !== 1) return { ok: false, reason: 'The audio must be mono.' };
  const seconds = (bytes.length - HEADER) / (SAMPLE_RATE * 2);
  if (seconds <= 0) return { ok: false, reason: 'The audio is empty.' };
  if (seconds > maxSeconds)
    return { ok: false, reason: `The audio is longer than ${maxSeconds} seconds.` };
  return { ok: true, info: { seconds, sampleRate, channels, bitsPerSample } };
}
