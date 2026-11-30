import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { colours } from '@asha/design-tokens';
import App from './app';
import './styles/base.css';
import './styles/asha.css';
import './styles/desk.css';
import './styles/admin.css';
import './styles/site.css';

// One source for colour: the shared design tokens (red = danger, green = done, amber = pending).
for (const [name, pair] of Object.entries(colours)) {
  document.documentElement.style.setProperty(`--${name}-bg`, pair.bg);
  document.documentElement.style.setProperty(`--${name}-fg`, pair.fg);
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline support: the service worker keeps the app shell and voice files. Production only,
// so development hot reload is never served stale files.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* the app works without it, just not offline */
    });
  });
}
