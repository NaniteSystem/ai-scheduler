import { isRetryable, MAX_ATTEMPTS, retryDelay } from '../domain/retry.ts';

// Online-only LLM transport. Talks to the auth proxy (VITE_AI_PROXY_URL).
// Throws AiOfflineError when there's no network, AiUnavailableError for any other failure.
export class AiOfflineError extends Error { constructor() { super('offline'); this.name = 'AiOfflineError'; } }
export class AiUnavailableError extends Error {
  /** Technical detail for the "show details" disclosure (L15). Never shown as
   *  the primary message: a status code is not an explanation. */
  readonly detail: string;
  constructor(m: string, detail?: string) {
    super(m);
    this.name = 'AiUnavailableError';
    this.detail = detail ?? m;
  }
}

export interface LlmRequest {
  system?: string;
  prompt: string;
  responseSchema?: Record<string, unknown>;
  temperature?: number;
}

const proxyBase = (): string => {
  const b = (import.meta as any).env?.VITE_AI_PROXY_URL as string | undefined;
  if (!b) throw new AiUnavailableError('proxy not configured');
  return b.replace(/\/$/, '');
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Send a request and parse the model's JSON output into T. */
export async function llmJson<T>(req: LlmRequest): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AiOfflineError();
  let res: Response | undefined;
  // L19: a proxy hiccup or a 503 is worth a second look; a rejected request is
  // not. The wait grows and carries jitter so simultaneous failures do not all
  // come back at the same instant.
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let status: number | undefined;
    try {
      const secret = (import.meta as any).env?.VITE_AI_PROXY_SECRET as string | undefined;
      res = await fetch(`${proxyBase()}/api/ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-app-secret': secret } : {}) },
        body: JSON.stringify(req),
      });
      if (res.ok) break;
      status = res.status;
    } catch {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AiOfflineError();
      res = undefined;
    }
    const lastAttempt = attempt === MAX_ATTEMPTS;
    if (lastAttempt || !isRetryable(status)) {
      if (status === undefined) throw new AiUnavailableError('network', `fetch failed after ${attempt} attempt(s)`);
      throw new AiUnavailableError(`proxy ${status}`, `HTTP ${status} after ${attempt} attempt(s)`);
    }
    await sleep(retryDelay(attempt));
  }
  if (!res || !res.ok) throw new AiUnavailableError('network', 'no response');
  let data: any;
  try { data = await res.json(); } catch { throw new AiUnavailableError('bad proxy json'); }
  if (!data || typeof data.text !== 'string') throw new AiUnavailableError('no completion');
  try { return JSON.parse(data.text) as T; }
  catch { throw new AiUnavailableError('model returned invalid json'); }
}
