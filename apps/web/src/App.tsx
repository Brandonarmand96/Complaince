import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useParams, type RouteObject } from 'react-router-dom';
import { ErrorBoundary, Toasts, Waiting } from '@/components/kit';
import { NotForYou, NotFound, Shell } from '@/components/shell';
import { useAuth } from '@/lib/auth';

/** Loads a file of screens the first time one of them is opened. */
function from<M extends Record<string, unknown>>(load: () => Promise<M>) {
  return (name: keyof M & string) => lazy(async () => ({ default: (await load())[name] as ComponentType<Record<string, string>> }));
}
const home = from(() => import('@/screens/home')), comply = from(() => import('@/screens/comply')), evidence = from(() => import('@/screens/evidence')), assess = from(() => import('@/screens/assess')), policies = from(() => import('@/screens/policies')), risks = from(() => import('@/screens/risks')), vendors = from(() => import('@/screens/vendors')), assets = from(() => import('@/screens/assets')), audits = from(() => import('@/screens/audits')), fixes = from(() => import('@/screens/fixes')), tasks = from(() => import('@/screens/tasks')), data = from(() => import('@/screens/data')), history = from(() => import('@/screens/history')), organization = from(() => import('@/screens/organization')), people = from(() => import('@/screens/people')), automation = from(() => import('@/screens/automation')), account = from(() => import('@/screens/account')), platform = from(() => import('@/screens/platform')), open = from(() => import('@/screens/public'));

type Rule = 'any' | 'staff' | 'people' | string[];
/** The API decides what each person may do. This only keeps pages that cannot work for them out of the way. */
function Guard({ rule, title, children }: { rule: Rule; title: string; children: ReactNode }) {
  const { can, staff } = useAuth(), allowed = rule === 'any' || (rule === 'staff' ? staff : rule === 'people' ? staff || can('workspace:read') : can(...rule));
  return allowed ? <>{children}</> : <NotForYou title={title} />;
}
const page = (path: string, Screen: ComponentType<Record<string, string>>, rule: Rule = 'staff', props: Record<string, string> = {}, title = 'Not available'): RouteObject => ({ path, element: <Guard rule={rule} title={title}><Screen key={path} {...props} /></Guard> });
/** Old addresses in bookmarks and emails keep working. */
function Moved({ to }: { to: string }) { const params = useParams(); return <Navigate to={to.replace(/:(\w+)/g, (_, key: string) => encodeURIComponent(params[key] ?? '')) + window.location.search} replace />; }
const moved = (path: string, to: string): RouteObject => ({ path, element: <Moved to={to} /> });
/** People without access to the general settings start at their own profile. */
function SettingsStart() { const { can, user } = useAuth(), General = SCREENS.general; return can('organization:manage') && user?.activeOrganizationId && !user.organizationDisabled ? <General /> : <Navigate to="/settings/profile" replace />; }
/** Vendors and outside auditors have one page of their own. */
function Start() { const { can, staff } = useAuth(), Home = SCREENS.home; return staff || can('workspace:read') ? <Home /> : <Navigate to={can('vendor_portal:access') ? '/vendor-portal' : can('auditor_portal:access') ? '/external-auditor' : '/settings/profile'} replace />; }
const SCREENS = { general: organization('GeneralSettings'), home: home('Home') };
const OWNER = ['organization:manage'], PEOPLE_ADMIN = ['users:manage'], AUDITOR = ['auditor_portal:access'];
const crud = (path: string, list: ComponentType<Record<string, string>>, form: ComponentType<Record<string, string>>, detail: ComponentType<Record<string, string>>) => [page(path, list), page(`${path}/new`, form), page(`${path}/:id`, detail), page(`${path}/:id/edit`, form)];
const units = ['business-units', 'departments', 'locations'].flatMap(kind => [page(`settings/${kind}`, organization('Units'), 'staff', { kind }), page(`settings/${kind}/new`, organization('UnitForm'), OWNER, { kind }), page(`settings/${kind}/:id`, organization('UnitDetail'), 'staff', { kind }), page(`settings/${kind}/:id/edit`, organization('UnitForm'), OWNER, { kind }), moved(kind, `/settings/${kind}`), moved(`${kind}/new`, `/settings/${kind}/new`), moved(`${kind}/:id`, `/settings/${kind}/:id`), moved(`${kind}/:id/edit`, `/settings/${kind}/:id/edit`)]);

const inside: RouteObject[] = [
  { path: 'dashboard', element: <Start /> },
  page('my-work', home('MyWork'), 'people'), page('approvals', home('Approvals'), 'people'), page('calendar', home('Calendar'), 'people'), page('notifications', home('Notifications'), 'any'), page('search', home('Search')), page('my-compliance', home('MyCompliance'), 'people'), page('employee-reports', home('EmployeeReports'), 'people'), page('policy-library', home('PolicyLibrary'), 'people'),
  ...crud('programs', comply('Programs'), comply('ProgramForm'), comply('ProgramDetail')), ...crud('frameworks', comply('Frameworks'), comply('FrameworkForm'), comply('FrameworkDetail')), page('framework-migrations', comply('FrameworkMigration')),
  ...crud('controls', comply('Controls'), comply('ControlForm'), comply('ControlDetail')), page('controls/:id/mappings', comply('ControlDetail')),
  page('evidence', evidence('EvidenceList'), 'people'), page('evidence/requests', evidence('EvidenceRequests'), 'people'), page('evidence/new', evidence('EvidenceForm'), 'people'), page('evidence/:id', evidence('EvidenceDetail'), 'people'), page('evidence/:id/edit', evidence('EvidenceForm'), 'people'),
  page('assessments', assess('Assessments'), 'people'), page('assessments/new', assess('AssessmentForm')), page('assessments/:id', assess('AssessmentDetail'), 'people'), page('assessment-templates', assess('AssessmentTemplates')),
  ...crud('policies', policies('Policies'), policies('PolicyForm'), policies('PolicyDetail')), page('policies/:id/content', policies('PolicyContent')), page('policies/:id/review', policies('PolicyReview')), page('policy-versions/:id', policies('PolicyRead'), 'people'),
  ...crud('risks', risks('Risks'), risks('RiskForm'), risks('RiskDetail')), page('risk-acceptances/:id', risks('RiskAcceptance'), 'people'), page('settings/risk-scale', organization('RiskScale')),
  ...crud('vendors', vendors('Vendors'), vendors('VendorForm'), vendors('VendorDetail')), page('vendor-questionnaires', vendors('VendorQuestionnaires')), page('vendor-assessments/:id/review', vendors('VendorReview')), page('vendor-assessments/:id', vendors('VendorAnswers'), 'any'), page('vendor-portal', vendors('VendorPortal'), 'any'),
  ...crud('assets', assets('Assets'), assets('AssetForm'), assets('AssetDetail')),
  ...crud('audits', audits('Audits'), audits('AuditForm'), audits('AuditDetail')), page('audits/:id/workspace', audits('AuditWorkspace')), page('audits/:id/tests/:testId', audits('AuditTest')), page('external-auditor', audits('ExternalAuditor'), AUDITOR),
  ...crud('findings', fixes('Findings'), fixes('FindingForm'), fixes('FindingDetail')), page('capas', fixes('Capas')), page('capas/new', fixes('CapaForm')), page('capas/:id', fixes('CapaDetail')),
  page('tasks', tasks('Tasks'), 'people'), page('tasks/new', tasks('TaskForm')), page('tasks/:id', tasks('TaskDetail'), 'people'), page('tasks/:id/edit', tasks('TaskForm')),
  page('reports', data('Reports')), page('imports', data('Imports')), page('exports', data('Exports')), page('history/:type/:id', history('History')),
  { path: 'settings', element: <SettingsStart /> }, page('settings/organizations', organization('Organizations'), 'any'), page('settings/organizations/new', organization('OrganizationForm'), OWNER), page('settings/organizations/:id', organization('OrganizationDetail'), 'any'), page('settings/organizations/:id/edit', organization('OrganizationForm'), OWNER), ...units,
  page('settings/users', people('Users'), PEOPLE_ADMIN), page('settings/users/invite', people('InviteUser'), PEOPLE_ADMIN), page('settings/roles', people('Roles'), OWNER), page('settings/training', home('TrainingAssignments')), page('settings/support', people('SupportAccess'), OWNER), page('settings/audit-log', people('AuditLog'), OWNER),
  page('settings/workflows', automation('Workflows'), OWNER), page('settings/integrations', automation('Integrations')), page('settings/checks', automation('AutomatedChecks')),
  page('settings/profile', account('Profile'), 'any'), page('settings/mfa', account('TwoStep'), 'any'), page('settings/devices', account('Devices'), 'any'), page('settings/notifications', account('NotificationSettings'), 'any'),
  page('platform', platform('PlatformOrganizations'), 'any'), page('platform/health', platform('PlatformHealth'), OWNER),
  moved('audit-tests/:id', '/audits'), moved('compliance-calendar', '/calendar'), moved('role-dashboards', '/dashboard'), moved('platform/organizations', '/platform'), moved('settings/sessions', '/settings/devices'), moved('settings/sso', '/settings'), moved('profile', '/settings/profile'), moved('automated-checks', '/settings/checks'), moved('users', '/settings/users'), moved('users/invite', '/settings/users/invite'), moved('organizations', '/settings/organizations'), moved('organizations/new', '/settings/organizations/new'), moved('organizations/:id', '/settings/organizations/:id'), moved('organizations/:id/edit', '/settings/organizations/:id/edit'), moved('versions/:type/:id', '/history/:type/:id'), moved('policy-versions/:id/read', '/policy-versions/:id'), moved('my/compliance', '/my-compliance'), moved('vendor-portal/assessments/:id', '/vendor-assessments/:id'), moved('vendor-questionnaire-templates/new', '/vendor-questionnaires'), moved('vendor-questionnaire-templates/:id', '/vendor-questionnaires'),
  { path: '*', element: <NotFound /> },
];
const Public = open('PublicLayout');
const show = (path: string, name: Parameters<typeof open>[0]): RouteObject => { const Screen = open(name); return { path, element: <Screen /> }; };

const router = createBrowserRouter([{ element: <Root />, children: [
  { element: <Public />, children: [show('/', 'Landing'), show('pricing', 'Pricing'), show('documentation', 'Documentation'), show('documentation/:slug', 'Guide')] },
  show('login', 'Login'), show('mfa-challenge', 'MfaChallenge'), show('register', 'Register'), show('verify-email', 'VerifyEmail'), show('forgot-password', 'ForgotPassword'), show('reset-password', 'ResetPassword'), show('accept-invitation', 'AcceptInvitation'),
  { element: <Shell />, children: inside },
] }]);
function Root() { return <Suspense fallback={<Waiting />}><Outlet /></Suspense>; }
export function App() { return <><ErrorBoundary><RouterProvider router={router} /></ErrorBoundary><Toasts /></>; }
