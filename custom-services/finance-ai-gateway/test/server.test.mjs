import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

import { createServer } from '../src/server.mjs';

const ENV_KEYS = [
  'AI_PROVIDER',
  'AI_MODEL',
  'AI_PROTOCOL',
  'OPENCODE_GO_API_KEY',
  'AI_GATEWAY_TOKEN',
  'AI_GATEWAY_RATE_LIMIT',
  'AI_REQUEST_TIMEOUT_MS',
  'AI_MAX_CONTEXT_BYTES',
  'AI_DEBUG_CONTEXT',
];

const originalEnv = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));
const originalFetch = globalThis.fetch;

beforeEach(() => {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  globalThis.fetch = originalFetch;
});

after(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  globalThis.fetch = originalFetch;
});

/** Boots a server on an ephemeral port and tears it down after `fn`. */
async function withServer(fn) {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  // The gateway itself calls `fetch`; capture the real one so the test client
  // is never affected by a stub installed for the provider.
  const clientFetch = originalFetch;
  const request = (path, init) => clientFetch(`${base}${path}`, init);

  try {
    return await fn({ request, base });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

function chatBody(context = {}) {
  return JSON.stringify({ message: 'resumo', context, conversation: [] });
}

function post(request, { token = 'dev', body = chatBody() } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token !== null) {
    headers['x-family-token'] = token;
  }
  return request('/v1/chat', { method: 'POST', headers, body });
}

function okChatStub() {
  return async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: 'Fato: gastaram menos.' } }],
        usage: { prompt_tokens: 123, completion_tokens: 45 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
}

void test('GET /health needs no token', async () => {
  process.env.AI_MODEL = 'glm-5.3-flash';
  await withServer(async ({ request }) => {
    const res = await request('/health');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.provider, 'opencode-go');
    assert.equal(body.model, 'glm-5.3-flash');
    assert.ok(body.requestId);
  });
});

void test('a missing or wrong token is rejected with 401', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  await withServer(async ({ request }) => {
    assert.equal((await post(request, { token: null })).status, 401);
    assert.equal((await post(request, { token: 'wrong' })).status, 401);
    // Different length must fail too, without throwing in timingSafeEqual.
    assert.equal((await post(request, { token: 'de' })).status, 401);
  });
});

void test('an unset gateway token rejects every request', async () => {
  process.env.OPENCODE_GO_API_KEY = 'key';
  await withServer(async ({ request }) => {
    assert.equal((await post(request, { token: 'anything' })).status, 401);
  });
});

void test('a missing provider key answers 503 provider_unconfigured', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  await withServer(async ({ request }) => {
    const res = await post(request);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'provider_unconfigured');
  });
});

void test('a context above the byte limit answers 413', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  process.env.AI_MAX_CONTEXT_BYTES = '100';
  await withServer(async ({ request }) => {
    const res = await post(request, {
      body: chatBody({ padding: 'x'.repeat(500) }),
    });
    assert.equal(res.status, 413);
    assert.equal((await res.json()).error, 'context_too_large');
  });
});

void test('the request past the hourly limit answers 429 with retryAfterSeconds', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  process.env.AI_GATEWAY_RATE_LIMIT = '30';
  globalThis.fetch = okChatStub();

  await withServer(async ({ request }) => {
    for (let i = 0; i < 30; i += 1) {
      assert.equal((await post(request)).status, 200, `request ${i + 1}`);
    }
    const res = await post(request);
    assert.equal(res.status, 429);
    const body = await res.json();
    assert.equal(body.error, 'rate_limited');
    assert.equal(typeof body.retryAfterSeconds, 'number');
    assert.ok(body.retryAfterSeconds >= 1);
    assert.ok(res.headers.get('retry-after'));
  });
});

void test('a provider that never answers times out with 504', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  process.env.AI_REQUEST_TIMEOUT_MS = '50';
  globalThis.fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError')),
      );
    });

  await withServer(async ({ request }) => {
    const res = await post(request);
    assert.equal(res.status, 504);
    assert.equal((await res.json()).error, 'timeout');
  });
});

void test('a provider 500 answers 502 provider_error', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  globalThis.fetch = async () => new Response('boom', { status: 500 });

  await withServer(async ({ request }) => {
    const res = await post(request);
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.error, 'provider_error');
    assert.equal(body.status, 500);
  });
});

void test('an empty provider answer answers 502 provider_error', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ choices: [{ message: { content: '  ' } }] }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );

  await withServer(async ({ request }) => {
    const res = await post(request);
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'provider_error');
  });
});

void test('the happy path returns answer, model and usage', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  process.env.AI_MODEL = 'glm-5.3-flash';

  let sentAuth;
  let sentBody;
  globalThis.fetch = async (url, init) => {
    sentAuth = init.headers.authorization;
    sentBody = JSON.parse(init.body);
    assert.equal(url, 'https://opencode.ai/zen/go/v1/chat/completions');
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: 'Fato: gastaram menos.' } }],
        usage: { prompt_tokens: 123, completion_tokens: 45 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  await withServer(async ({ request }) => {
    const res = await post(request, {
      body: JSON.stringify({
        message: 'resumo',
        context: { currency: 'BRL' },
        conversation: [{ role: 'user', content: 'oi' }],
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.answer, 'Fato: gastaram menos.');
    assert.equal(body.model, 'glm-5.3-flash');
    assert.deepEqual(body.usage, { inputTokens: 123, outputTokens: 45 });
    assert.ok(body.requestId);

    assert.equal(sentAuth, 'Bearer key');
    assert.equal(sentBody.messages[0].role, 'system');
    assert.equal(sentBody.messages[1].content, 'oi');
    assert.match(
      sentBody.messages[2].content,
      /<contexto>{"currency":"BRL"}<\/contexto>$/,
    );
  });
});

void test('anthropic-messages sends the system prompt outside the message list', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';
  process.env.AI_PROTOCOL = 'anthropic-messages';

  let sentUrl;
  let sentBody;
  let sentVersion;
  globalThis.fetch = async (url, init) => {
    sentUrl = url;
    sentVersion = init.headers['anthropic-version'];
    sentBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        content: [{ text: 'Fato: ok.' }],
        usage: { input_tokens: 10, output_tokens: 20 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  await withServer(async ({ request }) => {
    const res = await post(request);
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).usage, {
      inputTokens: 10,
      outputTokens: 20,
    });
    assert.equal(sentUrl, 'https://opencode.ai/zen/go/v1/messages');
    assert.equal(sentVersion, '2023-06-01');
    assert.ok(sentBody.system.length > 0);
    assert.ok(sentBody.messages.every(m => m.role !== 'system'));
  });
});

void test('malformed and invalid bodies answer 400', async () => {
  process.env.AI_GATEWAY_TOKEN = 'dev';
  process.env.OPENCODE_GO_API_KEY = 'key';

  await withServer(async ({ request }) => {
    assert.equal((await post(request, { body: '{not json' })).status, 400);
    assert.equal(
      (await post(request, { body: JSON.stringify({ message: '' }) })).status,
      400,
    );
    assert.equal(
      (
        await post(request, {
          body: JSON.stringify({ message: 'oi', context: [] }),
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await post(request, {
          body: JSON.stringify({
            message: 'oi',
            conversation: [{ role: 'system', content: 'x' }],
          }),
        })
      ).status,
      400,
    );
  });
});

void test('an unknown route answers 404', async () => {
  await withServer(async ({ request }) => {
    const res = await request('/nope');
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error, 'not_found');
  });
});
