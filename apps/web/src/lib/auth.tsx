import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiFetch } from './api';
import { api, hasSession, onOtherTab, onSessionEnd, refreshSession, setSession, tellOtherTabs, type Session } from './session';

export interface Me {
  id: string; email: string; displayName: string | null; emailVerifiedAt: string | null; activeOrganizationId: string | null; membershipId: string | null;
  organizationDisabled: boolean; permissions: string[]; mfaRequired: boolean; mfaEnabled: boolean; platformAdministrator: boolean; dateFormat: string; timezone: string; sessionId: string;
  memberships: Array<{ id: string; organizationId: string; organizationName: string; status: string; roles: string[] }>;
}
type SignIn = Session | { mfaRequired: true; challengeToken: string };
export type SignInResult = 'in' | 'mfa';
interface AuthValue {
  user: Me | null; loading: boolean; unreachable: string | null;
  /** True when the person holds any of these permissions. The organization owner holds them all. */
  can(...permissions: string[]): boolean;
  staff: boolean;
  signIn(input: { email: string; password: string }, invitation?: string): Promise<SignInResult>;
  completeMfa(code: string): Promise<void>;
  register(input: { email: string; password: string; displayName: string; organizationName: string }): Promise<void>;
  acceptAsNew(input: { token: string; displayName: string; password: string }): Promise<void>;
  accept(token: string): Promise<void>;
  switchOrganization(organizationId: string): Promise<void>;
  signOut(): Promise<void>;
  reload(): Promise<void>;
}
export const STAFF = ['organization:manage', 'users:manage', 'compliance:manage', 'controls:manage', 'risks:manage', 'policies:approve', 'audits:manage', 'reports:read'];
const PENDING = 'complyos-mfa';
const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [user, setUser] = useState<Me | null>(null), [loading, setLoading] = useState(true), [unreachable, setUnreachable] = useState<string | null>(null);
  const reload = useCallback(async () => setUser(await api<Me>('/auth/me')), []);
  /** Nothing one person or organization loaded may stay on screen for the next. */
  const forget = useCallback(() => { setSession(null); setUser(null); client.clear(); }, [client]);
  const open = useCallback(async (session: Session) => { client.clear(); setSession(session); await reload(); }, [client, reload]);
  const start = useCallback(async () => {
    setLoading(true); setUnreachable(null);
    try { if (await refreshSession()) await reload(); }
    catch (error) { setUnreachable(error instanceof Error ? error.message : 'ComplyOS cannot be reached.'); }
    finally { setLoading(false); }
  }, [reload]);
  useEffect(() => { void start(); }, [start]);
  useEffect(() => {
    onSessionEnd(forget);
    const stop = onOtherTab(message => { if (message === 'signed-out') forget(); else if (hasSession()) window.location.assign('/dashboard'); });
    return () => { onSessionEnd(null); stop(); };
  }, [forget]);

  const value = useMemo<AuthValue>(() => {
    const can = (...permissions: string[]) => Boolean(user && (user.permissions.includes('organization:manage') || permissions.some(permission => user.permissions.includes(permission))));
    const accept = async (token: string) => { await api('/invitations/accept', { method: 'POST', body: JSON.stringify({ token }) }); client.clear(); await refreshSession(); await reload(); };
    return {
      user, loading, unreachable, can, staff: can(...STAFF), accept, reload,
      async signIn(input, invitation) {
        sessionStorage.removeItem(PENDING);
        const result = await apiFetch<SignIn>('/auth/login', { method: 'POST', body: JSON.stringify(input) });
        if ('mfaRequired' in result) { sessionStorage.setItem(PENDING, JSON.stringify({ challengeToken: result.challengeToken, invitation })); return 'mfa'; }
        await open(result);
        if (invitation) await accept(invitation);
        return 'in';
      },
      async completeMfa(code) {
        const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as { challengeToken: string; invitation?: string } | null;
        if (!pending) throw new Error('This sign-in has expired. Start again.');
        const session = await apiFetch<Session>('/auth/mfa/challenge', { method: 'POST', body: JSON.stringify({ challengeToken: pending.challengeToken, code }) });
        sessionStorage.removeItem(PENDING);
        await open(session);
        if (pending.invitation) await accept(pending.invitation);
      },
      async register(input) {
        await open(await apiFetch<Session>('/auth/register', { method: 'POST', body: JSON.stringify(input) }));
        await apiFetch('/auth/email-verification/request', { method: 'POST', body: JSON.stringify({ email: input.email }) }).catch(() => undefined);
      },
      async acceptAsNew(input) { await open(await apiFetch<Session>('/invitations/accept-new', { method: 'POST', body: JSON.stringify(input) })); },
      async switchOrganization(organizationId) {
        await open(await api<Session>('/auth/switch-organization', { method: 'POST', body: JSON.stringify({ organizationId }) }));
        tellOtherTabs('organization-changed');
      },
      async signOut() { await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined); forget(); tellOtherTabs('signed-out'); },
    };
  }, [user, loading, unreachable, client, open, reload, forget]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() { const value = useContext(AuthContext); if (!value) throw new Error('AuthProvider is missing.'); return value; }
/** For pages behind sign-in, where there is always a person. */
export function useMe() { const { user } = useAuth(); if (!user) throw new Error('This page needs a signed-in person.'); return user; }
