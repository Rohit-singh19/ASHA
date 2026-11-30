// Bundles the server and the workspace packages into one file for the Docker image.
// Run from apps/server: `node build.mjs` (or `npm run build -w @asha/server`).
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  // PGlite is only used by tests; pg-native is an optional binding of `pg` we do not use.
  external: [
    'pg-native',
    '@electric-sql/pglite',
    'drizzle-orm/pglite',
    'drizzle-orm/pglite/migrator',
  ],
  // Some dependencies are CommonJS and call require(); give the ESM bundle a require().
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'info',
});
