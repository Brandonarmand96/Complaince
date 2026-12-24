import { ApiError, apiFetch, type ApiOptions } from './api';

/**
 * The access token lives in memory only. The refresh token is a cookie this code cannot read, and it changes on every
 * use, so two refreshes at once would sign the person out. One refresh runs at a time, across all tabs.
 */
export interface Session { accessToken: string; expiresIn: number }
type Message = 'signed-out' | 'organization-changed';
let token: string | null = null;
let refreshing: Promise<string | null> | null = null;
let onEnd: (() => void) | null = null;
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('complyos-session');

export const hasSession = () => token !== null;
export function setSession(session: { accessToken: string } | null) { token = session?.accessToken ?? null; }
export function onSessionEnd(handler: (() => void) | null) { onEnd = handler; }
export const tellOtherTabs = (message: Message) => channel?.postMessage(message);
export function onOtherTab(handler: (message: Message) => void) {
  const listen = (event: MessageEvent<Message>) => handler(event.data);
  channel?.addEventListener('message', listen);
  return () => channel?.removeEventListener('message', listen);
}
/** Returns the new token, or null when the person has to sign in again. A network failure is thrown instead. */
export function refreshSession(): Promise<string | null> {
  const request = async () => {
    try { setSession(await apiFetch<Session>('/auth/refresh', { method: 'POST' })); }
    catch (error) { if (!(error instanceof ApiError) || ![400, 401, 403].includes(error.status)) throw error; setSession(null); }
    return token;
  };
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  refreshing ??= Promise.resolve(locks ? locks.request('complyos-refresh', request) : request()).finally(() => { refreshing = null; });
  return refreshing;
}
/** A request as the signed-in person. An expired token is renewed once and the request is sent again. */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const url = path.startsWith('/') ? path : `/api/v1/${path}`;
  const send = () => { const headers = new Headers(options.headers); if (token) headers.set('Authorization', `Bearer ${token}`); return apiFetch<T>(url, { ...options, headers }); };
  const used = token;
  try { return await send(); }
  catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    if (token === used && !await refreshSession()) { onEnd?.(); throw new ApiError(401, 'SIGNED_OUT', 'You were signed out. Sign in again to continue.'); }
    return send();
  }
}
