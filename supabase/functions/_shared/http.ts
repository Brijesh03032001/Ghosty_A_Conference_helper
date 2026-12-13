// Shared HTTP helpers for Ghosty's Edge Functions.

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

/** An error that is safe to show to the app, with the HTTP status to use. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return json({ error: { code: error.code, message: error.message } }, error.status);
  }
  console.error('[ghosty] unexpected error', error);
  return json({ error: { code: 'internal', message: 'Something went wrong on the server.' } }, 500);
}

/** Read a JSON body, rejecting anything larger than maxBytes. */
export async function readJson<T>(request: Request, maxBytes: number): Promise<T> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) {
    throw new HttpError(413, 'too_large', 'Request is too large.');
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    throw new HttpError(413, 'too_large', 'Request is too large.');
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'bad_json', 'Request body must be JSON.');
  }
}

/** Wrap a handler with CORS preflight, method checks and error handling. */
export function serve(handler: (request: Request) => Promise<Response>) {
  Deno.serve(async (request) => {
    if (request.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
    }
    if (request.method !== 'POST') {
      return json({ error: { code: 'method_not_allowed', message: 'Use POST.' } }, 405);
    }
    try {
      return await handler(request);
    } catch (error) {
      return errorResponse(error);
    }
  });
}
