import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth, useMe } from '@/lib/auth';
import { complain, useGet } from '@/lib/data';
import { setDateFormat } from '@/lib/words';
import { Icon, Mark, type IconName } from './icons';
import { Button, ErrorBoundary, Failed, Head, P, Waiting } from './kit';

export type Crumb = [label: string, to?: string];
interface Counts { work: number; approvals: number; unread: number }
type NavItem = { label: string; to: string; icon: IconName; count?: number };

function useNavigation(): Array<{ title?: string; items: NavItem[] }> {
  const { staff, can } = useAuth(), counts = useGet<Counts>('workspace/counts', { every: 60_000 }).data;
  const works = staff || can('workspace:read');
  if (!works) return [{ items: [...(can('vendor_portal:access') ? [{ label: 'Requests', to: '/vendor-portal', icon: 'assessment' as const }] : []), ...(can('auditor_portal:access') ? [{ label: 'Shared audits', to: '/external-auditor', icon: 'audit' as const }] : [])] }, { items: [{ label: 'Settings', to: '/settings', icon: 'settings' }] }];
  const top: NavItem[] = [{ label: 'Home', to: '/dashboard', icon: 'home' }, { label: 'My work', to: '/my-work', icon: 'work', count: counts?.work }, ...(staff ? [{ label: 'Approvals', to: '/approvals', icon: 'check' as const, count: counts?.approvals }] : []), { label: 'Calendar', to: '/calendar', icon: 'cal' }];
  if (!staff) return [{ items: top }, { title: 'For you', items: [{ label: 'My compliance', to: '/my-compliance', icon: 'assessment' }, { label: 'My evidence', to: '/evidence', icon: 'file' }, { label: 'My tasks', to: '/tasks', icon: 'task' }, { label: 'Policies', to: '/policy-library', icon: 'policy' }] }, { items: [{ label: 'Settings', to: '/settings', icon: 'settings' }] }];
  return [
    { items: top },
    { title: 'Comply', items: [{ label: 'Programs', to: '/programs', icon: 'program' }, { label: 'Frameworks', to: '/frameworks', icon: 'framework' }, { label: 'Controls', to: '/controls', icon: 'control' }, { label: 'Assessments', to: '/assessments', icon: 'assessment' }, { label: 'Evidence', to: '/evidence', icon: 'file' }, { label: 'Policies', to: '/policies', icon: 'policy' }] },
    { title: 'Manage risk', items: [{ label: 'Risks', to: '/risks', icon: 'risk' }, { label: 'Vendors', to: '/vendors', icon: 'vendor' }, { label: 'Assets', to: '/assets', icon: 'asset' }] },
    { title: 'Assure and fix', items: [{ label: 'Audits', to: '/audits', icon: 'audit' }, { label: 'Findings', to: '/findings', icon: 'finding' }, { label: 'Corrective actions', to: '/capas', icon: 'capa' }, { label: 'Tasks', to: '/tasks', icon: 'task' }] },
    { items: [{ label: 'Reports and data', to: '/reports', icon: 'report' }, { label: 'My compliance', to: '/my-compliance', icon: 'policy' }, { label: 'Settings', to: '/settings', icon: 'settings' }] },
  ];
}
/** Pages that live under another menu entry. */
const HOME_OF: Array<[prefix: string, entry: string]> = [['/framework-migrations', '/frameworks'], ['/assessment-templates', '/assessments'], ['/policy-library', '/policies'], ['/policy-versions', '/policies'], ['/risk-acceptances', '/approvals'], ['/vendor-', '/vendors'], ['/imports', '/reports'], ['/exports', '/reports'], ['/platform', '/settings'], ['/employee-reports', '/my-compliance'], ['/history/Risk', '/risks']];
function Menu({ onPick }: { onPick?(): void }) {
  const groups = useNavigation(), { pathname } = useLocation(), known = groups.flatMap(group => group.items.map(item => item.to)), direct = known.filter(to => pathname === to || pathname.startsWith(`${to}/`)).sort((a, b) => b.length - a.length)[0], current = direct ?? HOME_OF.find(([prefix, entry]) => pathname.startsWith(prefix) && known.includes(entry))?.[1];
  return <nav aria-label="Main">{groups.map((group, index) => <div className="nav-group" key={group.title ?? index}>{group.title ? <span>{group.title}</span> : null}{group.items.map(item => <NavLink key={item.to} to={item.to} className="nav-link" aria-current={item.to === current ? 'page' : undefined} onClick={onPick}><Icon name={item.icon} />{item.label}{item.count ? <b aria-label={`${item.count} waiting`}>{item.count > 99 ? '99+' : item.count}</b> : null}</NavLink>)}</div>)}</nav>;
}
export function OrganizationSwitch() {
  const { switchOrganization } = useAuth(), user = useMe(), navigate = useNavigate(), [busy, setBusy] = useState(false), active = user.memberships.filter(membership => membership.status === 'ACTIVE');
  if (active.length < 2) return <div className="org" style={{ display: 'flex', alignItems: 'center' }}>{active[0]?.organizationName ?? 'No organization'}</div>;
  return <select className="org" aria-label="Organization" disabled={busy} value={user.activeOrganizationId ?? ''} onChange={event => { setBusy(true); switchOrganization(event.target.value).then(() => navigate('/dashboard')).catch(complain).finally(() => setBusy(false)); }}>{user.activeOrganizationId ? null : <option value="">Choose an organization</option>}{active.map(membership => <option key={membership.organizationId} value={membership.organizationId}>{membership.organizationName}</option>)}</select>;
}
function SignOut() { const { signOut } = useAuth(), navigate = useNavigate(); return <button type="button" className="nav-link" style={{ background: 'none', border: 0, width: '100%' }} onClick={() => void signOut().then(() => navigate('/login'))}><Icon name="right" />Sign out</button>; }

/** Lets signed-in people in, and sends the rest where they can fix the problem. */
export function Shell() {
  const { user, loading, unreachable, signOut } = useAuth(), location = useLocation(), menu = useRef<HTMLDetailsElement>(null);
  if (loading) return <Waiting />;
  if (unreachable) return <main className="page"><Failed error={new Error(unreachable)} retry={() => window.location.reload()} /></main>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  setDateFormat(user.dateFormat);
  if (user.mfaRequired && !user.mfaEnabled && location.pathname !== '/settings/mfa') return <Navigate to="/settings/mfa" replace />;
  if (user.organizationDisabled && !location.pathname.startsWith('/settings') && !location.pathname.startsWith('/platform')) return <main className="page"><Head title="This organization is switched off" sub="Platform staff have paused it. Nothing was deleted. Contact them to have it switched on again." /><div className="row"><Button onClick={() => void signOut()}>Sign out</Button></div></main>;
  if (!user.activeOrganizationId && !location.pathname.startsWith('/settings') && !location.pathname.startsWith('/platform')) return <Navigate to="/settings/organizations" replace />;
  const close = () => { if (menu.current) menu.current.open = false; };
  return <div className="shell"><a className="skip" href="#main">Skip to the page</a>
    <div className="mob"><details ref={menu}><summary><span className="row"><Mark size={22} />ComplyOS</span><span className="row" style={{ fontSize: 15, fontWeight: 600 }}><Icon name="menu" />Menu</span></summary><div className="col" style={{ paddingBottom: 14 }}><OrganizationSwitch /><Menu onPick={close} /><SignOut /></div></details></div>
    <aside className="side"><Link className="brand" to="/dashboard" style={{ padding: '0 8px' }}><Mark />ComplyOS</Link><OrganizationSwitch /><Menu /><div style={{ marginTop: 'auto' }}><SignOut /></div></aside>
    <div className="body"><ErrorBoundary at={location.pathname}><Suspense fallback={<Waiting />}><Outlet /></Suspense></ErrorBoundary></div>
  </div>;
}
export function useTitle(title: string) { useEffect(() => { document.title = `${title} - ComplyOS`; }, [title]); }

/** Every signed-in page: where you are, search, notifications, your name, then the page. */
export function Page({ title, crumbs = [], children }: { title: string; crumbs?: Crumb[]; children: ReactNode }) {
  const user = useMe(), { staff } = useAuth(), { pathname } = useLocation(), unread = useGet<Counts>('workspace/counts').data?.unread ?? 0, main = useRef<HTMLElement>(null), trail: Crumb[] = [...crumbs, [title]];
  useTitle(title);
  useEffect(() => { window.scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }, [pathname]);
  return <><header className="top"><nav className="crumbs" aria-label="Breadcrumb">{trail.map(([label, to], index) => <span key={index} className="row" style={{ gap: 6 }}>{index ? <Icon name="right" size={14} /> : null}{to && index < trail.length - 1 ? <Link to={to}>{label}</Link> : <span aria-current={index === trail.length - 1 ? 'page' : undefined}>{label}</span>}</span>)}</nav>
    <div className="top-actions">{staff ? <Link to="/search"><Icon name="search" /><span className="wide">Search</span></Link> : null}<Link to="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}><Icon name="bell" size={20} />{unread ? <span className="dot" /> : null}</Link><Link to="/settings/profile"><span className="who"><i aria-hidden="true">{(user.displayName ?? user.email).split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}</i><span className="wide">{user.displayName ?? user.email}</span></span></Link></div></header>
    <main className="page" id="main" ref={main} tabIndex={-1}>{children}</main></>;
}
export function NotFound() { return <Page title="Page not found"><Head title="We can’t find that page" sub="It may have moved, or you may not have access to it. Ask the person who sent the link, or search for the record." /><div className="row"><Link className="btn pri" to="/dashboard">Go to Home</Link><Link className="btn sec" to="/search"><Icon name="search" />Search records</Link></div></Page>; }
export const NotForYou = ({ title }: { title: string }) => <Page title={title}><Head title={title} /><P>Your role does not include this page. Ask an organization owner if you need it.</P></Page>;
