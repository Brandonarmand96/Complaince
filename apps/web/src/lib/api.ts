import type { ApiErrorResponse } from '@complyos/contracts';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string[]>, public requestId?: string) { super(message); this.name = 'ApiError'; }
}
export interface ApiOptions extends RequestInit { timeout?: number; as?: 'json' | 'file' }
export interface ApiFile { blob: Blob; filename: string }

/** Where the API lives, for links people can open. */
export function apiBase() {
  const value = import.meta.env.VITE_API_URL || 'http://127.0.0.1:4000';
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new ApiError(0, 'CONFIGURATION_ERROR', 'The API address is invalid.');
  return url.toString().replace(/\/$/, '');
}
function isErrorResponse(value: unknown): value is ApiErrorResponse {
  const error = (value as ApiErrorResponse | null)?.error;
  return typeof error?.code === 'string' && typeof error.message === 'string';
}
function filenameOf(response: Response) {
  const sent = response.headers.get('X-File-Name');
  if (sent) return decodeURIComponent(sent);
  const header = response.headers.get('Content-Disposition') ?? '', encoded = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  return encoded ? decodeURIComponent(encoded) : header.match(/filename="?([^";]+)"?/i)?.[1] ?? 'download';
}

/** One request to the API. Failures always arrive as an ApiError with a sentence that can be shown. */
export async function apiFetch<T>(path: string, { timeout = 20_000, as = 'json', ...options }: ApiOptions = {}): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  try {
    const headers = new Headers(options.headers);
    if (typeof options.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const response = await fetch(apiBase() + path, { credentials: 'include', ...options, headers, signal: controller.signal });
    if (response.ok && as === 'file') return { blob: await response.blob(), filename: filenameOf(response) } as T;
    const body: unknown = response.status === 204 ? undefined : await response.json().catch(() => null);
    if (!response.ok) {
      if (isErrorResponse(body)) throw new ApiError(response.status, body.error.code, body.error.message, body.error.fields, body.requestId);
      throw new ApiError(response.status, 'HTTP_ERROR', response.status === 503 ? 'A required service is not running right now. Try again in a moment.' : 'The request failed. Please try again.');
    }
    if (body === null) throw new ApiError(response.status, 'INVALID_RESPONSE', 'The server sent an answer that could not be read.');
    return body as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (options.signal?.aborted) throw error;
    if (timedOut) throw new ApiError(0, 'TIMEOUT', 'This is taking too long. Please try again.');
    throw new ApiError(0, 'NETWORK_ERROR', 'ComplyOS cannot be reached. Check your connection and try again.');
  } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
}
