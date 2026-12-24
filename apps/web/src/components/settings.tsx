import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Page, type Crumb } from './shell';
import { useAuth } from '@/lib/auth';

const WIDE = window.matchMedia('(min-width: 821px)');
/** Every settings page: the list of settings beside the one that is open. Only pages the person may use are listed. */
export function Settings({ at, title, crumbs = [], children }: { at: string; title: string; crumbs?: Crumb[]; children: ReactNode }) {
  const { user, can, staff } = useAuth(), owner = can('organization:manage'), people = can('users:manage'), active = Boolean(user?.activeOrganizationId) && !user?.organizationDisabled;
  const [wide, setWide] = useState(WIDE.matches), [open, setOpen] = useState(false);
  useEffect(() => { const change = () => setWide(WIDE.matches); WIDE.addEventListener('change', change); return () => WIDE.removeEventListener('change', change); }, []);
  useEffect(() => setOpen(false), [at]);
  const groups: Array<[string, Array<[label: string, to: string, shown: boolean]>]> = [
    ['Organization', [['General', '/settings', owner && active], ['Business units', '/settings/business-units', staff && active], ['Departments', '/settings/departments', staff && active], ['Locations', '/settings/locations', staff && active], ['All organizations', '/settings/organizations', true]]],
    ['People and access', [['Users', '/settings/users', people && active], ['Roles', '/settings/roles', owner && active], ['Training', '/settings/training', staff && active], ['Support access', '/settings/support', owner && active], ['Audit log', '/settings/audit-log', owner && active]]],
    ['Automation', [['Workflows', '/settings/workflows', owner && active], ['Integrations', '/settings/integrations', staff && active], ['Automated checks', '/settings/checks', staff && active]]],
    ['Your account', [['Profile', '/settings/profile', true], ['Two-step sign-in', '/settings/mfa', true], ['Signed-in devices', '/settings/devices', true], ['Notifications', '/settings/notifications', active]]],
    ['Platform', [['Organizations', '/platform', Boolean(user?.platformAdministrator)], ['Health', '/platform/health', owner && active]]],
  ];
  return <Page title={title} crumbs={at === '/settings' ? [] : [['Settings', '/settings'], ...crumbs]}><div className="settings"><details className="setmenu" open={wide || open} onToggle={event => setOpen(event.currentTarget.open)}><summary>All settings</summary><nav className="setnav" aria-label="Settings">{groups.map(([name, list]) => { const shown = list.filter(item => item[2]); return shown.length ? <div key={name}><span>{name}</span>{shown.map(([label, to]) => <Link key={to} to={to} aria-current={to === at ? 'page' : undefined}>{label}</Link>)}</div> : null; })}</nav></details><div>{children}</div></div></Page>;
}
