export const DEFAULT_MODEL = 'glm-5.3-flash';
export const DEFAULT_PROTOCOL = 'openai-chat';

const MAX_TOKENS = 900;
const TEMPERATURE = 0.2;

const ENDPOINTS = {
  'openai-chat': 'https://opencode.ai/zen/go/v1/chat/completions',
  'openai-responses': 'https://opencode.ai/zen/go/v1/responses',
  'anthropic-messages': 'https://opencode.ai/zen/go/v1/messages',
};

function providerError(status, message) {
  const error = new Error(message);
  error.code = 'provider_error';
  error.status = status;
  return error;
}

function buildRequest({
  protocol,
  model,
  systemPrompt,
  conversation,
  userContent,
}) {
  const messages = [
    ...conversation.map(m => ({ role: m.role, content: m.content })),
    { role: 'user', content: userContent },
  ];

  if (protocol === 'anthropic-messages') {
    // Anthropic keeps the system prompt out of the message list.
    return {
      body: {
        model,
        system: systemPrompt,
        messages,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
      },
      headers: { 'anthropic-version': '2023-06-01' },
    };
  }

  return {
    body: {
      model,
      messages: [{ role: 'system', content: systemPrompt }, ...messages],
      max_tokens: MAX_TOKENS,
      temperature: TEMPERATURE,
    },
    headers: {},
  };
}

function readAnswer(protocol, payload) {
  switch (protocol) {
    case 'openai-chat':
      return payload?.choices?.[0]?.message?.content;
    case 'openai-responses':
      return payload?.output_text ?? payload?.output?.[0]?.content?.[0]?.text;
    case 'anthropic-messages':
      return payload?.content?.[0]?.text;
    default:
      return undefined;
  }
}

function readUsage(protocol, payload) {
  const usage = payload?.usage ?? {};
  if (protocol === 'openai-chat') {
    return {
      inputTokens: usage.prompt_tokens ?? 0,
      outputTokens: usage.completion_tokens ?? 0,
    };
  }
  return {
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
  };
}

/**
 * Single call to the OpenCode Go gateway. Env is read at call time so the
 * process can be reconfigured (and tests can drive each protocol) without a
 * restart. The API key never leaves this function.
 */
export async function chat({
  systemPrompt,
  conversation,
  userContent,
  signal,
}) {
  const model = process.env.AI_MODEL || DEFAULT_MODEL;
  const protocol = process.env.AI_PROTOCOL || DEFAULT_PROTOCOL;
  const url = ENDPOINTS[protocol];

  if (!url) {
    throw providerError(500, `unknown AI_PROTOCOL: ${protocol}`);
  }

  const { body, headers } = buildRequest({
    protocol,
    model,
    systemPrompt,
    conversation,
    userContent,
  });

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.OPENCODE_GO_API_KEY}`,
      ...headers,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    throw providerError(
      response.status,
      `provider responded ${response.status}`,
    );
  }

  const payload = await response.json();
  const answer = readAnswer(protocol, payload);

  if (typeof answer !== 'string' || answer.trim() === '') {
    throw providerError(502, 'provider returned an empty answer');
  }

  return { answer, model, usage: readUsage(protocol, payload) };
}
