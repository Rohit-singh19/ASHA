import compression from 'compression';
import cors from 'cors';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import type { AppContext } from './context';
import type { DbHandle } from './db/client';
import { authenticate, errorHandler, notFoundHandler, requestContext } from './middleware/core';
import { aiAdminRouter, policyRouter } from './modules/ai/routes';
import { alertsRouter } from './modules/alerts/routes';
import { ashasRouter } from './modules/ashas/routes';
import { authRouter } from './modules/auth/routes';
import { beneficiariesRouter } from './modules/beneficiaries/routes';
import { consentRouter } from './modules/consent/routes';
import { conversationRouter } from './modules/conversation/routes';
import { dashboardRouter } from './modules/dashboard/routes';
import { emergenciesRouter } from './modules/emergencies/routes';
import { healthRouter } from './modules/health/routes';
import { landingRouter } from './modules/landing/routes';
import { registerIncentiveListener } from './modules/incentives/service';
import { orgRouter } from './modules/org/routes';
import { adminSettingsRouter, publicConfigRouter } from './modules/settings/routes';
import { syncRouter } from './modules/sync/routes';
import { visitsRouter } from './modules/visits/routes';
import { voiceRouter } from './modules/voice/routes';

/** Audio uploads get their own, larger limit when the voice module arrives; JSON stays small. */
const JSON_LIMIT = '256kb';

export function createApp(ctx: AppContext, handle: DbHandle): Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a reverse proxy in production, rate limits must see the real client address.
  app.set('trust proxy', 1);
  // The default policy plus what the voice features need: WebAssembly (the on-device VAD),
  // audio worklets and workers, and audio/blob media. Everything else stays 'self'.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'script-src': ["'self'", "'wasm-unsafe-eval'"],
          'worker-src': ["'self'", 'blob:'],
          'media-src': ["'self'", 'blob:'],
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'"],
        },
      },
      // The ASHA app needs the microphone on its own origin only.
      crossOriginEmbedderPolicy: false,
    }),
  );
  // The VAD model and WebAssembly are several MB; compress them for slow networks. The live
  // alert stream must not be buffered by the compressor.
  app.use(
    compression({
      filter: (req, res) =>
        res.getHeader('content-type')?.toString().includes('text/event-stream')
          ? false
          : compression.filter(req, res),
    }),
  );
  const origins = ctx.config.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(cors({ origin: origins, credentials: false }));
  app.use(requestContext(ctx));
  // Audio uploads carry their own, larger limit (set on the voice route); everything else is small JSON.
  const json = express.json({ limit: JSON_LIMIT });
  app.use((req, res, next) => (req.path.startsWith('/api/voice/') ? next() : json(req, res, next)));

  registerIncentiveListener(ctx);

  const health = healthRouter(ctx, handle);
  app.use(health.root);

  const api = express.Router();
  api.use(health.api);
  api.use(publicConfigRouter(ctx));
  api.use('/auth', authRouter(ctx));
  // Everything below needs a signed-in user. Authenticate once, not once per router.
  api.use(authenticate(ctx));
  api.use(orgRouter(ctx));
  api.use(ashasRouter(ctx));
  api.use(beneficiariesRouter(ctx));
  api.use(visitsRouter(ctx));
  api.use(syncRouter(ctx));
  api.use(alertsRouter(ctx));
  api.use(emergenciesRouter(ctx));
  api.use(consentRouter(ctx));
  api.use(dashboardRouter(ctx));
  api.use(policyRouter(ctx));
  api.use(voiceRouter(ctx));
  api.use(conversationRouter(ctx));
  api.use(adminSettingsRouter(ctx));
  api.use(aiAdminRouter(ctx));
  api.use(notFoundHandler());
  app.use('/api', api);
  app.use(landingRouter(ctx));

  app.use(errorHandler(ctx));
  return app;
}
