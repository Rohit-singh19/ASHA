import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { Router } from 'express';
import type { AppContext } from '../../context';
import { listModels } from '../ai/registry';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The landing page at `/`. Once the web app is built (WEB_DIR with an index.html) that is
 * served instead, including its client-side routes. Until then this server-rendered page
 * stands in, so http://localhost:3000 never shows a default server page. It needs no
 * script, because the default security headers forbid inline scripts.
 */
export function landingRouter(ctx: AppContext): Router {
  const r = Router();
  const webDir = ctx.config.WEB_DIR;
  if (webDir && existsSync(join(webDir, 'index.html'))) {
    r.use(
      express.static(webDir, {
        index: false,
        setHeaders: (res, file) => {
          const f = file.split('\\').join('/');
          // The service worker must always be re-checked, or an update can never reach a phone.
          if (f.endsWith('/sw.js')) res.setHeader('cache-control', 'no-cache');
          // Hashed build files never change under the same name; the voice files are large.
          else if (f.includes('/assets/'))
            res.setHeader('cache-control', 'public, max-age=31536000, immutable');
          else if (f.includes('/vad/')) res.setHeader('cache-control', 'public, max-age=86400');
          else res.setHeader('cache-control', 'no-cache');
        },
      }),
    );
    // Client-side routes (/asha, /dashboard, /admin): hand everything non-API to the app.
    r.get(/^\/(?!api\/|metrics$).*/, (_req, res) => {
      res.sendFile(join(webDir, 'index.html'));
    });
    return r;
  }

  r.get('/', async (_req, res) => {
    const models = (await listModels(ctx)).filter((m) => m.enabled);
    const rows = models
      .map((m) => {
        const key = m.requiresKey ? (m.keySet ? 'key set' : 'key not set') : 'no key needed';
        const data = m.dataLeavesInfrastructure
          ? 'data leaves our servers'
          : 'stays on our infrastructure';
        return `<tr><td>${esc(m.capability)}</td><td>${esc(m.name)}</td><td>${esc(m.runsOn)}</td><td>${esc(key)}</td><td>${esc(data)}</td></tr>`;
      })
      .join('');
    res.type('html').send(`<!doctype html>
<html lang="hi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ASHA Saathi</title>
<style>
  body { font: 18px/1.5 system-ui, sans-serif; margin: 0; color: #1a1a1a; background: #fff; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 36px; margin: 0; }
  .hi { color: #1b6b3a; font-size: 24px; margin: 4px 0 16px; }
  .btn { display: block; min-height: 64px; padding: 16px; margin: 12px 0; border-radius: 12px; background: #f4f1ec;
         color: #4a4a4a; font-weight: 600; text-decoration: none; border: 2px dashed #bbb; }
  .btn small { display: block; font-weight: 400; }
  table { border-collapse: collapse; width: 100%; font-size: 16px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #ddd; }
  .note { background: #fff7e0; border-left: 6px solid #f2a900; padding: 12px 16px; margin: 24px 0; }
</style>
</head>
<body>
<main>
  <h1>ASHA Saathi</h1>
  <p class="hi">आशा साथी: बोलिए, आपका काम लिख जाएगा</p>
  <p>A voice-first assistant for ASHA workers: record home visits by speaking, hear the day's due list, get danger-sign warnings and call for help in an emergency.</p>
  <div class="note"><strong>The server is running.</strong> The ASHA app, ANM dashboard, admin and demo screens arrive with the web app in the next phases. The API is live now.</div>
  <span class="btn">ASHA app <small>coming with the web app</small></span>
  <span class="btn">ANM dashboard <small>coming with the web app</small></span>
  <span class="btn">Admin <small>coming with the web app</small></span>
  <span class="btn">Watch demo <small>coming with the web app</small></span>
  <h2>Active models</h2>
  <table><tr><th>Does</th><th>Model</th><th>Runs on</th><th>Key</th><th>Data</th></tr>${rows}</table>
  <p>Models that need a key show "key not set" and fall back to a keyless option, so the app works without any keys.</p>
  <p><a href="/api/health">/api/health</a> · <a href="/api/config">/api/config</a> · <a href="/api/auth/demo-users">demo users</a> · <a href="/metrics">/metrics</a></p>
</main>
</body>
</html>`);
  });
  return r;
}
