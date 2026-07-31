/**
 * When to try a failed request again, and how long to wait (L19).
 *
 * Kept apart from the transport so the policy can be tested without a network:
 * getting this wrong is expensive in both directions — retrying a rejected
 * request hammers the proxy, and not retrying a blip fails a request that would
 * have worked on the second attempt.
 */

export const MAX_ATTEMPTS = 3;

/**
 * Is another attempt worth making?
 *
 * `status` is absent for a transport failure (the request never landed), which
 * is the most retryable case of all. A 4xx is the server saying the request
 * itself is wrong, so repeating it verbatim cannot help — except 429, which
 * means "not now" rather than "not ever", and 408, a timeout.
 */
export function isRetryable(status?: number): boolean {
  if (status === undefined) return true;
  if (status === 429 || status === 408) return true;
  return status >= 500 && status <= 599;
}

/**
 * Exponential backoff with jitter, in milliseconds.
 *
 * The jitter matters when several requests fail at once: without it they all
 * come back at exactly the same moment and recreate the pile-up that caused
 * the failure.
 */
export function retryDelay(attempt: number, base = 400, random: () => number = Math.random): number {
  const exponential = base * Math.pow(2, Math.max(0, attempt - 1));
  const capped = Math.min(exponential, 8000);
  return Math.round(capped * (0.75 + random() * 0.5));
}
