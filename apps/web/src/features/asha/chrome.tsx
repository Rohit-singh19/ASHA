import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { IconName } from '@asha/design-tokens';
import { Dots, haptic } from '../../components/ui/controls';
import { Icon } from '../../components/ui/Icon';
import { AudioBars } from '../../components/ui/AudioBars';
import { t } from '../../i18n';
import type { SyncStatus } from '../../offline/sync';

/**
 * The frame pieces of the ASHA app, shaped like the chat apps she already uses: a tab bar with a
 * microphone in the middle, a message box with one round button, speech bubbles, a quiet
 * wave while she talks. Few things on screen, each one obvious.
 */

export type MicState = 'idle' | 'listening' | 'thinking' | 'speaking';

const CATEGORY_ICON: Record<string, IconName> = {
  pregnant: 'pregnant-woman',
  newborn: 'baby',
  child: 'child',
};
export const categoryIcon = (c: string): IconName => CATEGORY_ICON[c] ?? 'users';

export function Avatar({ category, size = 48 }: { category?: string | null; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size }}>
      <Icon
        name={category ? categoryIcon(category) : 'question-mark'}
        size={Math.round(size * 0.55)}
      />
    </span>
  );
}

/** The big round mic used where there is no tab bar (first launch, emergency). */
export function MicButton({
  lang,
  state,
  onTap,
}: {
  lang: string;
  state: MicState;
  onTap: () => void;
}) {
  const label = {
    idle: t(lang, 'mic_idle'),
    listening: t(lang, 'mic_listening'),
    thinking: t(lang, 'mic_thinking'),
    speaking: t(lang, 'mic_speaking'),
  }[state];
  return (
    <div className={`mic-solo is-${state}`}>
      <button
        type="button"
        className="mic-btn"
        onClick={() => {
          haptic(18);
          onTap();
        }}
        aria-pressed={state === 'listening'}
        aria-label={label}
      >
        <Icon name={state === 'speaking' ? 'speaker' : 'microphone'} size={44} />
      </button>
      <span className="mic-solo-label">{label}</span>
    </div>
  );
}

export type TabId = 'home' | 'list' | 'money' | 'settings';

type TabKey = 'tab_home' | 'tab_list' | 'tab_money' | 'tab_settings';

/** Four places and, in the middle, a raised microphone that is always one thumb away. */
export function TabBar({
  lang,
  active,
  onTab,
  onMic,
  badge,
}: {
  lang: string;
  active: TabId;
  onTab: (id: TabId) => void;
  onMic: () => void;
  badge?: number | undefined;
}) {
  const tab = (id: TabId, icon: IconName, key: TabKey) => (
    <button
      type="button"
      className={`tab${active === id ? ' is-active' : ''}`}
      aria-current={active === id ? 'page' : undefined}
      onClick={() => {
        haptic();
        onTab(id);
      }}
    >
      <span className="tab-icon">
        <Icon name={icon} size={26} />
        {id === 'list' && badge ? <b className="tab-badge">{badge}</b> : null}
      </span>
      <span className="tab-label">{t(lang, key)}</span>
    </button>
  );
  return (
    <nav className="tabbar" aria-label={t(lang, 'app_name')}>
      {tab('home', 'home', 'tab_home')}
      {tab('list', 'list', 'tab_list')}
      <span className="tab-mic">
        <button
          type="button"
          className="mic-fab"
          onClick={() => {
            haptic(18);
            onMic();
          }}
          aria-label={t(lang, 'mic_idle')}
        >
          <Icon name="microphone" size={34} />
        </button>
        <span className="tab-label">{t(lang, 'mic_idle')}</span>
      </span>
      {tab('money', 'rupee-coin', 'tab_money')}
      {tab('settings', 'settings', 'tab_settings')}
    </nav>
  );
}

/**
 * What she sees while she talks: a soft wave that moves with her voice, one clear sentence,
 * and one button to finish. In a chat it replaces the message box; elsewhere it is a sheet.
 */
export function ListeningPanel({
  lang,
  state,
  getBands,
  onStop,
  inline,
}: {
  lang: string;
  state: 'listening' | 'thinking';
  /** Live frequency bands of the microphone (0..1 each), or null when there are none to show. */
  getBands: () => number[] | null;
  onStop: () => void;
  inline?: boolean;
}) {
  const listening = state === 'listening';
  return (
    <div className={`listening${inline ? ' inline' : ''}`} role="status" aria-live="polite">
      <div className="listening-wave">
        {listening ? <AudioBars getBands={getBands} /> : <Dots />}
      </div>
      <p className="listening-text">
        {listening ? t(lang, 'listening_hint') : t(lang, 'mic_thinking')}
      </p>
      {listening && (
        <button
          type="button"
          className="listening-stop"
          onClick={() => {
            haptic(18);
            onStop();
          }}
        >
          <Icon name="check" size={26} />
          <span>{t(lang, 'tap_when_done')}</span>
        </button>
      )}
    </div>
  );
}

/** The sync light in the header. Tapping it opens "what is waiting to be sent". */
export function SyncButton({
  lang,
  status,
  onClick,
}: {
  lang: string;
  status: SyncStatus;
  onClick: () => void;
}) {
  const count = status.pending + status.rejected;
  const tone = status.rejected > 0 ? 'bad' : status.pending > 0 ? 'wait' : 'ok';
  const icon: IconName = tone === 'bad' ? 'warning' : tone === 'wait' ? 'clock' : 'check';
  return (
    <button
      type="button"
      className={`sync-btn is-${tone}${status.state === 'syncing' ? ' is-syncing' : ''}`}
      onClick={() => {
        haptic();
        onClick();
      }}
      aria-label={`${t(lang, 'outbox_title')}${count ? ` ${count}` : ''}`}
    >
      <Icon name={status.state === 'syncing' ? 'sync' : icon} size={20} />
      {count > 0 && <b>{count}</b>}
    </button>
  );
}

export interface ChatMessage {
  id: number;
  from: 'bot' | 'me';
  text: string;
}

/** The conversation so far: her words on the right, the assistant's on the left. */
export function ChatThread({ messages, speaking }: { messages: ChatMessage[]; speaking: boolean }) {
  const threadRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (threadRef.current) {
      // Container-only scroll: prevents window/document jumping to top when scrolled down
      threadRef.current.scrollTo({
        top: threadRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [messages.length]);
  const lastBot = [...messages].reverse().find((m) => m.from === 'bot')?.id;
  return (
    <div ref={threadRef} className="thread" role="log" aria-live="polite">
      {messages.map((m) => (
        <div
          key={m.id}
          className={`msg ${m.from}${m.id === lastBot && speaking ? ' is-speaking' : ''}`}
        >
          {m.text}
        </div>
      ))}
    </div>
  );
}

/** One line from the assistant, for screens that are not a chat. */
export function Bubble({ lines, speaking }: { lines: string[]; speaking: boolean }) {
  if (lines.length === 0) return null;
  return (
    <div
      key={lines.join('|')}
      className={`say${speaking ? ' is-speaking' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className="say-icon">
        <Icon name="speaker" size={22} />
      </span>
      <div>
        {lines.map((l, i) => (
          <p key={i}>{l}</p>
        ))}
      </div>
    </div>
  );
}

/**
 * The message box at the bottom of a chat. It works the way the apps she knows do: with
 * nothing typed the round button is a microphone; as soon as she types it becomes "send".
 */
export function Composer({
  lang,
  onSend,
  onMic,
  hint,
}: {
  lang: string;
  onSend: (text: string) => void;
  onMic: () => void;
  hint?: string | null;
}) {
  const [text, setText] = useState('');
  const typed = text.trim().length > 0;
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!typed) {
      haptic(18);
      onMic();
      return;
    }
    haptic();
    onSend(text.trim());
    setText('');
  };
  return (
    <form className="composer" onSubmit={submit}>
      {hint && <p className="notice">{hint}</p>}
      <div className="composer-row">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={t(lang, 'type_here')}
          placeholder={t(lang, 'type_here')}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button
          type="submit"
          className={`composer-btn${typed ? ' is-send' : ''}`}
          aria-label={typed ? t(lang, 'yes') : t(lang, 'mic_idle')}
        >
          <Icon name={typed ? 'send' : 'microphone'} size={28} />
        </button>
      </div>
    </form>
  );
}
