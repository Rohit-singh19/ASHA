/**
 * Shared design tokens for web and (later) React Native.
 *
 * Why: colour carries ONE meaning everywhere (red = danger, green = done,
 * amber = pending) and is always paired with an icon, because many users read
 * little or not at all and colour alone fails for colour-blind users.
 */

export type SemanticColour = 'danger' | 'success' | 'pending' | 'info' | 'neutral';

export interface ColourPair {
  /** Background colour of the button/card. */
  bg: string;
  /** Text/icon colour placed on `bg`. Must reach WCAG AA contrast (checked in tests). */
  fg: string;
}

export const colours: Record<SemanticColour, ColourPair> = {
  danger: { bg: '#B3261E', fg: '#FFFFFF' },
  success: { bg: '#0F7A55', fg: '#FFFFFF' },
  // White on amber fails contrast, so amber uses near-black text.
  pending: { bg: '#F2A900', fg: '#1A1A1A' },
  info: { bg: '#1F4FD8', fg: '#FFFFFF' },
  neutral: { bg: '#EEF2FA', fg: '#101828' },
};

export const surface = { page: '#FFFFFF', ink: '#101828', muted: '#475467' } as const;

/** Icon names map to pictograms, one per concept (spec 4.2). Never text alone. */
export const iconNames = [
  'pregnant-woman',
  'baby',
  'child',
  'syringe',
  'rupee-coin',
  'red-cross',
  'question-mark',
  'microphone',
  'home',
  'back',
  'check',
  'clock',
  'phone',
  'list',
  'speaker',
  'sync',
  'warning',
  'heart',
  'scale',
  'close',
  'undo',
  'chevron',
  'settings',
  'users',
  'bell',
  'chart',
  'key',
  'shield',
  'log',
  'route',
  'sliders',
  'send',
  'clipboard-pulse',
  'stethoscope',
] as const;
export type IconName = (typeof iconNames)[number];

/** 4px base grid. */
export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const touch = {
  /** Minimum height for any tappable control (spec 4.2). */
  minTargetPx: 64,
  /** Side gutter on phones. */
  gutterPx: 16,
} as const;

export const typography = {
  /** Body text never below 18px: older eyes, bright sun, small cheap screens. */
  bodyPx: 18,
  labelPx: 20,
  /** Numbers (BP, weight, money) are shown very large and spoken aloud. */
  numberPx: 48,
  emergencyPx: 36,
} as const;

/** WCAG relative luminance contrast ratio between two #RRGGBB colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}
