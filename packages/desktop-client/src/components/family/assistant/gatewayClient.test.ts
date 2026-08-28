import { vi } from 'vitest';

import { GatewayError, getHealth, postChat } from './gatewayClient';

const BODY = { message: 'resumo', context: {}, conversation: [] };
const originalFetch = globalThis.fetch;

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GatewayError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a GatewayError');
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('postChat', () => {
  test('sends the token header to the relative /custom-api path', async () => {
    let seenUrl: string | undefined;
    let seenInit: RequestInit | undefined;
    globalThis.fetch = vi.fn(async (url: string, init: RequestInit) => {
      seenUrl = url;
      seenInit = init;
      return jsonResponse(200, {
        answer: 'ok',
        model: 'glm-5.3-flash',
        usage: { inputTokens: 1, outputTokens: 2 },
        requestId: 'r1',
      });
    }) as unknown as typeof fetch;

    const result = await postChat(BODY, { token: 'secret' });

    expect(seenUrl).toBe('/custom-api/v1/chat');
    expect(
      (seenInit?.headers as Record<string, string>)['x-family-token'],
    ).toBe('secret');
    expect(result.answer).toBe('ok');
  });

  test.each([
    [401, 'unauthorized'],
    [413, 'context_too_large'],
    [502, 'provider_error'],
    [503, 'provider_unconfigured'],
    [504, 'timeout'],
  ])('maps a gateway %i to code %s', async (status, code) => {
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(status, { error: code, requestId: 'r1' }),
    ) as unknown as typeof fetch;

    expect((await codeOf(postChat(BODY, { token: 't' }))).code).toBe(code);
  });

  test('carries retryAfterSeconds through a 429', async () => {
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(429, {
        error: 'rate_limited',
        retryAfterSeconds: 42,
        requestId: 'r1',
      }),
    ) as unknown as typeof fetch;

    const error = await codeOf(postChat(BODY, { token: 't' }));
    expect(error.code).toBe('rate_limited');
    expect(error.retryAfterSeconds).toBe(42);
  });

  test('a non-JSON 5xx is offline, not provider_error', async () => {
    // What a reverse proxy returns when the gateway container is down.
    globalThis.fetch = vi.fn(
      async () => new Response('<html>502 Bad Gateway</html>', { status: 502 }),
    ) as unknown as typeof fetch;

    expect((await codeOf(postChat(BODY, { token: 't' }))).code).toBe('offline');
  });

  test('a network failure is offline', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    expect((await codeOf(postChat(BODY, { token: 't' }))).code).toBe('offline');
  });

  test('an abort propagates as AbortError, not as a GatewayError', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;

    await expect(postChat(BODY, { token: 't' })).rejects.toThrowError(
      /aborted/,
    );
  });
});

describe('getHealth', () => {
  test('returns the gateway status', async () => {
    globalThis.fetch = vi.fn(async (url: string) => {
      expect(url).toBe('/custom-api/health');
      return jsonResponse(200, {
        status: 'ok',
        provider: 'opencode-go',
        model: 'glm-5.3-flash',
      });
    }) as unknown as typeof fetch;

    expect((await getHealth()).status).toBe('ok');
  });

  test('an unreachable gateway is offline', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    expect((await codeOf(getHealth())).code).toBe('offline');
  });
});
