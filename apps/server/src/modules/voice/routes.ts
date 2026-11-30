import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { NetworkQuality, RoutingIntent } from '@asha/domain';
import { inspectWav } from '@asha/voice-core';
import type { AppContext } from '../../context';
import { badRequest, parse } from '../../errors';
import { actorOf } from '../../middleware/core';
import { executeChain, recordAttempts, resolveRoute } from '../ai/orchestrator';

/** 20 s max turn at 16 kHz mono 16-bit is ~640 KB; leave room, but not much. */
const MAX_AUDIO_SECONDS = 30;
export const VOICE_BODY_LIMIT = '3mb';

const TranscribeBody = z.object({
  /** Base64 of a 16 kHz mono 16-bit PCM WAV, already trimmed by the device's VAD. */
  audio: z.string().min(100).max(3_000_000),
  language: z.string().min(2).max(8),
  /** Names of today's beneficiaries and health words, to bias recognition. */
  hints: z.array(z.string().max(60)).max(100).default([]),
  intent: RoutingIntent.default('visit'),
  network: NetworkQuality.default('good'),
  previousConfidence: z.number().min(0).max(1).optional(),
});

/** Limits are per signed-in user, so one noisy phone cannot starve the others. */
export function perUserLimiter(ctx: AppContext) {
  return rateLimit({
    windowMs: 60_000,
    limit: ctx.config.VOICE_RATE_LIMIT_PER_MIN,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => req.actor?.userId ?? 'anonymous',
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment.' },
      });
    },
  });
}

/**
 * POST /api/voice/transcribe: speech to text for audio the device could not (or should
 * not) recognise itself. Routing decides the model; only server-side models run here.
 * Audio is processed in memory and never stored or logged.
 *
 * A policy outcome with no server model is a normal 200, not an error: the reply says
 * whether the device should use its own engine or fall back to tap and text input.
 */
export function voiceRouter(ctx: AppContext): Router {
  const r = Router();

  r.post(
    '/voice/transcribe',
    perUserLimiter(ctx),
    express.json({ limit: VOICE_BODY_LIMIT }),
    async (req, res) => {
      const actor = actorOf(req);
      const body = parse(TranscribeBody, req.body);
      const wav = Buffer.from(body.audio, 'base64');
      const check = inspectWav(wav, MAX_AUDIO_SECONDS);
      if (!check.ok) throw badRequest(check.reason);

      const route = await resolveRoute(ctx, {
        capability: 'stt',
        intent: body.intent,
        language: body.language,
        network: body.network,
        ...(body.previousConfidence !== undefined
          ? { previousConfidence: body.previousConfidence }
          : {}),
        userId: actor.userId,
      });
      const result = await executeChain(
        ctx,
        route,
        async (entry, c) => {
          const adapter = ctx.ai.stt[entry.adapter];
          if (!adapter) throw new Error('no adapter');
          const out = await adapter.transcribe(
            {
              audioBase64: body.audio,
              seconds: check.info.seconds,
              language: body.language,
              hints: body.hints,
            },
            c,
          );
          return {
            value: out,
            audioSeconds: check.info.seconds,
            ...(out.tokens !== undefined ? { tokens: out.tokens } : {}),
          };
        },
        (entry) => ctx.ai.stt[entry.adapter] !== undefined,
      );
      await recordAttempts(ctx, route.decisionId, result.attempts);

      if (result.ok) {
        res.json({
          text: result.value.text,
          confidence: result.value.confidence ?? null,
          language: result.value.language ?? body.language,
          modelId: result.modelId,
          decisionId: route.decisionId,
          reason: route.decision.reason,
          attempts: result.attempts,
        });
        return;
      }
      // The device-tier models in the chain are the client's to run.
      const deviceModels = [route.decision.primary, ...route.decision.fallbacks].filter(
        (id): id is string =>
          id !== null && route.registry.find((m) => m.id === id)?.runsOn === 'device',
      );
      res.json({
        text: null,
        fallback: deviceModels.length > 0 ? 'device' : 'tap_input',
        deviceModels,
        decisionId: route.decisionId,
        reason: route.decision.reason,
        attempts: result.attempts,
      });
    },
  );

  return r;
}
