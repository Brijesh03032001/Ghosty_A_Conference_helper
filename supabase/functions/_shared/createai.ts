// Client for ASU CreateAI (https://docs.aiml.asu.edu/).
//
// Behaviour confirmed against the live API, which differs from parts of the
// docs:
// - The model's answer is the string at top-level `response`.
// - `model_params.system_prompt` is ignored, so the system text is sent as the
//   start of `query`.
// - Whisper reads `query` as its prompt, and instruction text there leaks into
//   the transcript, so transcription sends only a short context hint.
// - Embeddings come back as `response: number[][]` (one vector per input).
// - Vision (`endpoint: "vision"`) takes the image as a base64 data URI in
//   `image_file` and answers like a text query.
// - Failures come back as HTTP 500 with an `error_type` (e.g. "rate_limit").

import { HttpError } from './http.ts';

const DEFAULT_QUERY_URL = 'https://api-main.aiml.asu.edu/query';
const TRANSCRIBE_HINT = 'Conference networking voice memo.';
const TRANSIENT_ERRORS = new Set(['rate_limit', 'service_unavailable', 'provider_error', 'timeout']);
/** Inputs per embeddings request. */
const EMBED_BATCH = 32;
const EMBED_CONCURRENCY = 4;
export const EMBEDDING_DIMENSIONS = 1536;

interface CreateAIResponse {
  response?: unknown;
  message?: string;
  error_type?: string;
  metadata?: {
    model_details?: { inference_provider?: string; inference_model?: string };
    usage_metric?: { total_token_cost?: number; cost_per_month_percent_used?: number };
  };
}

export type CallKind = 'text' | 'vision' | 'embed' | 'audio';

/** One finished CreateAI call, for cost and latency tracking. */
export interface UsageRecord {
  kind: CallKind;
  model: string;
  cost: number | null;
  ms: number;
}

let usageListener: ((usage: UsageRecord) => void) | null = null;

/** Observe every successful call (used by the eval suite to total cost and latency). */
export function onUsage(listener: ((usage: UsageRecord) => void) | null) {
  usageListener = listener;
}

function env(name: string): string {
  return (Deno.env.get(name) ?? '').trim();
}

function accessToken(): string {
  const token = env('CREATEAI_ACCESS_TOKEN');
  if (!token) {
    throw new HttpError(500, 'config', 'CREATEAI_ACCESS_TOKEN is not set on the server.');
  }
  return token;
}

function queryUrl(): string {
  return env('CREATEAI_QUERY_URL') || DEFAULT_QUERY_URL;
}

function embeddingsUrl(): string {
  return env('CREATEAI_EMBEDDINGS_URL') || queryUrl().replace(/\/query\/?$/, '/embeddings');
}

async function postOnce(
  url: string,
  body: Record<string, unknown>,
  timeoutMs: number,
  kind: CallKind
): Promise<CreateAIResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    throw new HttpError(504, aborted ? 'timeout' : 'provider_unreachable', aborted
      ? 'CreateAI took too long to answer.'
      : 'Could not reach CreateAI.');
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let data: CreateAIResponse = {};
  try {
    data = JSON.parse(text) as CreateAIResponse;
  } catch {
    // fall through with empty data
  }

  if (!response.ok || data.error_type) {
    const errorType = data.error_type ?? `http_${response.status}`;
    console.error('[createai] error', errorType, data.message ?? text.slice(0, 300));
    throw new HttpError(errorType === 'rate_limit' ? 429 : 502, errorType, describeError(errorType));
  }

  const usage = data.metadata?.usage_metric;
  const details = data.metadata?.model_details;
  const model =
    details?.inference_model
      ? `${details.inference_provider ?? '?'}/${details.inference_model}`
      : typeof body.embeddings_model === 'string'
        ? `${body.embeddings_provider ?? '?'}/${body.embeddings_model}`
        : '?';
  const ms = Date.now() - started;
  console.log(
    `[createai] ${kind} ${model} ms=${ms} cost=$${usage?.total_token_cost ?? '?'} month=${usage?.cost_per_month_percent_used ?? '?'}%`
  );
  usageListener?.({ kind, model, cost: typeof usage?.total_token_cost === 'number' ? usage.total_token_cost : null, ms });
  return data;
}

function describeError(errorType: string): string {
  switch (errorType) {
    case 'rate_limit':
      return 'The AI budget or rate limit for this CreateAI project was reached. Try again later.';
    case 'context_limit':
      return 'That was too much text for the AI model.';
    case 'invalid_token':
    case 'expired_token':
    case 'missing_token':
      return 'The server’s CreateAI token is missing or expired.';
    default:
      return 'The AI service failed to answer. Try again.';
  }
}

/** POST to CreateAI, retrying transient failures with backoff. */
async function post(
  url: string,
  body: Record<string, unknown>,
  timeoutMs: number,
  kind: CallKind,
  attempts = 3
): Promise<CreateAIResponse> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await postOnce(url, body, timeoutMs, kind);
    } catch (error) {
      lastError = error;
      const transient = error instanceof HttpError && (TRANSIENT_ERRORS.has(error.code) || error.code.startsWith('http_5'));
      if (!transient || attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, 600 * 2 ** (attempt - 1)));
    }
  }
  throw lastError;
}

function answerText(data: CreateAIResponse): string {
  if (typeof data.response !== 'string') {
    throw new HttpError(502, 'empty_response', 'CreateAI returned no answer.');
  }
  return data.response;
}

function modelOverride(): Record<string, unknown> {
  const provider = env('CREATEAI_MODEL_PROVIDER');
  const name = env('CREATEAI_MODEL_NAME');
  return provider && name
    ? { request_source: 'override_params', model_provider: provider, model_name: name }
    : {};
}

/** Ask the project's text model. Returns the raw answer text. */
export async function complete(system: string, prompt: string): Promise<string> {
  return answerText(await post(queryUrl(), { query: `${system}\n\n${prompt}`, ...modelOverride() }, 60_000, 'text'));
}

/** Ask the text model for JSON and parse it, retrying once if the output isn't valid JSON. */
export async function completeJson<T>(system: string, prompt: string): Promise<T> {
  const instructions = `${system}\n\nRespond with a single valid JSON value only. No markdown fences, no commentary.`;
  let answer = await complete(instructions, prompt);
  try {
    return parseJson<T>(answer);
  } catch {
    answer = await complete(instructions, `${prompt}\n\nYour previous answer was not valid JSON. Return only the JSON.`);
    return parseJson<T>(answer);
  }
}

/**
 * Ask a vision model about one image and parse its JSON answer.
 * `imageDataUri` is a `data:image/...;base64,...` URI.
 */
export async function visionJson<T>(instructions: string, imageDataUri: string): Promise<T> {
  const data = await post(
    queryUrl(),
    {
      endpoint: 'vision',
      action: 'query',
      request_source: 'override_params',
      // Claude Haiku 5.5 read every field of the card eval right, fastest and
      // cheapest of the models tried (evals/results/cards.md).
      model_provider: env('CREATEAI_VISION_PROVIDER') || 'aws',
      model_name: env('CREATEAI_VISION_MODEL') || 'claude5_5_haiku',
      query: `${instructions}\n\nRespond with a single valid JSON value only. No markdown fences, no commentary.`,
      image_file: imageDataUri,
      response_format: { type: 'json' }
    },
    60_000,
    'vision'
  );
  return parseJson<T>(answerText(data));
}

/** Embed texts for semantic search. Returns one vector per input, in order. */
export async function embed(texts: string[]): Promise<number[][]> {
  const batches: string[][] = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH) {
    batches.push(texts.slice(start, start + EMBED_BATCH));
  }
  const results: number[][][] = new Array(batches.length);
  let next = 0;
  // A few batches at a time, so a first search over many contacts stays quick.
  const workers = Array.from({ length: Math.min(EMBED_CONCURRENCY, batches.length) }, async () => {
    while (next < batches.length) {
      const index = next++;
      results[index] = await embedBatch(batches[index]!);
    }
  });
  await Promise.all(workers);
  return results.flat();
}

async function embedBatch(batch: string[]): Promise<number[][]> {
  const data = await post(
    embeddingsUrl(),
    {
      request_source: 'override_params',
      embeddings_provider: env('CREATEAI_EMBEDDINGS_PROVIDER') || 'openai',
      embeddings_model: env('CREATEAI_EMBEDDINGS_MODEL') || 'te3s',
      query: batch
    },
    60_000,
    'embed'
  );
  const response = data.response;
  const valid =
    Array.isArray(response) &&
    response.length === batch.length &&
    response.every(
      (vector) => Array.isArray(vector) && vector.length === EMBEDDING_DIMENSIONS && typeof vector[0] === 'number'
    );
  if (!valid) {
    throw new HttpError(502, 'bad_embeddings', 'The embeddings service returned an unexpected answer.');
  }
  return response as number[][];
}

/** Transcribe base64-encoded audio with Whisper through CreateAI. */
export async function transcribe(audioBase64: string): Promise<string> {
  const data = await post(
    queryUrl(),
    {
      endpoint: 'audio',
      action: 'query',
      request_source: 'override_params',
      model_provider: env('CREATEAI_TRANSCRIBE_PROVIDER') || 'openai',
      model_name: env('CREATEAI_TRANSCRIBE_MODEL') || 'whisper-1',
      query: TRANSCRIBE_HINT,
      audio_file: audioBase64
    },
    90_000,
    'audio'
  );
  return answerText(data).trim();
}

/** Pull the first JSON object or array out of model output. */
export function parseJson<T>(text: string): T {
  const cleaned = text.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.search(/[[{]/);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        // fall through
      }
    }
    throw new HttpError(502, 'bad_model_output', 'The AI answer could not be read. Try again.');
  }
}
