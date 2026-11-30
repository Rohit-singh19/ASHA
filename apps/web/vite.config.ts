import react from '@vitejs/plugin-react';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

const require = createRequire(import.meta.url);

/** A package's folder, found from its entry file (some packages do not export package.json). */
function packageDir(name: string): string {
  let dir = dirname(require.resolve(name));
  while (
    !existsSync(join(dir, 'package.json')) ||
    JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name !== name
  ) {
    const up = dirname(dir);
    if (up === dir) throw new Error(`Cannot find the folder of ${name}`);
    dir = up;
  }
  return dir;
}

/**
 * The on-device voice activity detector needs four files served from our own origin: the
 * Silero model, the audio worklet and ONNX Runtime's WebAssembly. They are copied from
 * node_modules into public/vad at start-up (never committed: docs/adr/0003), so the app and
 * the service worker can serve and cache them without a CDN.
 */
function vadFiles(): Record<string, string> {
  const vad = packageDir('@ricky0123/vad-web');
  const ort = packageDir('onnxruntime-web');
  const files: Record<string, string> = {
    'silero_vad_v5.onnx': join(vad, 'dist', 'silero_vad_v5.onnx'),
    'vad.worklet.bundle.min.js': join(vad, 'dist', 'vad.worklet.bundle.min.js'),
    'ort-wasm-simd-threaded.mjs': join(ort, 'dist', 'ort-wasm-simd-threaded.mjs'),
    'ort-wasm-simd-threaded.wasm': join(ort, 'dist', 'ort-wasm-simd-threaded.wasm'),
  };
  for (const from of Object.values(files))
    if (!existsSync(from)) throw new Error(`VAD asset missing: ${from}`);
  return files;
}

const MIME: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};

function vadAssets(): Plugin {
  return {
    name: 'asha-vad-assets',
    // Production build: copy the files into public/vad so they ship in dist/vad.
    buildStart() {
      const out = join(import.meta.dirname, 'public', 'vad');
      mkdirSync(out, { recursive: true });
      for (const [name, from] of Object.entries(vadFiles())) copyFileSync(from, join(out, name));
    },
    // Dev server: ONNX Runtime loads its .mjs with a dynamic import, and Vite adds `?import`
    // to imports of files in public/ and then refuses to serve them. Serve /vad/* directly
    // from node_modules, before Vite's own handling, ignoring the query string.
    configureServer(server) {
      const files = vadFiles();
      server.middlewares.use('/vad', (req, res, next) => {
        const name = decodeURIComponent((req.url ?? '').split('?')[0]?.replace(/^\//, '') ?? '');
        const file = files[name];
        if (!file) return next();
        res.setHeader(
          'content-type',
          MIME[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream',
        );
        res.setHeader('cache-control', 'no-cache');
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), vadAssets()],
  server: {
    port: 5173,
    // `npm run dev` runs the API on 3001; the browser only ever talks to this origin.
    proxy: {
      '/api': {
        target: process.env['VITE_API_TARGET'] ?? 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
});
