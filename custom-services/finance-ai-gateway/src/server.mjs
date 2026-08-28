import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';

import { SYSTEM_PROMPT } from './prompt.mjs';
import { chat, DEFAULT_MODEL } from './providers/opencodeGo.mjs';

const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_BODY_BYTES = 1024 * 1024;

function intEnv(name, fallback) {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Sliding window per caller, kept in memory. The map belongs to the server
 * instance, not the module, so two servers in one process (tests) never share
 * a window.
 */
function rateLimit(hits, key, limit, now) {
  const window = (hits.get(key) ?? []).filter(ts => now - ts < RATE_WINDOW_MS);

  if (window.length >= limit) {
    hits.set(key, window);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((RATE_WINDOW_MS - (now - window[0])) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }

  window.push(now);
  hits.set(key, window);
  return { allowed: true };
}

/** Constant-time token comparison; unequal lengths fail before comparing. */
function tokenMatches(provided, expected) {
  if (!expected || typeof provided !== 'string') {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isConversation(value) {
  return (
    Array.isArray(value) &&
    value.every(
      m =>
        isPlainObject(m) &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string',
    )
  );
}

async function readBody(req) {
  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('body too large');
      error.code = 'body_too_large';
      throw error;
    }
    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString('utf8');
}

export function createServer() {
  const hits = new Map();

  return createHttpServer(async (req, res) => {
    const requestId = randomUUID();
    const startedAt = Date.now();
    const route = `${req.method} ${(req.url ?? '/').split('?')[0]}`;

    let logged = false;
    const send = (status, payload, extra = {}, headers = {}) => {
      const body = JSON.stringify({ ...payload, requestId });
      res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        ...headers,
      });
      res.end(body);

      if (!logged) {
        logged = true;
        // Never log the prompt, the context, the answer, notes, payees or any
        // monetary value. Sizes and token counts only.
        console.log(
          JSON.stringify({
            ts: new Date().toISOString(),
            requestId,
            route,
            status,
            ms: Date.now() - startedAt,
            model: extra.model ?? null,
            inputTokens: extra.inputTokens ?? null,
            outputTokens: extra.outputTokens ?? null,
            err: payload.error ?? null,
            ...(process.env.AI_DEBUG_CONTEXT === 'true' &&
            extra.contextBytes != null
              ? { contextBytes: extra.contextBytes }
              : {}),
          }),
        );
      }
    };

    const url = (req.url ?? '/').split('?')[0];

    if (req.method === 'GET' && url === '/health') {
      // Never authenticated: this is the container healthcheck.
      send(200, {
        status: 'ok',
        provider: process.env.AI_PROVIDER || 'opencode-go',
        model: process.env.AI_MODEL || DEFAULT_MODEL,
      });
      return;
    }

    if (req.method !== 'POST' || url !== '/v1/chat') {
      send(404, { error: 'not_found' });
      return;
    }

    if (
      !tokenMatches(req.headers['x-family-token'], process.env.AI_GATEWAY_TOKEN)
    ) {
      send(401, { error: 'unauthorized' });
      return;
    }

    const rateKey =
      req.headers['x-family-token'] ?? req.socket.remoteAddress ?? 'unknown';
    const limit = intEnv('AI_GATEWAY_RATE_LIMIT', 30);
    const { allowed, retryAfterSeconds } = rateLimit(
      hits,
      rateKey,
      limit,
      Date.now(),
    );
    if (!allowed) {
      send(
        429,
        { error: 'rate_limited', retryAfterSeconds },
        {},
        { 'retry-after': String(retryAfterSeconds) },
      );
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(await readBody(req));
    } catch (error) {
      if (error.code === 'body_too_large') {
        send(413, { error: 'context_too_large' });
        req.destroy();
      } else {
        send(400, { error: 'invalid_request' });
      }
      return;
    }

    if (!isPlainObject(parsed)) {
      send(400, { error: 'invalid_request' });
      return;
    }

    const { message } = parsed;
    const context = parsed.context ?? {};
    const conversation = parsed.conversation ?? [];

    if (
      typeof message !== 'string' ||
      message.trim() === '' ||
      !isPlainObject(context) ||
      !isConversation(conversation)
    ) {
      send(400, { error: 'invalid_request' });
      return;
    }

    const serializedContext = JSON.stringify(context);
    const contextBytes = serializedContext.length;
    if (contextBytes > intEnv('AI_MAX_CONTEXT_BYTES', 32768)) {
      send(413, { error: 'context_too_large' }, { contextBytes });
      return;
    }

    if (!process.env.OPENCODE_GO_API_KEY) {
      send(503, { error: 'provider_unconfigured' }, { contextBytes });
      return;
    }

    const controller = new AbortController();
    const timeoutMs = intEnv('AI_REQUEST_TIMEOUT_MS', 45000);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      // Answer immediately instead of waiting for the provider to unwind.
      send(504, { error: 'timeout' }, { contextBytes });
    }, timeoutMs);

    try {
      const result = await chat({
        systemPrompt: SYSTEM_PROMPT,
        conversation,
        userContent: `${message}\n\n<contexto>${serializedContext}</contexto>`,
        signal: controller.signal,
      });

      if (timedOut) {
        return;
      }
      clearTimeout(timer);

      send(
        200,
        {
          answer: result.answer,
          model: result.model,
          usage: result.usage,
        },
        {
          model: result.model,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          contextBytes,
        },
      );
    } catch (error) {
      if (timedOut) {
        return;
      }
      clearTimeout(timer);
      send(
        502,
        { error: 'provider_error', status: error.status ?? 502 },
        { contextBytes },
      );
    }
  });
}

const isMain =
  process.argv[1] && import.meta.url === `file://${process.argv[1]}`;

if (isMain) {
  const port = intEnv('AI_GATEWAY_PORT', 3100);
  createServer().listen(port, () => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        event: 'listening',
        port,
        provider: process.env.AI_PROVIDER || 'opencode-go',
        model: process.env.AI_MODEL || DEFAULT_MODEL,
      }),
    );
  });
}
