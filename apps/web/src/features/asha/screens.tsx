import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { DueItem, IncentiveSummary } from '@asha/api-client';
import type { IconName } from '@asha/design-tokens';
import type { DangerCode } from '@asha/domain';
import { BigButton, BigLink, Badge, Sheet, Switch, haptic } from '../../components/ui/controls';
import { Icon } from '../../components/ui/Icon';
import { LANGUAGE_CHOICES, t } from '../../i18n';
import type { OutboxItem } from '../../offline/store';
import type { SyncStatus } from '../../offline/sync';
import type { AshaRuntime } from './boot';
import {
  Avatar,
  Bubble,
  ChatThread,
  Composer,
  ListeningPanel,
  MicButton,
  SyncButton,
  TabBar,
  categoryIcon,
} from './chrome';
import type { ChatMessage, MicState, TabId } from './chrome';
import type { UiState } from './controller';
import type { useMic } from './mic';
import {
  DangerBanner,
  Progress,
  SlotGrid,
  SuccessMark,
  SymptomChips,
  micMessage,
  slotsFor,
} from './parts';

export interface Ctx {
  rt: AshaRuntime;
  ui: UiState;
  sync: SyncStatus;
  mic: ReturnType<typeof useMic>;
  /** Text input fallback: same path as speech, so the flow is identical. */
  say: (text: string) => void;
  openSync: () => void;
  /** Visits finished today on this phone, and how many are still due. */
  today: { done: number; due: number; visited: ReadonlySet<string> };
}
export const AshaCtx = createContext<Ctx | null>(null);
export function useAsha(): Ctx {
  const c = useContext(AshaCtx);
  if (!c) throw new Error('outside AshaCtx');
  return c;
}

const go = (path: string): void => {
  window.dispatchEvent(new CustomEvent('asha:navigate', { detail: path }));
};

function micState(mic: Ctx['mic'], speaking: boolean): MicState {
  return mic.listening ? 'listening' : mic.thinking ? 'thinking' : speaking ? 'speaking' : 'idle';
}

/** Red, always in the same corner, always with a word: the one thing that must never be hunted for. */
function Sos() {
  const { rt, ui } = useAsha();
  return (
    <button
      type="button"
      className="sos"
      onClick={() => {
        haptic(30);
        void rt.ctl.intent('emergency');
      }}
    >
      <Icon name="red-cross" size={22} />
      {t(ui.language, 'emergency')}
    </button>
  );
}

function HelpButton() {
  const { rt, ui } = useAsha();
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={t(ui.language, 'help')}
      onClick={() => void rt.ctl.intent('help')}
    >
      <Icon name="question-mark" size={24} />
    </button>
  );
}

/** Whoever is being visited, shown in the header like a chat contact. */
interface Person {
  name: string | null;
  category?: string | null;
  village?: string | null;
}

/**
 * The frame around every ASHA screen: a header (title or person, sync light, emergency), the
 * page, and at the bottom either the tab bar or whatever the screen needs to act with.
 */
export function Shell({
  children,
  title,
  tab,
  person,
  back,
  help,
  footer,
}: {
  children: ReactNode;
  title?: string;
  tab?: TabId;
  person?: Person;
  back?: boolean;
  help?: boolean;
  footer?: ReactNode;
}) {
  const { rt, ui, sync, openSync, mic, today } = useAsha();
  const onTab = (id: TabId): void => {
    if (id === tab) return;
    if (id === 'home') void rt.ctl.intent('home');
    else if (id === 'list') void rt.ctl.intent('due_list');
    else if (id === 'money') void rt.ctl.intent('incentives');
    else go('/asha/settings');
  };
  return (
    <div className={`app${person ? ' chat' : ''}`}>
      <header className="topbar">
        {back && (
          <button
            type="button"
            className="icon-btn"
            aria-label={t(ui.language, 'back')}
            onClick={() => void rt.ctl.intent('back')}
          >
            <Icon name="back" size={26} />
          </button>
        )}
        {person ? (
          <div className="topbar-who">
            {person.name && <Avatar category={person.category ?? ''} size={40} />}
            <div>
              <strong>{person.name ?? t(ui.language, 'who_visit')}</strong>
              {person.village && <small>{person.village}</small>}
            </div>
          </div>
        ) : (
          <h1 className="topbar-title">{title}</h1>
        )}
        {!person && <SyncButton lang={ui.language} status={sync} onClick={openSync} />}
        {help && <HelpButton />}
        <Sos />
      </header>
      {children}
      {tab ? (
        <TabBar
          lang={ui.language}
          active={tab}
          onTab={onTab}
          onMic={mic.toggle}
          badge={today.due || undefined}
        />
      ) : (
        footer
      )}
    </div>
  );
}

/** Today's list from this phone, minus anyone already visited today. */
function useDue(): DueItem[] | null {
  const { rt, ui, today } = useAsha();
  const [items, setItems] = useState<DueItem[] | null>(null);
  useEffect(() => {
    void rt.store
      .getKv<DueItem[]>('dueList')
      .then((l) => setItems((l ?? []).filter((d) => !today.visited.has(d.beneficiaryId))));
  }, [rt, ui.dueCount, today.visited]);
  return items;
}

function DayBadge({ item, lang }: { item: DueItem; lang: string }) {
  return item.overdue ? (
    <Badge tone="pending" icon="clock">
      {item.daysSinceLastVisit !== null
        ? `${item.daysSinceLastVisit} ${lang === 'en' ? 'days' : 'दिन'}`
        : t(lang, 'pending_label')}
    </Badge>
  ) : (
    <Badge tone="info" icon="home">
      {t(lang, 'today_label')}
    </Badge>
  );
}

function PersonRow({ item, lang, onTap }: { item: DueItem; lang: string; onTap: () => void }) {
  return (
    <li>
      <button
        type="button"
        className="chat-row"
        onClick={() => {
          haptic();
          onTap();
        }}
      >
        <Avatar category={item.category} size={52} />
        <span className="chat-row-main">
          <strong>{item.name}</strong>
          <small>{item.village}</small>
        </span>
        <DayBadge item={item} lang={lang} />
      </button>
    </li>
  );
}

// ---- Home ------------------------------------------------------------------------------------

export function Home() {
  const { rt, ui, today, say } = useAsha();
  const due = useDue();
  const name = rt.ctl.getUserName();
  const total = today.done + today.due;
  const pct = total === 0 ? 0 : Math.round((today.done / total) * 100);
  return (
    <Shell title={t(ui.language, 'app_name')} tab="home" help>
      <main className="screen enter">
        <section className="hero-card">
          <p className="hero-hello">
            {t(ui.language, 'greeting')}, {name}
          </p>
          {rt.village && <p className="hero-sub">{rt.village}</p>}
          {total > 0 && (
            <>
              <div className="hero-stats">
                <div>
                  <b>{today.done}</b>
                  <span>{t(ui.language, 'visits_done')}</span>
                </div>
                <div>
                  <b>{today.due}</b>
                  <span>{t(ui.language, 'visits_left')}</span>
                </div>
              </div>
              <div
                className="hero-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={today.done}
                aria-label={t(ui.language, 'today_label')}
              >
                <i style={{ width: `${pct}%` }} />
              </div>
            </>
          )}
          <button
            type="button"
            className="hero-cta"
            onClick={() => {
              haptic();
              void rt.ctl.intent('record_visit');
            }}
          >
            <Icon name="clipboard-pulse" size={28} />
            {t(ui.language, 'home_record_visit')}
          </button>
        </section>

        <Bubble lines={ui.caption} speaking={ui.speaking} />

        {due && due.length > 0 ? (
          <section className="block">
            <div className="block-head">
              <h2>{t(ui.language, 'next_up')}</h2>
              <button
                type="button"
                className="text-btn"
                onClick={() => void rt.ctl.intent('due_list')}
              >
                {t(ui.language, 'see_all')}
              </button>
            </div>
            <ul className="chat-list">
              {due.slice(0, 3).map((d) => (
                <PersonRow
                  key={d.beneficiaryId}
                  item={d}
                  lang={ui.language}
                  onTap={() => say(d.name)}
                />
              ))}
            </ul>
          </section>
        ) : (
          <div className="tip">
            <Icon name={today.done > 0 ? 'check' : 'microphone'} size={28} />
            <p>
              {today.done > 0
                ? t(ui.language, 'all_done_today')
                : t(ui.language, 'start_visit_hint')}
            </p>
          </div>
        )}

        <button
          type="button"
          className="money-card"
          onClick={() => void rt.ctl.intent('incentives')}
        >
          <span className="money-card-icon">
            <Icon name="rupee-coin" size={30} />
          </span>
          <span className="money-card-main">
            <small>
              {t(ui.language, 'earned_label')} · {t(ui.language, 'this_month')}
            </small>
            <strong>{ui.incentiveTotal !== null ? `₹${ui.incentiveTotal}` : '—'}</strong>
          </span>
          <Icon name="chevron" size={24} />
        </button>
      </main>
    </Shell>
  );
}

// ---- Onboarding --------------------------------------------------------------------------------

function LanguagePills() {
  const { rt, ui } = useAsha();
  return (
    <div className="pills">
      {LANGUAGE_CHOICES.map((l) => (
        <button
          key={l.code}
          type="button"
          className="pill"
          aria-pressed={ui.language === l.code}
          onClick={() => {
            haptic();
            void rt.ctl.setLanguage(l.code).then(() => rt.ctl.sample());
          }}
        >
          <Icon name="speaker" size={26} />
          {l.label}
        </button>
      ))}
    </div>
  );
}

/** Bottom area for screens with no tab bar: the same message box she sees in the chat. */
function TalkBar() {
  const { ui, mic, say } = useAsha();
  const hint = micMessage(ui.language, mic.problem);
  return (
    <div className="bottom-bar">
      {mic.listening || mic.thinking ? null : (
        <Composer lang={ui.language} onSend={say} onMic={mic.toggle} hint={hint} />
      )}
    </div>
  );
}

export function Onboarding() {
  const { ui, mic } = useAsha();
  return (
    <Shell title={t(ui.language, 'app_name')} footer={<TalkBar />}>
      <main className="screen enter center">
        <h2 className="lead">भाषा चुनिए · Choose your language</h2>
        <LanguagePills />
        <Bubble lines={ui.caption} speaking={ui.speaking} />
        <MicButton lang={ui.language} state={micState(mic, ui.speaking)} onTap={mic.toggle} />
        <p className="hint">{t(ui.language, 'tap_to_start')}</p>
      </main>
    </Shell>
  );
}

// ---- Visit: a chat with a card that fills in -----------------------------------------------------

const YES_NO_ASKS = new Set(['consent', 'feedingWell']);

export function Visit() {
  const { ui } = useAsha();
  return ui.saved ? <Saved /> : <Collecting />;
}

/**
 * Builds the conversation from what the assistant said and what she said, so the screen reads
 * like a chat she can scroll back through.
 */
function useThread(ui: UiState): ChatMessage[] {
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const nextId = useRef(1);
  // The caption on screen when the chat opens is usually the previous screen's line, not a reply.
  const lastCaption = useRef(Date.now() - ui.captionAt > 1500 ? ui.caption.join('|') : '');
  const lastHeard = useRef(0);
  const push = (from: ChatMessage['from'], text: string): void =>
    setMsgs((m) => [...m, { id: nextId.current++, from, text }]);

  // Her words first, then the reply: on a fresh screen the reply to what she just said is the caption.
  useEffect(() => {
    const h = ui.heard;
    if (!h || h.at === lastHeard.current) return;
    lastHeard.current = h.at;
    if (Date.now() - h.at < 5_000) push('me', h.text);
  }, [ui.heard]);
  useEffect(() => {
    const key = ui.caption.join('|');
    if (!key || key === lastCaption.current) return;
    lastCaption.current = key;
    for (const line of ui.caption) push('bot', line);
  }, [ui.caption]);
  return msgs;
}

interface GuideConfig {
  title: string;
  example: string;
  chips: string[];
}

function getGuide(askKey: string | null, visitType: string | null, lang: string): GuideConfig | null {
  const isHi = lang !== 'en';
  if (!askKey) return null;
  switch (askKey) {
    case 'who':
      return {
        title: isHi ? 'लाभार्थी का नाम बोलें' : 'Speak Beneficiary Name',
        example: isHi ? 'उदा. "गीता कुमारी" या "सुनीता देवी"' : 'e.g. "Geeta Kumari" or "Sunita Devi"',
        chips: isHi ? ['गीता कुमारी', 'सुनीता देवी', 'राधा देवी'] : ['Geeta Kumari', 'Sunita Devi', 'Radha Devi'],
      };
    case 'ageDays':
      return {
        title: isHi ? 'शिशु की उम्र (दिन या महीने)' : 'Infant Age (Days or Months)',
        example: isHi ? 'बोलिए: "15 दिन", "60 दिन", "120 दिन" या "4 महीने"' : 'Say: "15 days", "60 days", "120 days" or "4 months"',
        chips: isHi ? ['15 दिन', '30 दिन', '60 दिन', '120 दिन', '4 महीने'] : ['15 days', '30 days', '60 days', '120 days', '4 months'],
      };
    case 'ageMonths':
      return {
        title: isHi ? 'बच्चे की उम्र (महीने)' : 'Child Age (Months)',
        example: isHi ? 'बोलिए: "6 महीने", "12 महीने", "2 साल"' : 'Say: "6 months", "12 months", "2 years"',
        chips: isHi ? ['6 महीने', '9 महीने', '12 महीने', '18 महीने', '24 महीने'] : ['6 months', '9 months', '12 months', '18 months', '24 months'],
      };
    case 'bp':
      return {
        title: isHi ? 'रक्तचाप (बीपी) दर्ज करें' : 'Blood Pressure (BP)',
        example: isHi ? 'बोलिए: "120/80" या "130 बाय 85"' : 'Say: "120/80" or "130 by 85"',
        chips: isHi ? ['120/80', '110/70', '130/85', '140/90'] : ['120/80', '110/70', '130/85', '140/90'],
      };
    case 'weightKg':
      return {
        title: isHi ? 'वज़न (किलोग्राम)' : 'Weight in Kilograms',
        example: isHi ? 'बोलिए: "3.2 किलो" या "55 किलो"' : 'Say: "3.2 kg" or "55 kg"',
        chips: visitType === 'newborn'
          ? (isHi ? ['2.8 किलो', '3.2 किलो', '3.5 किलो', '4 किलो', '5.5 किलो'] : ['2.8 kg', '3.2 kg', '3.5 kg', '4 kg', '5.5 kg'])
          : (isHi ? ['50 किलो', '54 किलो', '58 किलो', '60 किलो'] : ['50 kg', '54 kg', '58 kg', '60 kg']),
      };
    case 'feedingWell':
      return {
        title: isHi ? 'स्तनपान की स्थिति' : 'Feeding Well Status',
        example: isHi ? 'बोलिए: "दूध पी रहा है" या "नहीं पी रहा"' : 'Say: "Feeding well" or "Not feeding"',
        chips: isHi ? ['दूध पी रहा है (हाँ)', 'दूध नहीं पी रहा (नहीं)'] : ['Feeding well (Yes)', 'Not feeding (No)'],
      };
    case 'pregnancyMonths':
      return {
        title: isHi ? 'गर्भावस्था का महीना' : 'Pregnancy Month',
        example: isHi ? 'बोलिए: "3 महीने", "7 महीने" या "8 महीने"' : 'Say: "3 months", "7 months" or "8 months"',
        chips: isHi ? ['3 महीने', '5 महीने', '7 महीने', '8 महीने', '9 महीने'] : ['3 months', '5 months', '7 months', '8 months', '9 months'],
      };
    default:
      return null;
  }
}

function ActiveQuestionGuide({
  askKey,
  visitType,
  lang,
  onSelect,
}: {
  askKey: string | null;
  visitType: string | null;
  lang: string;
  onSelect: (val: string) => void;
}) {
  const guide = getGuide(askKey, visitType, lang);
  if (!guide) return null;
  return (
    <div className="active-guide-banner enter">
      <div className="guide-header">
        <span className="guide-indicator-dot" />
        <span className="guide-title">{guide.title}</span>
        <span className="guide-example">{guide.example}</span>
      </div>
      <div className="guide-chips-row">
        {guide.chips.map((chip) => (
          <button
            key={chip}
            type="button"
            className="guide-chip-btn"
            onClick={() => {
              haptic();
              onSelect(chip);
            }}
          >
            {chip}
          </button>
        ))}
      </div>
    </div>
  );
}

function Collecting() {
  const { rt, ui, mic, say } = useAsha();
  const c = ui.collecting;
  const msgs = useThread(ui);
  const slots = slotsFor(
    ui.language,
    (c.visitType as Parameters<typeof slotsFor>[1]) ?? null,
    c.fields,
  );
  const filled = slots.filter((s) => s.value !== null).length;
  const yesNo = ui.phase === 'confirming' || (ui.asking !== null && YES_NO_ASKS.has(ui.asking));
  const busy = mic.listening || mic.thinking;
  return (
    <Shell
      back
      person={{ name: c.name, category: c.category, village: c.village }}
      footer={
        <div className="bottom-bar">
          {yesNo && !busy && (
            <div className="quick enter">
              <button
                type="button"
                className="quick-btn yes"
                onClick={() => {
                  haptic();
                  void rt.ctl.intent('confirm_yes');
                }}
              >
                <Icon name="check" size={28} />
                {t(ui.language, 'yes')}
              </button>
              <button
                type="button"
                className="quick-btn no"
                onClick={() => {
                  haptic();
                  void rt.ctl.intent('confirm_no');
                }}
              >
                <Icon name="close" size={28} />
                {t(ui.language, 'no')}
              </button>
            </div>
          )}
          {ui.phase === 'confirming' && !busy && (
            <button
              type="button"
              className="text-btn center-btn"
              onClick={() => void rt.ctl.intent('undo')}
            >
              <Icon name="undo" size={20} />
              {t(ui.language, 'undo')}
            </button>
          )}
          {busy ? (
            <ListeningPanel
              inline
              lang={ui.language}
              state={mic.listening ? 'listening' : 'thinking'}
              getBands={mic.bands}
              onStop={mic.toggle}
            />
          ) : (
            <Composer
              lang={ui.language}
              onSend={say}
              onMic={mic.toggle}
              hint={micMessage(ui.language, mic.problem)}
            />
          )}
        </div>
      }
    >
      <ActiveQuestionGuide
        askKey={ui.asking}
        visitType={c.visitType}
        lang={ui.language}
        onSelect={say}
      />
      {slots.length > 0 && (
        <section className="chat-card">
          <Progress done={filled} total={slots.length} label={t(ui.language, 'details')} />
          <SlotGrid slots={slots} asking={ui.asking} />
          <SymptomChips lang={ui.language} fields={c.fields} />
        </section>
      )}
      <ChatThread messages={msgs} speaking={ui.speaking} />
      {ui.noVoice && <p className="notice chat-notice">{t(ui.language, 'no_voice_hint')}</p>}
    </Shell>
  );
}

/** After "yes": a moment of success, the danger warning if any, a 10-second undo, and the next step. */
function Saved() {
  const { rt, ui, say } = useAsha();
  const s = ui.saved;
  const [next, setNext] = useState<DueItem | null>(null);
  useEffect(() => {
    void rt.store
      .getKv<DueItem[]>('dueList')
      .then((l) => setNext((l ?? []).find((d) => d.beneficiaryId !== s?.beneficiaryId) ?? null));
  }, [rt, s?.beneficiaryId]);
  if (!s) return null;
  const slots = slotsFor(ui.language, s.visitType as Parameters<typeof slotsFor>[1], s.fields);
  const undoable = ui.phase === 'undo_window';
  return (
    <Shell
      title={t(ui.language, 'saved_title')}
      footer={
        <div className="bottom-bar actions">
          {undoable && (
            <button type="button" className="undo-btn" onClick={() => void rt.ctl.intent('undo')}>
              <svg className="count-ring" viewBox="0 0 44 44" aria-hidden="true">
                <circle className="track" cx="22" cy="22" r="18" />
                <circle className="run" cx="22" cy="22" r="18" />
              </svg>
              <span>{t(ui.language, 'undo')}</span>
            </button>
          )}
          {next ? (
            <button type="button" className="primary-btn" onClick={() => say(next.name)}>
              <Icon name={categoryIcon(next.category)} size={28} />
              <span>
                {t(ui.language, 'next_visit')}: {next.name}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="primary-btn"
              onClick={() => void rt.ctl.intent('home')}
            >
              <Icon name="home" size={28} />
              <span>{t(ui.language, 'home')}</span>
            </button>
          )}
        </div>
      }
    >
      <main className="screen enter">
        <SuccessMark />
        <h2 className="saved-name">{s.beneficiaryName}</h2>
        <Badge tone={s.synced ? 'success' : 'pending'} icon={s.synced ? 'check' : 'clock'}>
          {s.synced ? t(ui.language, 'sent_label') : t(ui.language, 'sync_waiting')}
        </Badge>
        {ui.danger && (
          <DangerBanner
            lang={ui.language}
            codes={ui.danger.codes as DangerCode[]}
            urgent={ui.danger.urgent}
          />
        )}
        <SlotGrid slots={slots} asking={null} />
        <SymptomChips lang={ui.language} fields={s.fields} />
        <Bubble lines={ui.caption} speaking={ui.speaking} />
      </main>
    </Shell>
  );
}

// ---- Today's list -------------------------------------------------------------------------------

export function DueList() {
  const { ui, say, today } = useAsha();
  const items = useDue();
  return (
    <Shell title={t(ui.language, 'home_today_list')} tab="list">
      <main className="screen enter">
        {today.done + today.due > 0 && (
          <section className="chat-card">
            <Progress
              done={today.done}
              total={today.done + today.due}
              label={t(ui.language, 'today_label')}
            />
          </section>
        )}
        {items === null ? (
          <div className="skeleton" />
        ) : items.length === 0 ? (
          <div className="empty-state">
            <Icon name="check" size={52} />
            <p>{t(ui.language, 'all_done_today')}</p>
          </div>
        ) : (
          <ul className="chat-list">
            {items.map((d) => (
              <PersonRow
                key={d.beneficiaryId}
                item={d}
                lang={ui.language}
                onTap={() => say(d.name)}
              />
            ))}
          </ul>
        )}
      </main>
    </Shell>
  );
}

// ---- Money ------------------------------------------------------------------------------------

const TASK_NAMES: Record<string, { hi: string; en: string }> = {
  anc_visit: { hi: 'गर्भवती की जाँच', en: 'Pregnancy check-up' },
  hbnc_visit: { hi: 'नवजात की घर विज़िट', en: 'Newborn home visit' },
  immunisation_followup: { hi: 'बच्चे का टीका', en: 'Child vaccination' },
};
function taskName(type: string, lang: string): string {
  const n = TASK_NAMES[type];
  if (!n) return type.replaceAll('_', ' ');
  return lang === 'en' ? n.en : n.hi;
}

/** Counts up to the number, so a change in her earnings is noticed, not just shown. */
function useCountUp(target: number | null): number | null {
  const [v, setV] = useState<number | null>(target);
  useEffect(() => {
    if (target === null) {
      setV(null);
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setV(target);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number): void => {
      const p = Math.min(1, (now - t0) / 700);
      setV(Math.round(target * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

export function Money() {
  const { rt, ui } = useAsha();
  const [s, setS] = useState<IncentiveSummary | null>(null);
  useEffect(() => {
    void rt.store.getKv<IncentiveSummary>('incentives').then((v) => setS(v ?? null));
  }, [rt, ui.incentiveTotal]);
  const total = useCountUp(ui.incentiveTotal ?? s?.totalRupees ?? null);
  const sum = (s?.paidRupees ?? 0) + (s?.completeRupees ?? 0) + (s?.pendingRupees ?? 0);
  const part = (n: number): string => `${sum === 0 ? 0 : (n / sum) * 100}%`;
  return (
    <Shell title={t(ui.language, 'home_my_money')} tab="money">
      <main className="screen enter">
        <section className="hero-card money-hero">
          <p className="hero-sub">{t(ui.language, 'this_month')}</p>
          <p className="amount">{total === null ? '—' : `₹${total}`}</p>
          <p className="hero-sub small">नमूना दरें (डेमो) · mock rates</p>
          {s && sum > 0 && (
            <>
              <div
                className="segbar"
                role="img"
                aria-label={`${t(ui.language, 'done_label')} ₹${s.paidRupees + s.completeRupees}, ${t(ui.language, 'pending_label')} ₹${s.pendingRupees}`}
              >
                <i style={{ width: part(s.paidRupees), background: '#7fd6a0' }} />
                <i style={{ width: part(s.completeRupees), background: '#ffffff' }} />
                <i style={{ width: part(s.pendingRupees), background: 'var(--pending-bg)' }} />
              </div>
              <div className="legend">
                <span>
                  <i style={{ background: '#7fd6a0' }} />
                  मिल गया ₹{s.paidRupees}
                </span>
                <span>
                  <i style={{ background: '#ffffff' }} />
                  कमाया ₹{s.completeRupees}
                </span>
                <span>
                  <i style={{ background: 'var(--pending-bg)' }} />
                  {t(ui.language, 'pending_label')} ₹{s.pendingRupees}
                </span>
              </div>
            </>
          )}
        </section>
        <ul className="chat-list">
          {s?.tasks.map((x) => (
            <li key={x.id} className="chat-row static">
              <span className="avatar" style={{ width: 52, height: 52 }}>
                <Icon name={x.status === 'pending' ? 'clock' : 'check'} size={28} />
              </span>
              <span className="chat-row-main">
                <strong>₹{x.amountRupees}</strong>
                <small>{taskName(x.taskType, ui.language)}</small>
              </span>
              <Badge
                tone={x.status === 'pending' ? 'pending' : 'success'}
                icon={x.status === 'pending' ? 'clock' : 'check'}
              >
                {x.status === 'pending'
                  ? t(ui.language, 'pending_label')
                  : t(ui.language, 'done_label')}
              </Badge>
            </li>
          ))}
        </ul>
      </main>
    </Shell>
  );
}

// ---- Emergency --------------------------------------------------------------------------------

export function Emergency() {
  const { rt, ui } = useAsha();
  const e = ui.emergency;
  const details = e?.details.join(' · ') ?? '';
  const steps: { done: boolean; label: string; value: string; icon: IconName }[] = [
    { done: true, label: '108', value: ui.caption[0] ?? '108', icon: 'phone' },
    {
      done: ui.smsSimulated,
      label: 'एएनएम',
      value: ui.smsSimulated ? 'एएनएम को सूचना भेजी (डेमो)' : '…',
      icon: 'bell',
    },
    { done: !!e?.patient, label: 'मरीज़', value: e?.patient ?? 'नाम बोलिए', icon: 'users' },
    { done: details !== '', label: 'समस्या', value: details || 'बोलकर बताइए', icon: 'warning' },
  ];
  return (
    <div className="app emergency-screen">
      <main className="screen enter" style={{ paddingTop: 20 }}>
        <div className="alarm">
          <Icon name="red-cross" size={56} />
        </div>
        <h1 className="emergency-title">{t(ui.language, 'emergency')}</h1>
        <BigLink icon="phone" label="108" tone="neutral" href="tel:108" />
        {ui.offerCallAnm && <BigLink icon="phone" label="एएनएम" tone="info" href="tel:" />}
        <ul className="steps">
          {steps.map((s) => (
            <li key={s.label} className={s.done ? 'is-done' : ''}>
              <span className="step-icon">
                <Icon name={s.done ? 'check' : s.icon} size={24} />
              </span>
              <div>
                <small>
                  {s.label}
                  {e?.village && s.label === 'मरीज़' ? ` · ${e.village}` : ''}
                </small>
                <strong>{s.value}</strong>
              </div>
            </li>
          ))}
        </ul>
      </main>
      <div className="bottom-bar emergency-bar">
        <TalkBar />
        <button
          type="button"
          className="text-btn on-red"
          onClick={() => void rt.ctl.intent('home')}
        >
          <Icon name="home" size={20} />
          {t(ui.language, 'home')}
        </button>
      </div>
    </div>
  );
}

// ---- Settings ---------------------------------------------------------------------------------

export function Settings() {
  const { rt, ui } = useAsha();
  const steps = [0.6, 0.75, 0.9, 1];
  const level = Math.max(
    0,
    steps.findIndex((s) => ui.speechRate <= s + 0.001),
  );
  const setRate = (r: number): void => void rt.ctl.updatePrefs({ speechRate: r });
  const lang = ui.language;
  return (
    <Shell title={t(lang, 'settings')} tab="settings" help>
      <main className="screen enter">
        <section className="group">
          <h2>{t(lang, 'language_label')}</h2>
          <LanguagePills />
        </section>
        <section className="group">
          <h2>{t(lang, 'voice_label')}</h2>
          <div className="stepper">
            <button
              type="button"
              className="step-btn"
              onClick={() => {
                haptic();
                setRate(steps[Math.max(0, level - 1)] ?? 0.6);
              }}
            >
              <Icon name="back" size={24} />
              धीरे
            </button>
            <div className="level" aria-label={`${level + 1}/4`}>
              {steps.map((s, i) => (
                <i key={s} className={i <= level ? 'on' : ''} />
              ))}
            </div>
            <button
              type="button"
              className="step-btn"
              onClick={() => {
                haptic();
                setRate(steps[Math.min(3, level + 1)] ?? 1);
              }}
            >
              तेज़
              <Icon name="chevron" size={24} />
            </button>
          </div>
          <Switch
            icon="speaker"
            label="सिर्फ़ स्क्रीन पर दिखाएँ"
            checked={ui.quiet}
            onLabel={t(lang, 'on')}
            offLabel={t(lang, 'off')}
            onChange={(v) => void rt.ctl.updatePrefs({ quietMode: v })}
          />
          <Switch
            icon="list"
            label="कम बोलें, छोटे जवाब"
            checked={ui.short}
            onLabel={t(lang, 'on')}
            offLabel={t(lang, 'off')}
            onChange={(v) => void rt.ctl.updatePrefs({ shortPrompts: v })}
          />
        </section>
        <button
          type="button"
          className="logout"
          onClick={() => window.dispatchEvent(new Event('asha:logout'))}
        >
          <Icon name="back" size={24} />
          {t(lang, 'logout')}
        </button>
      </main>
    </Shell>
  );
}

// ---- What is waiting to be sent ----------------------------------------------------------------

export function OutboxSheet({ onClose }: { onClose: () => void }) {
  const { rt, ui, sync } = useAsha();
  const [items, setItems] = useState<{ item: OutboxItem; title: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [all, people] = await Promise.all([rt.store.outboxAll(), rt.store.getBeneficiaries()]);
      const name = (id?: string | null): string => people.find((b) => b.id === id)?.name ?? '';
      if (!cancelled)
        setItems(
          all.map((item) => ({
            item,
            title:
              item.kind === 'emergency'
                ? t(ui.language, 'emergency')
                : name(item.payload.beneficiaryId),
          })),
        );
    })();
    return () => {
      cancelled = true;
    };
  }, [rt, ui.language, sync.pending, sync.rejected, sync.lastSyncedAt]);
  const kindIcon: Record<string, IconName> = {
    visit: 'pregnant-woman',
    emergency: 'red-cross',
    consent: 'shield',
  };
  return (
    <Sheet
      title={t(ui.language, 'outbox_title')}
      onClose={onClose}
      closeLabel={t(ui.language, 'close')}
    >
      {items === null ? (
        <div className="skeleton" />
      ) : items.length === 0 ? (
        <div className="empty-state">
          <Icon name="check" size={44} />
          <p>{t(ui.language, 'outbox_empty')}</p>
          {sync.lastSyncedAt && <small>{new Date(sync.lastSyncedAt).toLocaleTimeString()}</small>}
        </div>
      ) : (
        <ul className="queue">
          {items.map(({ item, title }) => (
            <li key={item.id}>
              <Icon name={kindIcon[item.kind] ?? 'list'} size={30} />
              <div className="q-main">
                <strong>{title}</strong>
                <small>
                  {item.state === 'rejected'
                    ? `✗ ${item.error ?? ''}`
                    : item.attempts > 0
                      ? `↻ ${item.attempts}`
                      : t(ui.language, 'sync_waiting')}
                </small>
              </div>
              <Badge
                tone={item.state === 'rejected' ? 'danger' : 'pending'}
                icon={item.state === 'rejected' ? 'warning' : 'clock'}
              >
                {item.state === 'rejected' ? '✗' : '…'}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {items && items.length > 0 && (
        <BigButton
          icon="sync"
          label={t(ui.language, 'sync_now')}
          tone="info"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void rt.sync.syncNow().finally(() => setBusy(false));
          }}
          style={{ marginBottom: 10 }}
        />
      )}
    </Sheet>
  );
}
