import type { ReactNode } from 'react';
import type { IconName } from '@asha/design-tokens';

/**
 * One pictogram per concept (spec 4.2): every action has an icon, so nothing depends on
 * reading. Plain strokes on a 24 px grid, drawn to stay legible small and in bright sun.
 */
const PATHS: Record<IconName, ReactNode> = {
  'pregnant-woman': (
    <>
      <circle cx="10" cy="4.5" r="2.2" />
      <path d="M10 8c-2.2 0-3.4 1.8-3.4 4 0 1.6.8 2.7 1.8 3.4V21h3.2v-5.6c2-.4 3.6-2.2 3.6-4.6 0-1.8-.9-3.2-2.4-3.2" />
      <path d="M13.6 11.5a3 3 0 1 1 0 .1" />
    </>
  ),
  baby: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="9" cy="11" r=".9" fill="currentColor" stroke="none" />
      <circle cx="15" cy="11" r=".9" fill="currentColor" stroke="none" />
      <path d="M9 15c1.8 1.6 4.2 1.6 6 0M12 4c-.2-1.6 1-2.4 2.2-2" />
    </>
  ),
  child: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="9.5" cy="11" r=".9" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="11" r=".9" fill="currentColor" stroke="none" />
      <path d="M9.5 14c1.3 1.2 3.7 1.2 5 0M12 4.5c-.3-1.8 1.5-2.2 2-1" />
    </>
  ),
  'clipboard-pulse': (
    <>
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M8 14h2l1.5-3 2.5 6 1.5-3H16" />
    </>
  ),
  stethoscope: (
    <>
      <path d="M4.5 3v5a4.5 4.5 0 0 0 9 0V3M9 12.5V17a3 3 0 0 0 6 0v-2.5" />
      <circle cx="4.5" cy="3" r="1" fill="currentColor" stroke="none" />
      <circle cx="13.5" cy="3" r="1" fill="currentColor" stroke="none" />
      <circle cx="18" cy="14.5" r="3" />
    </>
  ),
  syringe: (
    <>
      <path d="M15 4l5 5M17.5 6.5L9 15l-4 1 1-4 8.5-8.5M10.5 10.5l2 2M7 17l-3.5 3.5" />
    </>
  ),
  'rupee-coin': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 8h7M8.5 11h7M8.5 8c3.6 0 3.6 6 0 6l4.5 3.5" />
    </>
  ),
  'red-cross': <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" fill="currentColor" stroke="none" />,
  'question-mark': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.1 1-1.1 1.8" />
      <circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  microphone: (
    <>
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
    </>
  ),
  home: <path d="M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5M10 20v-6h4v6" />,
  back: <path d="M14 5l-7 7 7 7M7 12h13" />,
  send: <path d="M4 12L20 4l-6 16-3-7-7-1zM11 13l9-9" />,
  check: <path d="M4.5 12.5l5 5 10-11" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  phone: (
    <path d="M6.5 3.5l3 .5 1 4-2 1.5a11 11 0 0 0 5 5l1.5-2 4 1 .5 3a2.5 2.5 0 0 1-2.5 2.5A15.5 15.5 0 0 1 4 6a2.5 2.5 0 0 1 2.5-2.5z" />
  ),
  list: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  speaker: (
    <>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  sync: (
    <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5" />
  ),
  heart: (
    <path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10C19.5 15.4 12 20 12 20z" />
  ),
  scale: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M8 10a4 4 0 0 1 8 0M12 10l2-2" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  undo: <path d="M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -4)" />,
  chevron: <path d="M9 5l7 7-7 7" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5M16 6a3 3 0 0 1 0 5.5M17.5 14c2 .6 3 2.3 3 5" />
    </>
  ),
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />,
  chart: <path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6" />,
  key: (
    <>
      <circle cx="8" cy="12" r="4" />
      <path d="M12 12h9M18 12v3M21 12v2" />
    </>
  ),
  shield: <path d="M12 3l8 3v6c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V6zM9 12l2 2 4-4" />,
  log: <path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7" />,
  route: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M8.5 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.5" />
    </>
  ),
  sliders: <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6" />,
  warning: (
    <>
      <path d="M12 3.5l9.5 16.5h-19z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17.2" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
};

export function Icon({ name, size = 28 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
