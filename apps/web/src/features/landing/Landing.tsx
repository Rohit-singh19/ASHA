import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { PublicConfig } from '@asha/api-client';
import type { IconName } from '@asha/design-tokens';
import { Icon } from '../../components/ui/Icon';
import { navigate } from '../../router';
import { api, loadSession } from '../../session';
import { DemoPhone } from '../demo/DemoPhone';
import { DEMO_DURATION_MS, stateAt } from '../demo/script';
import { useDemoClock } from '../demo/useDemoClock';

type LangMode = 'en' | 'hi';

const CONTENT = {
  en: {
    brandSubtitle: 'ENTERPRISE HEALTH INTELLIGENCE',
    tag: 'National Health Mission · Clinical AI Pilot Active',
    headlinePrefix: 'Frontline voice AI for ',
    headlineEm: 'maternal & child survival',
    lede: 'A sovereign, multilingual clinical assistant for ASHA community health workers and ANM supervisors. Converts spoken visits into structured clinical records, flags high-risk danger signs, and synchronises offline to the sub-centre command desk.',
    ctaAnm: 'Open ANM Dashboard',
    ctaAsha: 'ASHA Field App',
    ctaStory: 'Watch 20s Story',
    trustNote: 'Offline-first ONNX runtime · No cloud keys required for baseline operation',
    simulateDemo: 'Simulate Demo',
    accessPortals: 'Access Portals',
    adminSettings: 'System Settings',
    badgeEdge: 'Edge AI Active · Zero Cloud Lag',
    badgeDanger: 'High BP 150/100 · Auto Dispatched',
    desksTitle: 'Enterprise Operating Desks',
    desksSub: 'Role-based interfaces connecting frontline community workers to clinical supervisors and district administration.',
    modulesAvailable: '4 Modules Available',
    ways: [
      {
        icon: 'bell' as IconName,
        badge: 'Clinical Supervisor',
        title: 'ANM Clinical Dashboard',
        sub: 'Real-time danger triage, emergency dispatch, maternal history & ASHA supervision.',
        path: '/dashboard',
        tint: 'var(--danger-soft)',
        ink: 'var(--danger-bg)',
        btnText: 'Enter Desk',
      },
      {
        icon: 'microphone' as IconName,
        badge: 'Field Health Worker',
        title: 'ASHA Field Assistant',
        sub: 'Voice-first offline recording of home visits in Hindi, Marathi or English.',
        path: '/asha',
        tint: 'var(--brand-soft)',
        ink: 'var(--brand)',
        btnText: 'Launch App',
      },
      {
        icon: 'settings' as IconName,
        badge: 'State & District',
        title: 'Programme Admin Console',
        sub: 'Manage tiered AI model routing, on-prem Whisper inferences, budgets & safety.',
        path: '/admin',
        tint: 'var(--success-soft)',
        ink: 'var(--success-bg)',
        btnText: 'Manage Settings',
      },
      {
        icon: 'speaker' as IconName,
        badge: 'Live Simulation',
        title: 'Interactive Guided Demo',
        sub: 'A continuous clinical scenario: bedside visit, automatic danger detection & triage.',
        path: '/demo',
        tint: 'var(--pending-soft)',
        ink: 'var(--pending-bg)',
        btnText: 'Launch Simulation',
        demo: true,
      },
    ],
    pipelineTitle: 'Clinical Workflow Pipeline',
    pipelineSub: 'Built from the ground up for extreme low-resource rural healthcare infrastructure.',
    steps: [
      {
        icon: 'microphone' as IconName,
        num: '1',
        title: '1. Voice-First Capture',
        text: 'Health workers speak naturally during household visits. The offline ONNX voice pipeline extracts vitals without form filling.',
      },
      {
        icon: 'shield' as IconName,
        num: '2',
        title: '2. Deterministic Triage',
        text: 'Clinical danger algorithms immediately evaluate BP, bleeding, and fever thresholds on-device with zero network latency.',
      },
      {
        icon: 'bell' as IconName,
        num: '3',
        title: '3. Real-Time ANM Escalation',
        text: 'High-risk flags stream instantly via SSE to the ANM clinical desk as soon as connectivity resumes.',
      },
    ],
    telemetryTitle: 'Inference Registry & Telemetry',
    telemetrySub: 'Tiered hybrid execution: edge models execute on-device, with automated fallback to sovereign clusters.',
    telemetryActive: 'Telemetry Active',
    footNote: 'High-Trust Frontline Health Intelligence System',
    footSub: 'Clinical danger thresholds strictly enforce national Indian MCTS guidelines. Data remains sovereign with zero unauthorized transmission.',
    signIn: 'Sign In',
    anmDesk: 'ANM Desk',
    admin: 'Admin Console',
    demoSteps: {
      speak: '1. Voice Capture',
      check: '2. Vitals Extraction',
      confirm: '3. Voice Confirmation',
      saved: '4. Encrypted Save',
      alert: '5. ANM Alert Stream',
      handled: '6. Clinical Action',
    },
  },
  hi: {
    brandSubtitle: 'राष्ट्रीय स्वास्थ्य आसूचना प्रणाली',
    tag: 'राष्ट्रीय स्वास्थ्य मिशन · क्लिनिकल AI पायलट सक्रिय',
    headlinePrefix: 'मातृ एवं शिशु जीवन रक्षा हेतु ',
    headlineEm: 'अग्रणी वॉइस AI',
    lede: 'आशा (ASHA) कार्यकर्ताओं और एएनएम (ANM) सुपरवाइज़रों के लिए एक संप्रभु, बहुभाषी क्लिनिकल सहायक। मौखिक बातचीत को स्वतः संरचित रिकॉर्ड में बदलता है, ख़तरे के लक्षणों को तुरंत पहचानता है, और बिना इंटरनेट के भी उप-केंद्र को सिंक करता है।',
    ctaAnm: 'एएनएम डैशबोर्ड खोलें',
    ctaAsha: 'आशा फ़ील्ड ऐप',
    ctaStory: '20 सेकंड का डेमो देखें',
    trustNote: 'ऑफ़लाइन-फ़र्स्ट ONNX रनटाइम · बुनियादी संचालन के लिए क्लाउड की आवश्यकता नहीं',
    simulateDemo: 'लाइव डेमो सिमुलेशन',
    accessPortals: 'पोर्टल लॉगिन',
    adminSettings: 'सिस्टम सेटिंग्स',
    badgeEdge: 'ऑन-डिवाइस AI · शून्य विलंबता',
    badgeDanger: 'उच्च बीपी 150/100 · स्वतः अलर्ट प्रेषित',
    desksTitle: 'एंटरप्राइज संचालन डेस्क',
    desksSub: 'आशा कार्यकर्ताओं, क्लिनिकल सुपरवाइज़रों और ज़िला प्रशासन को जोड़ने वाले भूमिका-आधारित इंटरफ़ेस।',
    modulesAvailable: '4 मॉड्यूल उपलब्ध',
    ways: [
      {
        icon: 'bell' as IconName,
        badge: 'क्लिनिकल सुपरवाइज़र',
        title: 'एएनएम क्लिनिकल डैशबोर्ड',
        sub: 'रीयल-टाइम ख़तरे की पहचान, आपातकालीन प्रेषण, मातृ स्वास्थ्य इतिहास और आशा सुपरविज़न।',
        path: '/dashboard',
        tint: 'var(--danger-soft)',
        ink: 'var(--danger-bg)',
        btnText: 'डैशबोर्ड खोलें',
      },
      {
        icon: 'microphone' as IconName,
        badge: 'फ़ील्ड स्वास्थ्य कार्यकर्ता',
        title: 'आशा फ़ील्ड सहायक',
        sub: 'हिंदी, मराठी या अंग्रेजी में घरेलू दौरों का वॉइस-फ़र्स्ट ऑफ़लाइन रिकॉर्डिंग।',
        path: '/asha',
        tint: 'var(--brand-soft)',
        ink: 'var(--brand)',
        btnText: 'ऐप शुरू करें',
      },
      {
        icon: 'settings' as IconName,
        badge: 'राज्य एवं ज़िला प्रशासन',
        title: 'प्रोग्राम एडमिन कंसोल',
        sub: 'टियर्ड AI मॉडल रूटिंग, ऑन-प्रिमाइसेस व्हिस्पर इंफ़रेंस, बजट और सुरक्षा प्रबंधन।',
        path: '/admin',
        tint: 'var(--success-soft)',
        ink: 'var(--success-bg)',
        btnText: 'सेटिंग्स प्रबंधित करें',
      },
      {
        icon: 'speaker' as IconName,
        badge: 'लाइव सिमुलेशन',
        title: 'इंटरैक्टिव गाइडेड डेमो',
        sub: 'एक संपूर्ण क्लिनिकल परिदृश्य: घरेलू दौरा, स्वतः जोखिम पहचान और तत्काल ट्राइएज।',
        path: '/demo',
        tint: 'var(--pending-soft)',
        ink: 'var(--pending-bg)',
        btnText: 'डेमो चलाएं',
        demo: true,
      },
    ],
    pipelineTitle: 'क्लिनिकल कार्यप्रणाली पाइपलाइन',
    pipelineSub: 'दूरदराज और सीमित संसाधनों वाले ग्रामीण स्वास्थ्य ढांचे के लिए विशेष रूप से निर्मित।',
    steps: [
      {
        icon: 'microphone' as IconName,
        num: '1',
        title: '1. आवाज़ से सीधा डेटा संग्रह',
        text: 'आशा कार्यकर्ता गृह विज़िट के दौरान स्वाभाविक रूप से बोलती हैं। ऑफ़लाइन ONNX वॉइस पाइपलाइन बिना फ़ॉर्म भरे विज़िट विवरण निकाल लेती है।',
      },
      {
        icon: 'shield' as IconName,
        num: '2',
        title: '2. स्वतः क्लिनिकल जोखिम जाँच',
        text: 'क्लिनिकल डेंजर एल्गोरिदम बीपी, रक्तस्राव और बुखार की थ्रेशोल्ड की ऑन-डिवाइस तुरंत जाँच करते हैं।',
      },
      {
        icon: 'bell' as IconName,
        num: '3',
        title: '3. तत्काल एएनएम सूचना व एक्शन',
        text: 'नेटवर्क उपलब्ध होते ही उच्च-जोखिम वाले अलर्ट स्वतः SSE के माध्यम से एएनएम डेस्क पर पहुँच जाते हैं।',
      },
    ],
    telemetryTitle: 'इंफ़रेंस रजिस्ट्री एवं टेलीमेट्री',
    telemetrySub: 'टियर्ड हाइब्रिड आर्किटेक्चर: स्थानीय मॉडल डिवाइस पर चलते हैं, और आवश्यकता पड़ने पर संप्रभु सर्वर क्लस्टर पर फ़ालबैक होता है।',
    telemetryActive: 'टेलीमेट्री सक्रिय',
    footNote: 'उच्च-विश्वास अग्रणी स्वास्थ्य आसूचना प्रणाली',
    footSub: 'क्लिनिकल डेंजर थ्रेशोल्ड राष्ट्रीय स्वास्थ्य मानकों (MCTS) का कड़ाई से पालन करते हैं। सभी डेटा संप्रभु और सुरक्षित रहता है।',
    signIn: 'लॉगिन',
    anmDesk: 'एएनएम डेस्क',
    admin: 'एडमिन कंसोल',
    demoSteps: {
      speak: '1. आवाज़ से बोलना',
      check: '2. विज़िट विवरण भरना',
      confirm: '3. पुष्टि एवं सहमति',
      saved: '4. सुरक्षित व सिंक',
      alert: '5. एएनएम अलर्ट',
      handled: '6. क्लिनिकल कार्रवाई',
    },
  },
};

export default function Landing() {
  const [lang, setLang] = useState<LangMode>('en');
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const clock = useDemoClock({ loop: true });

  const c = CONTENT[lang];
  const currentState = stateAt(clock.t);

  useEffect(() => {
    api
      .config()
      .then(setCfg)
      .catch(() => setCfg(null));
  }, []);

  const go = (path: string): void => {
    if (path === '/demo') navigate(path);
    else navigate(loadSession() ? path : `/login?next=${encodeURIComponent(path)}`);
  };

  return (
    <div className="site">
      {/* Top minimal enterprise navbar */}
      <header className="site-nav">
        <div className="site-nav-inner">
          <div className="brandmark">
            <span className="logo">
              <Icon name="microphone" size={20} />
            </span>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span>ASHA Saathi</span>
              <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, letterSpacing: '0.04em' }}>
                {c.brandSubtitle}
              </span>
            </div>
          </div>

          <div className="nav-actions">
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

            <button
              type="button"
              className="cta ghost small"
              onClick={() => navigate('/demo')}
            >
              <Icon name="speaker" size={16} /> {c.simulateDemo}
            </button>

            {/* Always use Setting Icon - not sun or anything else */}
            <button
              type="button"
              className="cta ghost small icon-only"
              onClick={() => go('/admin')}
              title={c.adminSettings}
              aria-label={c.adminSettings}
            >
              <Icon name="settings" size={17} />
            </button>

            <button
              type="button"
              className="cta primary small"
              onClick={() => navigate('/login')}
            >
              {c.accessPortals} <Icon name="chevron" size={14} />
            </button>
          </div>
        </div>
      </header>

      <div className="site-inner">
        {/* Hero Section */}
        <section className="hero">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
          >
            <div className="eyebrow">
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: 'var(--success-bg)',
                  display: 'inline-block',
                }}
              />
              {c.tag}
            </div>

            <h1 className="headline">
              {c.headlinePrefix}<em>{c.headlineEm}</em>
            </h1>

            <p className="lede">
              {c.lede}
            </p>

            <div className="cta-row">
              <motion.button
                type="button"
                className="cta primary"
                whileTap={{ scale: 0.98 }}
                onClick={() => go('/dashboard')}
              >
                <Icon name="bell" size={18} /> {c.ctaAnm}
              </motion.button>
              <motion.button
                type="button"
                className="cta ghost"
                whileTap={{ scale: 0.98 }}
                onClick={() => go('/asha')}
              >
                <Icon name="microphone" size={18} /> {c.ctaAsha}
              </motion.button>
              <motion.button
                type="button"
                className="cta ghost"
                whileTap={{ scale: 0.98 }}
                onClick={() => navigate('/demo')}
              >
                <Icon name="speaker" size={18} /> {c.ctaStory}
              </motion.button>
            </div>

            <div className="fine">
              <Icon name="check" size={16} />
              {c.trustNote}
            </div>
          </motion.div>

          {/* Precision Smartphone Hardware Showcase */}
          <motion.div
            className="hero-stage"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Ambient Lighting Aura */}
            <div className="hero-stage-glow" />

            {/* Elevated Feature Badges */}
            <div className="hero-floating-badge top-left">
              <span className="badge-dot pulse" style={{ background: '#10b981' }} />
              <span>{c.badgeEdge}</span>
            </div>

            <div className="hero-floating-badge bottom-right">
              <Icon name="warning" size={16} />
              <span style={{ color: '#b91c1c' }}>{c.badgeDanger}</span>
            </div>

            {/* Realistic Mobile Device Mockup */}
            <DemoPhone s={currentState} lang={lang} />

            {/* Interactive Simulation Mini-Player */}
            <div className="hero-interactive-bar">
              <button
                type="button"
                className="hero-play-btn"
                onClick={() => clock.setPlaying(!clock.playing)}
                aria-label={clock.playing ? 'Pause Simulation' : 'Play Simulation'}
              >
                <Icon name={clock.playing ? 'close' : 'speaker'} size={14} />
                <span>{clock.playing ? (lang === 'hi' ? 'रोकें' : 'Pause') : (lang === 'hi' ? 'चलाएं' : 'Play')}</span>
              </button>

              <div className="hero-scrub-track" title="Simulation progress">
                <div
                  className="hero-scrub-fill"
                  style={{ width: `${Math.min(100, Math.max(0, (clock.t / DEMO_DURATION_MS) * 100))}%` }}
                />
              </div>

              <span className="hero-step-indicator">
                {c.demoSteps[currentState.step]}
              </span>
            </div>
          </motion.div>
        </section>

        {/* Enterprise Portals (Choose Your Way In) */}
        <section>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 className="section-title">{c.desksTitle}</h2>
              <p className="section-sub">
                {c.desksSub}
              </p>
            </div>
            <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>
              {c.modulesAvailable}
            </span>
          </div>

          <div className="ways">
            {c.ways.map((w, idx) => (
              <motion.button
                key={w.title}
                type="button"
                className="way"
                onClick={() => go(w.path)}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.1 + idx * 0.05 }}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.99 }}
              >
                <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="w-icon" style={{ background: w.tint, color: w.ink }}>
                    <Icon name={w.icon} size={24} />
                  </span>
                  <span className="chip muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {w.badge}
                  </span>
                </div>
                <strong>{w.title}</strong>
                <small>{w.sub}</small>
                <span className="w-go">
                  {w.btnText} <Icon name="chevron" size={16} />
                </span>
              </motion.button>
            ))}
          </div>
        </section>

        {/* System Architecture */}
        <section>
          <h2 className="section-title">{c.pipelineTitle}</h2>
          <p className="section-sub">
            {c.pipelineSub}
          </p>
          <div className="steps-3">
            {c.steps.map((st) => (
              <div className="step3" key={st.title}>
                <span className="n">{st.num}</span>
                <h3>{st.title}</h3>
                <p>{st.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Real-time Telemetry & Model Registry */}
        <section>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 className="section-title">{c.telemetryTitle}</h2>
              <p className="section-sub">
                {c.telemetrySub}
              </p>
            </div>
            <span className="live on">
              <i />
              {c.telemetryActive}
            </span>
          </div>

          {cfg === null ? (
            <div className="skeleton" style={{ height: 60, marginTop: 16, borderRadius: 'var(--r-md)' }} />
          ) : (
            <div className="model-chips">
              {cfg.models.map((m) => {
                const missing = m.requiresKey && !m.keySet;
                return (
                  <span key={m.name} className={`model-chip ${missing ? 'warn' : 'ok'}`}>
                    <Icon name={missing ? 'warning' : 'check'} size={16} />
                    <b>{m.name}</b>
                    <span>
                      {m.capability} ·{' '}
                      {missing
                        ? (lang === 'hi' ? 'की उपलब्ध नहीं (फ़ालबैक सक्रिय)' : 'Key Missing (Fallback Active)')
                        : m.requiresKey
                        ? (lang === 'hi' ? 'की कॉन्फ़िगर है' : 'Key Configured')
                        : (lang === 'hi' ? 'स्थानीय ज़ीरो-की' : 'Local Zero-Key')}{' '}
                      ·{' '}
                      {m.dataLeavesInfrastructure
                        ? (lang === 'hi' ? 'बाहरी क्लाउड' : 'External Cloud')
                        : (lang === 'hi' ? 'संप्रभु ऑन-प्रिमाइसेस' : 'Sovereign On-Premise')}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </section>

        <footer className="site-foot">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
            <div>
              <strong>ASHA Saathi</strong> · {c.footNote}
              <p style={{ marginTop: 4, maxWidth: 640 }}>
                {c.footSub}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <button type="button" className="text-btn" onClick={() => navigate('/login')}>
                {c.signIn}
              </button>
              <button type="button" className="text-btn" onClick={() => navigate('/dashboard')}>
                {c.anmDesk}
              </button>
              <button type="button" className="text-btn" onClick={() => navigate('/admin')}>
                {c.admin}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
