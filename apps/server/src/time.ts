const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** India has one time zone (UTC+5:30, no daylight saving), so "today" is fixed to it. */
const IST_OFFSET = 330 * MINUTE;

export function istDayStart(now: Date): Date {
  const local = now.getTime() + IST_OFFSET;
  return new Date(Math.floor(local / DAY) * DAY - IST_OFFSET);
}

export function istDayEnd(now: Date): Date {
  return new Date(istDayStart(now).getTime() + DAY);
}

/** "2026-11" for the month containing `now` in India. */
export function istMonth(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET).toISOString().slice(0, 7);
}

export const daysBetween = (a: Date, b: Date): number =>
  Math.floor((b.getTime() - a.getTime()) / DAY);
