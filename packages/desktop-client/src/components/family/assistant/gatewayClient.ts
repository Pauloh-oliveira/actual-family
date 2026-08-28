export type GatewayErrorCode =
  | 'unauthorized'
  | 'rate_limited'
  | 'timeout'
  | 'provider_unconfigured'
  | 'provider_error'
  | 'context_too_large'
  | 'invalid_request'
  | 'offline';

export class GatewayError extends Error {
  readonly code: GatewayErrorCode;
  readonly retryAfterSeconds?: number;

  constructor(code: GatewayErrorCode, retryAfterSeconds?: number) {
    super(code);
    this.name = 'GatewayError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type ChatRequest = {
  message: string;
  context: unknown;
  conversation: ChatMessage[];
};

export type ChatResponse = {
  answer: string;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
  requestId: string;
};

export type HealthResponse = {
  status: string;
  provider: string;
  model: string;
};

// Same relative prefix in development (Vite proxy) and production (reverse
// proxy). Nothing about the gateway's real host reaches the bundle.
const BASE = '/custom-api';

const CODE_BY_STATUS: Record<number, GatewayErrorCode> = {
  400: 'invalid_request',
  401: 'unauthorized',
  413: 'context_too_large',
  429: 'rate_limited',
  502: 'provider_error',
  503: 'provider_unconfigured',
  504: 'timeout',
};

async function readErrorCode(response: Response): Promise<GatewayError> {
  let retryAfterSeconds: number | undefined;
  let bodyCode: string | undefined;
  let isGatewayJson = false;

  try {
    const body = (await response.json()) as {
      error?: string;
      retryAfterSeconds?: number;
    };
    bodyCode = body.error;
    retryAfterSeconds = body.retryAfterSeconds;
    isGatewayJson = true;
  } catch {
    // Not JSON, so the gateway never answered — a reverse proxy did. Its
    // status code says nothing about the provider.
  }

  if (bodyCode) {
    return new GatewayError(bodyCode as GatewayErrorCode, retryAfterSeconds);
  }

  // Every gateway error carries an `error` field. A response without one is
  // an infrastructure failure: report it as `offline` rather than blaming the
  // AI provider for something it was never asked to do.
  if (!isGatewayJson && response.status >= 500) {
    return new GatewayError('offline');
  }

  return new GatewayError(
    CODE_BY_STATUS[response.status] ?? 'provider_error',
    retryAfterSeconds,
  );
}

export async function postChat(
  body: ChatRequest,
  { token, signal }: { token: string; signal?: AbortSignal },
): Promise<ChatResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/v1/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-family-token': token,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new GatewayError('offline');
  }

  if (!response.ok) {
    throw await readErrorCode(response);
  }

  return (await response.json()) as ChatResponse;
}

export async function getHealth({
  signal,
}: { signal?: AbortSignal } = {}): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/health`, { signal });
  } catch {
    throw new GatewayError('offline');
  }

  if (!response.ok) {
    throw await readErrorCode(response);
  }

  return (await response.json()) as HealthResponse;
}
