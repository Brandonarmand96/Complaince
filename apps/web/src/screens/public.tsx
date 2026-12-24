import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FieldInput, blank, clean, missing, type Field, type Values } from '@/components/form';
import { Mark } from '@/components/icons';
import { Button, Go, Items, Name, Note, P, Panel, Table, Waiting } from '@/components/kit';
import { useTitle } from '@/components/shell';
import { apiBase, ApiError, apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { complain, say } from '@/lib/data';
import { GUIDES } from '@/lib/guides';

export function PublicLayout() {
  const { user } = useAuth(), { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return <div className="pub"><a className="skip" href="#main">Skip to the page</a><header className="pub-head"><div className="pub-in"><Link className="brand" to="/"><Mark />ComplyOS</Link><nav aria-label="Site"><Link to="/pricing">Pricing</Link><Link to="/documentation">Documentation</Link>{user ? <Go to="/dashboard" look="light">Open ComplyOS</Go> : <><Link to="/login">Sign in</Link><Go to="/register" look="light">Create workspace</Go></>}</nav></div></header><main id="main"><Outlet /></main><footer className="pub-foot"><div className="pub-in"><span>ComplyOS</span><Link to="/documentation">Documentation</Link></div></footer></div>;
}
const Band = ({ children, tint }: { children: ReactNode; tint?: boolean }) => <section style={tint ? { background: 'var(--zone)' } : undefined}><div className="pub-in">{children}</div></section>;
export function Landing() {
  useTitle('Prove a control once, use it everywhere');
  return <><Band><div style={{ display: 'flex', flexWrap: 'wrap', gap: '40px 60px', alignItems: 'center' }}><div className="col" style={{ flex: '1 1 min(100%, 400px)', gap: 22 }}><h1 className="display">Prove a control once. Use it everywhere.</h1><p className="p" style={{ fontSize: 19, maxWidth: '46ch' }}>ComplyOS connects each requirement to the control, evidence and audit result behind it, across every framework you follow.</p><div className="row"><Go to="/register" look="pri">Create workspace</Go><Go to="/documentation/install">Read the setup guide</Go></div></div>
    <div style={{ flex: '1 1 min(100%, 440px)' }}><svg viewBox="0 0 560 420" role="img" aria-label="Three requirements from different frameworks lead to one control, which leads to evidence and an audit test" style={{ width: '100%' }}><path d="M150 70h60l70 140M150 210h130M150 350h60l70-140M330 210h70l40-90M400 210l40 90" fill="none" stroke="#0a5fd0" strokeWidth="4" strokeLinejoin="round" />{([['ISO/IEC 27001', 'A.8.2', 70], ['GDPR', 'Article 32', 210], ['Your framework', 'SA-3.1', 350]] as const).map(([name, reference, y]) => <g key={name}><rect x="2" y={y - 34} width="150" height="68" rx="6" fill="#fff" stroke="#93a1b5" strokeWidth="1.5" /><text x="16" y={y - 6} fontSize="15" fill="#4b5a70">{name}</text><text x="16" y={y + 17} fontSize="18" fontWeight="700" fill="#14213d">{reference}</text></g>)}<rect x="236" y="158" width="122" height="104" rx="8" fill="#0b2e4f" /><text x="252" y="190" fontSize="15" fill="#cfe0f3">One control</text><text x="252" y="216" fontSize="22" fontWeight="800" fill="#fff">AC-02</text><text x="252" y="242" fontSize="15" fill="#cfe0f3">Access review</text>{([['Evidence', 'Q4 review', 116], ['Audit test', 'Effective', 304]] as const).map(([name, result, y]) => <g key={name}><rect x="418" y={y - 34} width="138" height="68" rx="6" fill="#eaf2fd" /><text x="432" y={y - 6} fontSize="15" fill="#4b5a70">{name}</text><text x="432" y={y + 17} fontSize="18" fontWeight="700" fill="#14213d">{result}</text></g>)}</svg></div></div></Band>
    <Band tint><div className="grid3">{[['Know what is missing', 'See which requirements have no working control, no evidence or an owner who is late.'], ['Keep the decision with the proof', 'Every approval, refusal and accepted risk stays next to the record it is about.'], ['Close the loop', 'A failed test becomes a finding, a corrective action and a check that the fix worked.']].map(([title, text]) => <div key={title} className="col tight" style={{ borderTop: '2px solid var(--ink)', paddingTop: 16 }}><h2 style={{ fontSize: 22 }}>{title}</h2><P>{text}</P></div>)}</div></Band></>;
}
const PLANS = [['Best for', 'Trying it on your computer', 'One organization', 'Several organizations'], ['All compliance modules', 'Yes', 'Yes', 'Yes'], ['Background jobs and private files', 'Yes', 'Yes', 'Yes'], ['Two-step sign-in and roles', 'Yes', 'Yes', 'Yes'], ['Seat and plan records', 'No', 'No', 'Yes'], ['Setup', 'Free, on your machine', 'You provide hosting and email', 'Agreed with you']];
export function Pricing() {
  useTitle('Pricing');
  return <Band><div className="col" style={{ gap: 36 }}><div className="col"><h1 className="title">Choose how you run it</h1><p className="p" style={{ fontSize: 18 }}>ComplyOS does not take payments here. Pick the setup that fits, and change it later.</p></div><Table rows={PLANS} id={row => row[0]} min={720} cols={[{ h: 'What you get', w: 34, cell: row => <Name>{row[0]}</Name> }, { h: 'Local evaluation', w: 22, cell: row => row[1] }, { h: 'Team deployment', w: 22, cell: row => row[2] }, { h: 'Enterprise', w: 22, cell: row => row[3] }]} /><div className="row"><Go to="/register" look="pri">Create workspace</Go><Go to="/documentation/install">Read the setup guide</Go></div></div></Band>;
}
export function Documentation() {
  const [text, setText] = useState(''), wanted = text.trim().toLowerCase(), groups = [...new Set(GUIDES.map(guide => guide.group))], found = GUIDES.filter(guide => !wanted || `${guide.title} ${guide.sub} ${guide.steps.join(' ')}`.toLowerCase().includes(wanted));
  useTitle('Documentation');
  return <Band><div className="col" style={{ gap: 32 }}><div className="col" style={{ gap: 18 }}><h1 className="title">Documentation</h1><div className="field" style={{ maxWidth: 520 }}><label htmlFor="docs-search">Search the documentation</label><input id="docs-search" className="input" type="search" value={text} onChange={event => setText(event.target.value)} /></div></div>{found.length ? <div className="grid3">{groups.map(group => ({ group, list: found.filter(guide => guide.group === group) })).filter(item => item.list.length).map(({ group, list }) => <Panel key={group} title={group}><Items list={list.map(guide => ({ key: guide.slug, title: guide.title, sub: guide.sub, to: `/documentation/${guide.slug}` }))} /></Panel>)}</div> : <P>Nothing matches “{text}”.</P>}<P>Building something? <a href={`${apiBase()}/api/docs`}>Read the API reference</a>.</P></div></Band>;
}
export function Guide() {
  const { slug } = useParams(), guide = GUIDES.find(item => item.slug === slug), rest = GUIDES.filter(item => item.group === guide?.group && item !== guide);
  useTitle(guide?.title ?? 'Documentation');
  if (!guide) return <Navigate to="/documentation" replace />;
  return <Band><div className="col" style={{ gap: 26, maxWidth: 720 }}><div className="col tight"><Link to="/documentation">Documentation</Link><h1 className="title">{guide.title}</h1><p className="p" style={{ fontSize: 18 }}>{guide.sub}</p></div><ol className="col" style={{ listStyle: 'decimal', margin: 0, paddingLeft: 24, gap: 14, fontSize: 17, lineHeight: 1.6 }}>{guide.steps.map(step => <li key={step}>{step.split('`').map((part, index) => index % 2 ? <code key={index}>{part}</code> : part)}</li>)}</ol>{guide.note ? <Note>{guide.note}</Note> : null}{rest.length ? <Panel title={`More in ${guide.group.toLowerCase()}`}><Items list={rest.map(item => ({ key: item.slug, title: item.title, to: `/documentation/${item.slug}` }))} /></Panel> : null}</div></Band>;
}
export function PublicNotFound() { useTitle('Page not found'); return <Band><div className="col"><h1 className="title">We can’t find that page</h1><P>It may have moved. Check the address, or start again from the beginning.</P><div className="row"><Go to="/" look="pri">Go to the start</Go><Go to="/documentation">Read the documentation</Go></div></div></Band>; }

/* Signing in */
const NODES = [[60, 60, 'Requirement'], [60, 180, 'Requirement'], [60, 300, 'Requirement'], [240, 165, 'Control'], [390, 150, 'Evidence'], [390, 270, 'Audit result']] as const;
function Auth({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  useTitle(title);
  return <div className="auth"><aside><Link className="brand" to="/"><Mark />ComplyOS</Link><svg className="wide" viewBox="0 0 480 360" aria-hidden="true" style={{ width: '100%', maxWidth: 560 }}><path d="M60 60h110l70 90h150M60 180h180M60 300h110l70-120M390 150v120" fill="none" stroke="#6fa8e6" strokeWidth="5" strokeLinejoin="round" />{NODES.map(([x, y, label]) => <g key={`${x}-${y}`}><circle cx={x} cy={y} r="13" fill="#fff" /><text x={label === 'Control' ? x + 6 : x - 14} y={label === 'Control' ? y + 46 : label === 'Evidence' ? y - 26 : y + 36} fill="#fff" fontSize="17">{label}</text></g>)}</svg><p className="wide">Every requirement, traced to its proof.</p></aside><main><div><div className="col tight"><h1>{title}</h1>{sub ? <P>{sub}</P> : null}</div>{children}</div></main></div>;
}
/** Like the forms inside the app, for people who are not signed in yet. */
function AuthForm({ fields, submit, act, check }: { fields: Field[]; submit: string; act(values: Values): Promise<void>; check?(values: Values): Record<string, string | undefined> }) {
  const [values, setValues] = useState<Values>(() => Object.fromEntries(fields.map(field => [field.name, blank(field)]))), [errors, setErrors] = useState<Record<string, string | undefined>>({}), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), form = useRef<HTMLFormElement>(null);
  const send = async () => {
    const found = { ...Object.fromEntries(fields.map(field => [field.name, missing(field, values)])), ...check?.(values) }; setErrors(found); setProblem('');
    if (Object.values(found).some(Boolean)) { setTimeout(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus(), 0); return; }
    setBusy(true);
    try { await act(clean(fields, values)); }
    catch (error) { const given = error instanceof ApiError ? error.fields ?? {} : {}, own = Object.fromEntries(Object.entries(given).filter(([key]) => fields.some(field => field.name === key)).map(([key, list]) => [key, list[0]])); setErrors(own); setProblem(Object.keys(own).length ? '' : error instanceof Error ? error.message : 'That did not work. Please try again.'); }
    finally { setBusy(false); }
  };
  return <form ref={form} noValidate className="col" style={{ gap: 18 }} onSubmit={event => { event.preventDefault(); void send(); }}>{fields.map(field => <FieldInput key={field.name} field={field} value={values[field.name]} error={errors[field.name]} onChange={value => { setValues(before => ({ ...before, [field.name]: value })); setErrors(before => ({ ...before, [field.name]: undefined })); }} />)}{problem ? <div role="alert"><Note kind="bad">{problem}</Note></div> : null}<Button type="submit" look="pri" busy={busy}>{submit}</Button></form>;
}
const EMAIL: Field = { name: 'email', label: 'Email', type: 'email', required: true, autoComplete: 'username' }, HINT = 'At least 12 characters. A short sentence works well.';
const newPassword = (name = 'password', label = 'Password'): Field => ({ name, label, type: 'password', required: true, hint: HINT, autoComplete: 'new-password' }), short = (value: unknown) => String(value ?? '').length < 12 ? 'Use at least 12 characters.' : undefined;
/** Only paths inside this app, so a link cannot send people somewhere else after they sign in. */
export const safeNext = (value: string | null) => value && /^\/(?![/\\])/.test(value) && !/^\/(login|register|mfa-challenge)\b/.test(value) ? value : '/dashboard';
/** The token leaves the address bar at once, so it does not stay in the browser history. */
function useToken() { const [params] = useSearchParams(), [token] = useState(() => params.get('token') ?? ''); useEffect(() => { if (token) window.history.replaceState(window.history.state, '', window.location.pathname); }, [token]); return token; }

export function Login() {
  const { user, loading, signIn } = useAuth(), [params] = useSearchParams(), next = safeNext(params.get('next')), navigate = useNavigate();
  if (loading) return <Waiting />;
  if (user) return <Navigate to={next} replace />;
  return <Auth title="Sign in"><AuthForm submit="Sign in" fields={[EMAIL, { name: 'password', label: 'Password', type: 'password', required: true, autoComplete: 'current-password' }]} act={async values => { if (await signIn({ email: String(values.email), password: String(values.password) }) === 'mfa') navigate(`/mfa-challenge?next=${encodeURIComponent(next)}`); }} /><div className="row"><Link to="/forgot-password">Forgot your password?</Link><Link to="/register">Create a workspace</Link></div></Auth>;
}
export function MfaChallenge() {
  const { user, completeMfa } = useAuth(), [params] = useSearchParams(), [recovery, setRecovery] = useState(false);
  if (user) return <Navigate to={safeNext(params.get('next'))} replace />;
  return <Auth title={recovery ? 'Use a recovery code' : 'Enter your code'} sub={recovery ? 'Type one of the codes you saved when you set up two-step sign-in. Each works once.' : 'Open your authenticator app and type the six digits for ComplyOS.'}><AuthForm key={String(recovery)} submit="Continue" fields={[{ name: 'code', label: recovery ? 'Recovery code' : 'Six-digit code', required: true, placeholder: recovery ? 'ABCDE-12345' : '000000', autoComplete: 'one-time-code' }]} check={values => { const code = String(values.code ?? '').replace(/\s/g, ''); return { code: (recovery ? /^[a-f0-9]{5}-?[a-f0-9]{5}$/i : /^\d{6}$/).test(code) ? undefined : recovery ? 'A recovery code has ten letters and digits.' : 'Enter the six digits.' }; }} act={values => completeMfa(String(values.code).replace(/\s/g, ''))} /><div className="row"><button type="button" className="link" onClick={() => setRecovery(!recovery)}>{recovery ? 'Use the app instead' : 'Use a recovery code instead'}</button><Link to="/login">Start again</Link></div></Auth>;
}
export function Register() {
  const { user, loading, register } = useAuth(), navigate = useNavigate(), sending = useRef(false);
  if (loading) return <Waiting />;
  if (user && !sending.current) return <Navigate to="/dashboard" replace />;
  return <Auth title="Create your workspace" sub="You will be its owner. You can invite others next."><AuthForm submit="Create workspace" check={values => ({ password: missing(newPassword(), values) ?? short(values.password) })} fields={[{ name: 'displayName', label: 'Your name', required: true, maxLength: 100, autoComplete: 'name' }, { name: 'organizationName', label: 'Organization', required: true, maxLength: 120, autoComplete: 'organization' }, { ...EMAIL, label: 'Work email' }, newPassword()]} act={async values => { sending.current = true; try { await register({ email: String(values.email), password: String(values.password), displayName: String(values.displayName), organizationName: String(values.organizationName) }); navigate('/verify-email', { replace: true }); } finally { sending.current = false; } }} /><P>Already have an account? <Link to="/login">Sign in</Link></P></Auth>;
}
export function VerifyEmail() {
  const token = useToken(), { user, loading, reload } = useAuth(), [state, setState] = useState<'working' | 'done' | string>('working'), started = useRef(false);
  useEffect(() => { if (!token || loading || started.current) return; started.current = true; apiFetch('/auth/email-verification/consume', { method: 'POST', body: JSON.stringify({ token }) }).then(() => { setState('done'); if (user) void reload(); }, error => setState(error instanceof Error ? error.message : 'This link does not work any more.')); }, [token, loading, user, reload]);
  if (token) return state === 'working' ? <Auth title="Checking your link"><Waiting>One moment…</Waiting></Auth> : state === 'done' ? <Auth title="Your email is confirmed"><Go to={user ? '/dashboard' : '/login'} look="pri">{user ? 'Open ComplyOS' : 'Sign in'}</Go></Auth> : <Auth title="This link does not work" sub={state}>{user ? <SendAgain email={user.email} /> : <Go to="/login" look="pri">Sign in to get a new link</Go>}</Auth>;
  if (loading) return <Waiting />;
  if (!user) return <Navigate to="/login" replace />;
  return user.emailVerifiedAt ? <Navigate to="/dashboard" replace /> : <Auth title="Check your email" sub={`We sent a link to ${user.email}. Open it to confirm the address is yours.`}><SendAgain email={user.email} /><P>Nothing yet? Look in your spam folder. You can start working in the meantime.</P><Go to="/dashboard">Go to ComplyOS</Go></Auth>;
}
function SendAgain({ email }: { email: string }) { const [busy, setBusy] = useState(false); return <Button busy={busy} onClick={() => { setBusy(true); apiFetch('/auth/email-verification/request', { method: 'POST', body: JSON.stringify({ email }) }).then(() => say('Link sent'), complain).finally(() => setBusy(false)); }}>Send it again</Button>; }
export function ForgotPassword() {
  const [sent, setSent] = useState('');
  return sent ? <Auth title="Check your email" sub={`If ${sent} has an account, a link to choose a new password is on its way.`}><P>Nothing yet? Look in your spam folder.</P><div className="row"><button type="button" className="link" onClick={() => setSent('')}>Use another address</button><Link to="/login">Back to sign in</Link></div></Auth>
    : <Auth title="Reset your password" sub="We will email you a link if the address has an account."><AuthForm submit="Send the link" fields={[EMAIL]} act={async values => { await apiFetch('/auth/password-reset/request', { method: 'POST', body: JSON.stringify(values) }); setSent(String(values.email)); }} /><div><Link to="/login">Back to sign in</Link></div></Auth>;
}
export function ResetPassword() {
  const token = useToken(), navigate = useNavigate();
  if (!token) return <Auth title="This link does not work" sub="It may be incomplete. Ask for a new one."><Go to="/forgot-password" look="pri">Get a new link</Go></Auth>;
  return <Auth title="Choose a new password" sub="You will be signed out on your other devices."><AuthForm submit="Save password" fields={[newPassword('password', 'New password'), { name: 'again', label: 'Type it again', type: 'password', required: true, autoComplete: 'new-password' }]} check={values => ({ password: short(values.password), again: values.again === values.password ? undefined : 'The two passwords are not the same.' })} act={async values => { await apiFetch('/auth/password-reset/complete', { method: 'POST', body: JSON.stringify({ token, password: values.password }) }); say('Password saved. Sign in with it now'); navigate('/login', { replace: true }); }} /><div><Link to="/forgot-password">Get a new link</Link></div></Auth>;
}
interface Invited { email: string; organizationName: string; accountExists: boolean }
export function AcceptInvitation() {
  const token = useToken(), { user, loading, signIn, acceptAsNew, accept, signOut } = useAuth(), navigate = useNavigate(), [invited, setInvited] = useState<Invited | null>(null), [problem, setProblem] = useState(token ? '' : 'The link is incomplete.'), [busy, setBusy] = useState(false);
  useEffect(() => { if (token) apiFetch<Invited>('/invitations/preview', { method: 'POST', body: JSON.stringify({ token }) }).then(setInvited, error => setProblem(error instanceof Error ? error.message : 'This invitation does not work any more.')); }, [token]);
  if (problem) return <Auth title="This invitation does not work" sub={problem}><P>Ask the person who invited you to send it again.</P><Go to={user ? '/dashboard' : '/login'}>{user ? 'Open ComplyOS' : 'Sign in'}</Go></Auth>;
  if (!invited || loading) return <Auth title="Opening your invitation"><Waiting>One moment…</Waiting></Auth>;
  const title = `Join ${invited.organizationName}`, done = () => navigate('/dashboard', { replace: true });
  if (user) return user.email.toLowerCase() === invited.email.toLowerCase() ? <Auth title={title} sub={`You are signed in as ${user.email}.`}><Button look="pri" busy={busy} onClick={() => { setBusy(true); accept(token).then(done, error => { complain(error); setBusy(false); }); }}>Join</Button></Auth> : <Auth title={title} sub={`This invitation is for ${invited.email}, but you are signed in as ${user.email}.`}><Button look="pri" onClick={() => void signOut()}>Sign out and continue</Button></Auth>;
  return invited.accountExists ? <Auth title={title} sub={`Sign in as ${invited.email} to join.`}><AuthForm submit="Sign in and join" fields={[{ name: 'password', label: 'Password', type: 'password', required: true, autoComplete: 'current-password' }]} act={async values => { if (await signIn({ email: invited.email, password: String(values.password) }, token) === 'mfa') navigate('/mfa-challenge'); else done(); }} /><div><Link to="/forgot-password">Forgot your password?</Link></div></Auth>
    : <Auth title={title} sub={`Your account will use ${invited.email}.`}><AuthForm submit="Join" fields={[{ name: 'displayName', label: 'Your name', required: true, maxLength: 100, autoComplete: 'name' }, newPassword('password', 'Choose a password')]} check={values => ({ password: missing(newPassword(), values) ?? short(values.password) })} act={async values => { await acceptAsNew({ token, displayName: String(values.displayName), password: String(values.password) }); done(); }} /><P>Not expecting this? You can close the page and nothing will happen.</P></Auth>;
}
