import { useCallback } from 'react';
import { evaluateDanger, hasUrgentSign } from '@asha/domain';
import { Badge } from '../../components/ui/controls';
import { Icon } from '../../components/ui/Icon';
import { t } from '../../i18n';
import { Avatar, ChatThread, ListeningPanel } from '../asha/chrome';
import {
  DangerBanner,
  Progress,
  SlotGrid,
  SuccessMark,
  SymptomChips,
  slotsFor,
} from '../asha/parts';
import { demoBands } from './script';
import type { DemoState } from './script';

/**
 * The real chat screens, fed by the demo script instead of a microphone. It reuses the app's own
 * components and styles, wrapped inside a precision hardware smartphone frame.
 */
export function DemoPhone({ s, lang = 'hi' }: { s: DemoState; lang?: 'hi' | 'en' }) {
  const signs = evaluateDanger(s.fields);
  const slots = slotsFor(lang, 'pregnancy', s.fields);
  const filled = slots.filter((x) => x.value !== null).length;
  const saved = s.phase === 'saved';

  const displayName = s.name ? (lang === 'en' ? 'Geeta Kumari' : s.name) : null;
  const displayVillage = s.village ? (lang === 'en' ? 'Rajpur' : s.village) : null;

  const displayMessages = s.messages.map((m) => ({
    id: m.id,
    from: m.from,
    text: lang === 'en' && m.textEn ? m.textEn : m.text,
  }));

  // Dynamic lively audio frequency response for the visualizer
  const getBands = useCallback(() => {
    if (!s.listening) return null;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dynamicT = s.t + (now % 4000);
    const dynamicLevel = Math.max(0.7, s.level || 0.85);
    return demoBands(dynamicT, dynamicLevel);
  }, [s.listening, s.t, s.level]);

  return (
    <div className="phone-device-frame" aria-hidden="true">
      {/* Smartphone hardware buttons */}
      <div className="phone-hw-btn phone-hw-vol-up" />
      <div className="phone-hw-btn phone-hw-vol-down" />
      <div className="phone-hw-btn phone-hw-power" />

      {/* Screen container */}
      <div className="phone-screen-shell">
        {/* Modern Smartphone Status Bar */}
        <div className="phone-status-bar">
          <span className="phone-status-time">09:41</span>
          <div className="phone-notch">
            <span className="phone-speaker-bar" />
            <span className="phone-camera-lens" />
          </div>
          <div className="phone-status-icons">
            <svg className="phone-sig-icon" viewBox="0 0 16 12" width="13" height="10" fill="currentColor">
              <rect x="0" y="8" width="2.5" height="4" rx="0.5" />
              <rect x="4" y="6" width="2.5" height="6" rx="0.5" />
              <rect x="8" y="3" width="2.5" height="9" rx="0.5" />
              <rect x="12" y="0" width="2.5" height="12" rx="0.5" />
            </svg>
            <span className="phone-net-badge">VoLTE</span>
            <div className="phone-battery-icon">
              <div className="phone-battery-level" style={{ width: '85%' }} />
            </div>
          </div>
        </div>

        {/* The App view */}
        <div className={`app phone-inner-app${saved ? '' : ' chat'}`} lang={lang}>
          <header className="topbar">
            {saved ? (
              <h1 className="topbar-title">{t(lang, 'saved_title')}</h1>
            ) : (
              <>
                <span className="icon-btn">
                  <Icon name="back" size={22} />
                </span>
                <div className="topbar-who">
                  <Avatar category="pregnant" size={38} />
                  <div>
                    <strong>
                      {displayName ?? (lang === 'en' ? 'ANC Home Visit' : 'प्रसव-पूर्व विज़िट')}
                    </strong>
                    <small>
                      {displayVillage ??
                        (lang === 'en' ? 'Rajpur · 7th Month Checkup' : 'राजपुर · 7वाँ महीना')}
                    </small>
                  </div>
                </div>
              </>
            )}
            <span className="sos">
              <Icon name="red-cross" size={18} />
              {t(lang, 'emergency')}
            </span>
          </header>

          {saved ? (
            <main className="screen">
              <SuccessMark />
              <h2 className="saved-name">{displayName}</h2>
              <Badge tone={s.synced ? 'success' : 'pending'} icon={s.synced ? 'check' : 'clock'}>
                {s.synced ? t(lang, 'sent_label') : t(lang, 'sync_waiting')}
              </Badge>
              {signs.length > 0 && (
                <DangerBanner
                  lang={lang}
                  codes={signs.map((x) => x.code)}
                  urgent={hasUrgentSign(signs)}
                />
              )}
              <SlotGrid slots={slots} asking={null} />
            </main>
          ) : (
            <>
              <section className="chat-card">
                <Progress done={filled} total={slots.length} label={t(lang, 'details')} />
                <SlotGrid slots={slots} asking={s.asking} />
                <SymptomChips lang={lang} fields={s.fields} />
              </section>
              <ChatThread messages={displayMessages} speaking={false} />
            </>
          )}

          <div className="bottom-bar">
            {saved ? (
              <span className="primary-btn">
                <Icon name="clipboard-pulse" size={22} />
                <span>{t(lang, 'next_visit')}</span>
              </span>
            ) : (
              <>
                {s.phase === 'confirming' && (
                  <div className="quick">
                    <span className={`quick-btn yes${s.tapYes ? ' tap' : ''}`}>
                      <Icon name="check" size={24} />
                      {t(lang, 'yes')}
                    </span>
                    <span className="quick-btn no">
                      <Icon name="close" size={24} />
                      {t(lang, 'no')}
                    </span>
                  </div>
                )}
                {s.listening ? (
                  <ListeningPanel
                    inline
                    lang={lang}
                    state="listening"
                    getBands={getBands}
                    onStop={() => {}}
                  />
                ) : (
                  <div className="composer">
                    <div className="composer-row">
                      <input
                        disabled
                        placeholder={t(lang, 'type_here')}
                        aria-hidden="true"
                        tabIndex={-1}
                      />
                      <span className="composer-btn">
                        <Icon name="microphone" size={24} />
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Home Indicator bar */}
        <div className="phone-home-indicator-wrap">
          <div className="phone-home-indicator" />
        </div>
      </div>
    </div>
  );
}
