import { useState } from 'react';
import { Icon } from '../../components/ui/Icon';
import { navigate } from '../../router';
import { DEMO_DURATION_MS, DEMO_STEPS, PERSON, STEP_STARTS, stateAt } from './script';
import type { DemoState, DemoStep } from './script';
import { DemoPhone } from './DemoPhone';
import { useDemoClock } from './useDemoClock';

const formatTime = (ms: number): string => {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/** The ANM's side of the story: supervisory real-time triage console. */
function AnmPanel({ s, lang }: { s: DemoState; lang: 'en' | 'hi' }) {
  const open = s.alert === 'open' ? 1 : 0;
  const isHi = lang === 'hi';

  return (
    <section className="anm-panel" aria-label="ANM supervisor dashboard">
      <div className="anm-panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="anm-header-icon">
            <Icon name="bell" size={18} />
          </span>
          <div>
            <h3>{isHi ? 'एएनएम सुपरवाइज़री डेस्क · क्लिनिकल ट्राइएज' : 'ANM Supervisory Desk · Real-Time Triage'}</h3>
            <p>{isHi ? 'उप-केंद्र स्तर पर स्वतः प्राप्त उच्च-जोखिम क्लिनिकल अलर्ट' : 'Instant SSE alert dispatch from frontline health workers'}</p>
          </div>
        </div>
        <span className="live-status-pill">
          <span className="badge-dot pulse" style={{ background: '#10b981' }} />
          <span>{isHi ? 'एसएसई लाइव स्ट्रीम' : 'SSE Telemetry Active'}</span>
        </span>
      </div>

      <div className="kpis">
        <div className={`kpi${open ? ' is-hot' : ''}`}>
          <div className="k-label">{isHi ? 'सक्रिय अलर्ट' : 'Open Alerts'}</div>
          <div className="k-value">{open}</div>
        </div>
        <div className="kpi">
          <div className="k-label">{isHi ? 'निस्तारित मामले' : 'Handled & Logged'}</div>
          <div className="k-value">{s.alert === 'handled' ? 1 : 0}</div>
        </div>
        <div className="kpi">
          <div className="k-label">{isHi ? 'आपातकालीन (108)' : 'Emergencies'}</div>
          <div className="k-value">0</div>
        </div>
      </div>

      {s.alert === 'none' ? (
        <div className="anm-empty-state">
          <Icon name="check" size={32} />
          <div>
            <strong>{isHi ? 'सभी रिकॉर्ड सुरक्षित एवं सामान्य' : 'All Clear · No Open Alerts'}</strong>
            <p>
              {isHi
                ? 'जैसे ही आशा कार्यकर्ता किसी उच्च-जोखिम लक्षण (जैसे उच्च रक्तचाप) के साथ विज़िट दर्ज करेंगी, अलर्ट यहाँ तुरंत प्रदर्शित होगा।'
                : 'A new clinical danger card streams here in real time the moment a visit flags danger thresholds.'}
            </p>
          </div>
        </div>
      ) : (
        <article
          className={`alert-card urgent${s.alert === 'open' ? ' is-new' : ' is-handled'}`}
        >
          <div style={{ flex: 1 }}>
            <div className="a-who">
              <strong>{isHi ? PERSON.name : 'Geeta Kumari'}</strong>
              <span className="muted"> · {isHi ? 'गर्भवती' : 'pregnant'} · {isHi ? PERSON.village : 'Rajpur'}</span>
            </div>
            <div className="a-chips">
              <span className="chip danger">
                <Icon name="warning" size={14} /> {isHi ? 'उच्च रक्तचाप (High BP)' : 'High Blood Pressure'}
              </span>
              <span className="chip danger">{isHi ? 'अति-गंभीर (Urgent)' : 'Urgent Flag'}</span>
            </div>
            <div className="readings">
              <span>
                {isHi ? 'बीपी' : 'BP'} <b>150/100</b>
              </span>
              <span>
                {isHi ? 'वज़न' : 'Weight'} <b>60 kg</b>
              </span>
            </div>
            <div className="a-meta muted">{isHi ? 'आशा कार्यकर्ता: रेखा देवी द्वारा विज़िट' : 'Field Visit logged by ASHA Rekha'}</div>
          </div>
          <div className="a-side">
            <span className="age">
              <Icon name="clock" size={14} /> {isHi ? 'अभी-अभी' : 'just now'}
            </span>
            {s.alert === 'open' ? (
              <span className="btn primary">
                <Icon name="check" size={16} /> {isHi ? 'कार्रवाई दर्ज करें' : 'Mark Handled'}
              </span>
            ) : (
              <span className="chip ok">
                <Icon name="check" size={14} /> {isHi ? 'कार्रवाई पूर्ण' : 'Handled'}
              </span>
            )}
          </div>
        </article>
      )}
    </section>
  );
}

/**
 * Watch demo: executive interactive clinical walkthrough.
 */
export default function Demo() {
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const clock = useDemoClock();
  const s = stateAt(clock.t);
  const stepIndex = DEMO_STEPS.findIndex((x) => x.id === s.step);
  const isHi = lang === 'hi';

  return (
    <div className="demo">
      {/* Enterprise Top Navigation */}
      <header className="demo-top">
        <div className="demo-top-inner">
          <div className="brandmark">
            <span className="logo">
              <Icon name="microphone" size={20} />
            </span>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span>ASHA Saathi</span>
              <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, letterSpacing: '0.04em' }}>
                {isHi ? 'क्लिनिकल वॉइस सिमुलेशन' : 'CLINICAL VOICE SIMULATION'}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {/* Language Switcher */}
            <div className="lang-switcher" role="group" aria-label="Language Switcher">
              <button
                type="button"
                className={`lang-btn ${lang === 'en' ? 'active' : ''}`}
                onClick={() => setLang('en')}
              >
                English
              </button>
              <button
                type="button"
                className={`lang-btn ${lang === 'hi' ? 'active' : ''}`}
                onClick={() => setLang('hi')}
              >
                हिन्दी
              </button>
            </div>

            {/* Always use Settings Icon */}
            <button
              type="button"
              className="cta ghost small icon-only"
              onClick={() => navigate('/admin')}
              title={isHi ? 'सिस्टम सेटिंग्स' : 'System Settings'}
              aria-label="Settings"
            >
              <Icon name="settings" size={18} />
            </button>

            <button
              type="button"
              className="cta ghost small"
              onClick={() => navigate('/')}
            >
              <Icon name="back" size={16} /> {isHi ? 'होम पेज' : 'Back to Home'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Simulation Viewport */}
      <div className="demo-body">
        {/* Left Column: Device Mockup */}
        <div className="demo-left">
          <div className="device-stage-label">
            <span className="badge-dot pulse" style={{ background: '#3b82f6' }} />
            <span>{isHi ? 'फ़ील्ड वर्कर ऐप (लाइव स्क्रीन)' : 'Field Worker App (Live Screen)'}</span>
          </div>

          <DemoPhone s={s} lang={lang} />
        </div>

        {/* Right Column: Command Console */}
        <div className="demo-right">
          {/* Milestone Stepper */}
          <div className="demo-stepper-wrap">
            <div className="stepper-title">
              <span>{isHi ? 'क्लिनिकल कार्यप्रणाली चरण' : 'Simulation Milestones'}</span>
              <span className="step-counter">
                {stepIndex + 1} / {DEMO_STEPS.length}
              </span>
            </div>
            <ol className="demo-stepper">
              {DEMO_STEPS.map((st, i) => (
                <li key={st.id}>
                  <button
                    type="button"
                    className={`demo-step-pill${i === stepIndex ? ' is-active' : i < stepIndex ? ' is-done' : ''}`}
                    aria-current={i === stepIndex ? 'step' : undefined}
                    onClick={() => clock.seek(STEP_STARTS[st.id] + 50)}
                  >
                    <span className="step-circle">
                      {i < stepIndex ? <Icon name="check" size={12} /> : i + 1}
                    </span>
                    <span className="step-name">{isHi ? st.hi : st.en}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>

          {/* Narrative Story Box */}
          <div className="demo-story-card">
            <div className="story-badge">
              <span className="badge-dot pulse" style={{ background: '#2563eb' }} />
              <span>{isHi ? `चरण ${stepIndex + 1}: क्लिनिकल परिदृश्य` : `Phase ${stepIndex + 1}: Bedside Scenario`}</span>
            </div>
            <h2 className="story-headline">
              {isHi ? s.caption.hi : s.caption.en}
            </h2>
            <p className="story-sub">
              {isHi ? s.caption.en : s.caption.hi}
            </p>
          </div>

          {/* Clinical Case Context Strip */}
          <div className="demo-case-card">
            <div className="case-col">
              <span className="case-lbl">{isHi ? 'मरीज़ / लाभार्थी' : 'Patient Beneficiary'}</span>
              <strong>{isHi ? 'गीता कुमारी (24 वर्ष)' : 'Geeta Kumari (24y)'}</strong>
              <small>{isHi ? 'प्रथम गर्भावस्था · 7वाँ महीना' : 'Primi-gravida · Month 7'}</small>
            </div>
            <div className="case-col">
              <span className="case-lbl">{isHi ? 'गाँव एवं स्वास्थ्य केंद्र' : 'Village & Health Facility'}</span>
              <strong>{isHi ? 'राजपुर गाँव' : 'Rajpur Village'}</strong>
              <small>{isHi ? 'उप-केंद्र राजपुर · पीएचसी डेमो' : 'Sub-Centre Rajpur · PHC Demo'}</small>
            </div>
            <div className="case-col">
              <span className="case-lbl">{isHi ? 'स्वास्थ्य कार्यकर्ता' : 'Frontline Health Team'}</span>
              <strong>{isHi ? 'आशा रेखा देवी' : 'ASHA Rekha Devi'}</strong>
              <small>{isHi ? 'सुपरवाइज़र: एएनएम सुमन सिस्टर' : 'Supervisor: ANM Sister Suman'}</small>
            </div>
            <div className="case-col danger">
              <span className="case-lbl">{isHi ? 'क्लिनिकल प्रोटोकॉल' : 'Clinical Danger Flag'}</span>
              <strong>{isHi ? 'बीपी 150/100 · प्री-एक्लेम्पसिया' : 'BP 150/100 · High Risk'}</strong>
              <small>{isHi ? 'एनएचएम उच्च-जोखिम गर्भावस्था' : 'NHM Preeclampsia Protocol'}</small>
            </div>
          </div>

          {/* Playback Controls & Progress Bar */}
          <div className="demo-player-bar">
            <div className="player-actions">
              <button
                type="button"
                className="demo-ctrl-btn primary"
                onClick={() => (s.done ? clock.restart() : clock.setPlaying(!clock.playing))}
                aria-label={s.done ? 'Replay' : clock.playing ? 'Pause' : 'Play'}
              >
                <Icon name={s.done ? 'undo' : clock.playing ? 'close' : 'speaker'} size={16} />
                <span>
                  {s.done
                    ? isHi ? 'पुनः चलाएं' : 'Replay'
                    : clock.playing
                    ? isHi ? 'रोकें' : 'Pause'
                    : isHi ? 'चलाएं' : 'Play'}
                </span>
              </button>

              <button
                type="button"
                className={`demo-ctrl-btn ${clock.speed === 2 ? 'is-active' : ''}`}
                onClick={() => clock.setSpeed(clock.speed === 1 ? 2 : 1)}
                title="Playback Speed"
              >
                {clock.speed}×
              </button>

              <span className="demo-time-counter">
                {formatTime(clock.t)} / {formatTime(DEMO_DURATION_MS)}
              </span>
            </div>

            <div
              className="demo-timeline-track"
              role="progressbar"
              aria-label="Demo progress"
              aria-valuenow={Math.round((clock.t / DEMO_DURATION_MS) * 100)}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                clock.seek(pct * DEMO_DURATION_MS);
              }}
            >
              <div
                className="demo-timeline-fill"
                style={{ width: `${Math.min(100, Math.max(0, (clock.t / DEMO_DURATION_MS) * 100))}%` }}
              />
            </div>
          </div>

          {/* Supervisor Live Desk */}
          <AnmPanel s={s} lang={lang} />

          {/* Completion Call to Action */}
          {s.done && (
            <div className="demo-completion-card">
              <div className="completion-icon">
                <Icon name="check" size={24} />
              </div>
              <div style={{ flex: 1 }}>
                <h4>
                  {isHi ? 'संपूर्ण क्लिनिकल चक्र सफलतापूर्वक सत्यापित' : 'Full Clinical Loop Verified'}
                </h4>
                <p>
                  {isHi
                    ? 'घरेलू विज़िट की मौखिक पहचान से लेकर ऑन-डिवाइस ट्राइएज और एएनएम डेस्क तक का सुरक्षित ऑफ़लाइन सिंक संपन्न हुआ।'
                    : 'From voice vitals capture to on-device deterministic danger triage and ANM desk SSE escalation.'}
                </p>
              </div>
              <div className="completion-buttons">
                <button
                  type="button"
                  className="cta primary small"
                  onClick={() => navigate('/login?next=/asha')}
                >
                  <Icon name="microphone" size={16} /> {isHi ? 'आशा फ़ील्ड ऐप' : 'ASHA Field App'}
                </button>
                <button
                  type="button"
                  className="cta ghost small"
                  onClick={() => navigate('/login?next=/dashboard')}
                >
                  <Icon name="bell" size={16} /> {isHi ? 'एएनएम डैशबोर्ड' : 'ANM Dashboard'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
