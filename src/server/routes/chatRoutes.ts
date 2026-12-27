import { Router } from 'express';
import { z } from 'zod';
import { runGenieAgent, type AgentSessionState } from '../agent/genieAgent.js';
import { getDb } from '../db/database.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { viewCart } from '../services/commerceService.js';

export const chatRouter = Router();

chatRouter.use(requireAuth);

// Per-user in-memory conversation state keyed by `${userId}:${sessionId}`
const chatSessions = new Map<string, AgentSessionState>();

const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  session_id: z.string().min(1).max(100).optional(),
  stream: z.boolean().optional(),
});

chatRouter.post('/', async (req: AuthenticatedRequest, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat payload.', details: parsed.error.flatten() });
    return;
  }

  const user = req.user!;
  const sessionKey = `${user.id}:${parsed.data.session_id || 'default'}`;
  const state = chatSessions.get(sessionKey) || { history: [] };

  if (parsed.data.stream) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const response = await runGenieAgent(user, parsed.data.message, state, (evt) => {
        sendEvent(evt.type, evt.data);
      });
      chatSessions.set(sessionKey, response.state);
      const cart = viewCart(getDb(), user);
      sendEvent('cart_update', { cart });
      sendEvent('done', {
        reply: response.reply,
        tool_calls: response.tool_calls,
        mode: response.mode,
        provider: response.provider,
        last_order_id: response.state.lastOrderId,
      });
      res.end();
    } catch (err) {
      sendEvent('error', { error: err instanceof Error ? err.message : 'Agent error' });
      res.end();
    }
    return;
  }

  try {
    const response = await runGenieAgent(user, parsed.data.message, state);
    chatSessions.set(sessionKey, response.state);
    const cart = viewCart(getDb(), user);
    res.json({
      reply: response.reply,
      tool_calls: response.tool_calls,
      mode: response.mode,
      provider: response.provider,
      cart,
      last_order_id: response.state.lastOrderId,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Agent error' });
  }
});

chatRouter.post('/reset', (req: AuthenticatedRequest, res) => {
  const sessionId = typeof req.body?.session_id === 'string' ? req.body.session_id : 'default';
  const sessionKey = `${req.user!.id}:${sessionId}`;
  chatSessions.delete(sessionKey);
  res.json({ ok: true });
});
