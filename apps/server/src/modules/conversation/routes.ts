import { Router } from 'express';
import { z } from 'zod';
import { NetworkQuality, RoutingIntent } from '@asha/domain';
import { ConversationRequest, ConversationResponse, dangerFor, rulesTurn } from '@asha/voice-core';
import type { AppContext } from '../../context';
import { parse } from '../../errors';
import { actorOf } from '../../middleware/core';
import { executeChain, recordAttempts, resolveRoute } from '../ai/orchestrator';
import { perUserLimiter } from '../voice/routes';

const TurnBody = z.object({
  request: ConversationRequest,
  intent: RoutingIntent.default('visit'),
  network: NetworkQuality.default('good'),
  previousConfidence: z.number().min(0).max(1).optional(),
});

/**
 * POST /api/conversation/turn: what did she say, and what do we ask next.
 *
 * Routing picks the model (default: the keyless rules engine; Claude when a key is set
 * and the preset and district allow it). Model output is validated; anything invalid
 * falls back to the rules engine, so a turn always gets an answer. Danger signs are then
 * computed here, from the merged fields, by fixed rules: never by the model.
 */
export function conversationRouter(ctx: AppContext): Router {
  const r = Router();

  r.post('/conversation/turn', perUserLimiter(ctx), async (req, res) => {
    const actor = actorOf(req);
    const body = parse(TurnBody, req.body);
    const route = await resolveRoute(ctx, {
      capability: 'conversation',
      intent: body.intent,
      language: body.request.language,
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
        const adapter = ctx.ai.conversation[entry.adapter];
        if (!adapter) throw new Error('no adapter');
        const out = await adapter.turn(body.request, c);
        // Re-validate here as well: an adapter bug must not leak malformed data to the client.
        const valid = ConversationResponse.parse(out.response);
        return { value: valid, ...(out.tokens !== undefined ? { tokens: out.tokens } : {}) };
      },
      (entry) => ctx.ai.conversation[entry.adapter] !== undefined,
    );
    await recordAttempts(ctx, route.decisionId, result.attempts);

    // The chain normally ends in the rules engine; if every model failed, run it directly.
    const response = result.ok ? result.value : rulesTurn(body.request);
    res.json({
      response,
      danger: dangerFor(body.request, response),
      modelId: result.ok ? result.modelId : 'conv-rules',
      source: result.ok ? 'model' : 'rules-fallback',
      decisionId: route.decisionId,
      reason: route.decision.reason,
      attempts: result.attempts,
    });
  });

  return r;
}
