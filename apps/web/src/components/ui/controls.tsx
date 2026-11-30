import { useEffect } from 'react';
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react';
import type { IconName, SemanticColour } from '@asha/design-tokens';
import { Icon } from './Icon';

/** A tiny buzz on tap, where the phone has a motor: confirms the press without sound. */
export function haptic(ms = 12): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* no vibration motor */
  }
}

interface BigButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  label: string;
  tone?: SemanticColour;
  /** Smaller, for secondary actions (still at least 64 px tall). */
  compact?: boolean;
  children?: ReactNode;
}

/**
 * The only way to put a button on an ASHA screen. At least 64 px tall, an icon AND a label
 * (never text alone), colour with one meaning everywhere: red = danger, green = done/safe,
 * amber = pending, blue = the app's own action (spec 4.2). Press feedback: shrink + buzz.
 */
export function BigButton({
  icon,
  label,
  tone = 'neutral',
  compact,
  className,
  children,
  onClick,
  ...rest
}: BigButtonProps) {
  return (
    <button
      type="button"
      className={`big tone-${tone}${compact ? ' compact' : ''}${className ? ` ${className}` : ''}`}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        haptic();
        onClick?.(e);
      }}
      {...rest}
    >
      <Icon name={icon} size={compact ? 28 : 36} />
      <span className="big-label">{label}</span>
      {children}
    </button>
  );
}

/** Anchor styled like a BigButton, for `tel:` links: the phone's dialler opens on tap. */
export function BigLink({
  icon,
  label,
  tone = 'neutral',
  href,
}: {
  icon: IconName;
  label: string;
  tone?: SemanticColour;
  href: string;
}) {
  return (
    <a className={`big tone-${tone}`} href={href} onClick={() => haptic(20)}>
      <Icon name={icon} size={36} />
      <span className="big-label">{label}</span>
    </a>
  );
}

/** A state shown with an icon, a colour and words: never colour alone. */
export function Badge({
  tone,
  icon,
  children,
}: {
  tone: SemanticColour;
  icon: IconName;
  children: ReactNode;
}) {
  const soft = {
    success: 'soft-success',
    pending: 'soft-pending',
    danger: 'soft-danger',
    info: 'soft-brand',
    neutral: 'soft-brand',
  }[tone];
  return (
    <span className={`badge ${soft}`}>
      <Icon name={icon} size={18} />
      {children}
    </span>
  );
}

/** A big square picture tile: the home screen's three choices. Pictogram first, word second. */
export function Tile({
  icon,
  label,
  sub,
  badge,
  tone = 'info',
  onClick,
}: {
  icon: IconName;
  label: string;
  sub?: string;
  badge?: ReactNode;
  tone?: SemanticColour;
  onClick: () => void;
}) {
  const tint = {
    info: 'var(--brand-soft)',
    success: 'var(--success-soft)',
    pending: 'var(--pending-soft)',
    danger: 'var(--danger-soft)',
    neutral: 'var(--paper)',
  }[tone];
  const ink = {
    info: 'var(--brand)',
    success: 'var(--success-bg)',
    pending: '#8a5a00',
    danger: 'var(--danger-bg)',
    neutral: 'var(--ink)',
  }[tone];
  return (
    <button
      type="button"
      className="tile"
      onClick={() => {
        haptic();
        onClick();
      }}
    >
      <span className="tile-icon" style={{ background: tint, color: ink }}>
        <Icon name={icon} size={32} />
      </span>
      <span>{label}</span>
      {sub && <span className="tile-sub">{sub}</span>}
      {badge !== undefined && badge !== null && (
        <span className="tile-badge" style={{ background: tint, color: ink }}>
          {badge}
        </span>
      )}
    </button>
  );
}

/** An on/off control with a label, an icon AND the word "हाँ/नहीं": state never rests on colour. */
export function Switch({
  icon,
  label,
  checked,
  onChange,
  onLabel,
  offLabel,
}: {
  icon: IconName;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  onLabel: string;
  offLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="switch"
      onClick={() => {
        haptic();
        onChange(!checked);
      }}
    >
      <Icon name={icon} size={30} />
      <span>{label}</span>
      <span className="state">{checked ? onLabel : offLabel}</span>
      <span className="track" aria-hidden="true">
        <span className="thumb" />
      </span>
    </button>
  );
}

/** A circular progress ring with a number in it (today's visits, for example). */
export function Ring({
  value,
  max,
  label,
  tone = 'var(--success-bg)',
}: {
  value: number;
  max: number;
  label: string;
  tone?: string;
}) {
  const r = 32;
  const c = 2 * Math.PI * r;
  const frac = max <= 0 ? 0 : Math.min(1, value / max);
  return (
    <div className="ring" role="img" aria-label={`${value} / ${max} ${label}`}>
      <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
        <circle cx="38" cy="38" r={r} fill="none" stroke="var(--line)" strokeWidth="8" />
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: 'stroke-dashoffset 600ms var(--ease)' }}
        />
      </svg>
      <div className="ring-label">
        {value}/{max}
        <small>{label}</small>
      </div>
    </div>
  );
}

export function Dots() {
  return (
    <span className="dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** A bottom sheet: closes on scrim tap or Escape. Focus moves in, so screen readers follow. */
export function Sheet({
  title,
  onClose,
  children,
  closeLabel,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  closeLabel: string;
}) {
  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <section className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        <h2>{title}</h2>
        {children}
        <BigButton icon="close" label={closeLabel} compact onClick={onClose} />
      </section>
    </>
  );
}

export function Toast({ children }: { children: ReactNode }) {
  return (
    <div className="toast" role="status" aria-live="polite">
      {children}
    </div>
  );
}
