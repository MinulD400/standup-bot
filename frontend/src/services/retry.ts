// A tunnel or weak network can leave a request unanswered for ever. Give up after a while and try again.
// Only use more than one try for requests that are safe to send twice.

const TEMPORARY = [408, 502, 503, 504];

export interface RetryOptions {
  tries?: number;
  timeoutMs?: number;
  alsoRetry?: number[];
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchRetry(url: string, init: RequestInit = {}, options: RetryOptions = {}): Promise<Response> {
  const { tries = 4, timeoutMs = 8000, alsoRetry = [] } = options;
  for (let attempt = 1; ; attempt += 1) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: abort.signal });
      if (attempt >= tries || !(TEMPORARY.includes(res.status) || alsoRetry.includes(res.status))) {
        // Read the body before the timer is cleared, so a stalled download also times out.
        const body = res.status === 204 ? null : await res.blob();
        return new Response(body, { status: res.status, headers: res.headers });
      }
    } catch (error) {
      if (attempt >= tries) {
        throw new Error(abort.signal.aborted ? 'The server did not answer in time.' : (error as Error).message);
      }
    } finally {
      clearTimeout(timer);
    }
    await pause(attempt * 1000);
  }
}
