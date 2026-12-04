import { setTimeout as sleep } from 'node:timers/promises';

class NotionResponseError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | undefined, readonly retryAfter: string | null) {
    super(message);
  }
}

export async function fetchNotionAttempt(url: string, options: RequestInit) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  throw new NotionResponseError(data?.message || `Notion request failed (${response.status})`,
    response.status, data?.code, response.headers.get('retry-after'));
}

export async function retryNotionRequest<T>(
  request: () => Promise<T>, signal?: AbortSignal | null,
  wait = (ms: number) => sleep(ms, undefined, { signal: signal ?? undefined }),
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof NotionResponseError) || ![429, 529].includes(error.status) || attempt >= 2) throw error;
      const seconds = error.retryAfter == null ? NaN : Number(error.retryAfter);
      const delay = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000 * 2 ** attempt;
      // A long cooldown should fail this request, allowing a later ISR retry.
      if (delay > 30_000) throw error;
      await wait(delay + Math.floor(Math.random() * 250));
    }
  }
}

export function fetchNotionJson(url: string, options: RequestInit, wait?: (ms: number) => Promise<unknown>) {
  return retryNotionRequest(() => fetchNotionAttempt(url, options), options.signal, wait);
}
