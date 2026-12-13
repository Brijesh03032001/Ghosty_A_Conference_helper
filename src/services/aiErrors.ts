/** Errors from Ghosty's AI functions; kept apart from ai.ts so they load without the network client. */

export class AIError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

/** Errors worth retrying later (no connection, timeouts, a busy or failing service). */
export function isRetryable(error: unknown) {
  return (
    error instanceof AIError &&
    ['offline', 'timeout', 'provider_unreachable', 'rate_limit', 'service_unavailable', 'provider_error', 'server'].includes(
      error.code
    )
  );
}
