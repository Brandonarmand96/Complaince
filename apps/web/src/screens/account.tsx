import qrcode from 'qrcode-generator';
import { useState } from 'react';
import { Form, FormButton } from '@/components/form';
import { Act, Button, Chip, Facts, Head, Load, Name, Note, P, Panel, Split, Steps, Table, Zone } from '@/components/kit';
import { Settings } from '@/components/settings';
import { useAuth, useMe } from '@/lib/auth';
import { say, useGet, useSend } from '@/lib/data';
import { timeZones, withValue } from '@/lib/places';
import { when } from '@/lib/words';

export const PASSWORD_HINT = 'At least 12 characters. A short sentence works well.';
export const longEnough = (value: unknown) => String(value ?? '').length < 12 ? 'Use at least 12 characters.' : undefined;
export function Profile() {
  const me = useMe(), { reload } = useAuth(), { run, busy } = useSend(), membership = me.memberships.find(item => item.organizationId === me.activeOrganizationId);
  return <Settings at="/settings/profile" title="Profile"><Head title="Your profile" />
    {me.emailVerifiedAt ? null : <Note kind="warn"><div className="row between"><span>Confirm your email address with the link we sent to {me.email}.</span><Button busy={busy} onClick={() => void run(['POST', '/auth/email-verification/request', { email: me.email }], 'Link sent')}>Send it again</Button></div></Note>}
    <Form submit="Save changes" done="Profile saved" then={() => void reload()} send={values => ['PATCH', '/auth/profile', values]} fields={[{ name: 'displayName', label: 'Name', required: true, maxLength: 100, value: me.displayName ?? '', autoComplete: 'name' }]} />
    <Panel title="Your account"><Facts rows={[['Email', me.email], ['Organization', membership?.organizationName ?? 'None'], ['Role', membership?.roles.join(', ')]]} /></Panel>
    <Panel title="Password"><div><FormButton label="Change password" submit="Change password" done="Password changed. Your other devices were signed out" check={values => ({ newPassword: longEnough(values.newPassword), again: values.again === values.newPassword ? undefined : 'The two passwords are not the same.' })} send={values => ['POST', '/auth/password', { currentPassword: values.currentPassword, newPassword: values.newPassword }]} fields={[{ name: 'currentPassword', label: 'Current password', type: 'password', required: true, full: true, autoComplete: 'current-password' }, { name: 'newPassword', label: 'New password', type: 'password', required: true, full: true, hint: PASSWORD_HINT, autoComplete: 'new-password' }, { name: 'again', label: 'New password again', type: 'password', required: true, full: true, autoComplete: 'new-password' }]} /></div></Panel></Settings>;
}

function Code({ text }: { text: string }) {
  const code = qrcode(0, 'M'); code.addData(text); code.make();
  const size = code.getModuleCount(); let path = '';
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (code.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  return <svg viewBox={`0 0 ${size + 8} ${size + 8}`} width="208" height="208" role="img" aria-label="Code to scan with your authenticator app" shapeRendering="crispEdges" style={{ background: '#fff', border: '1px solid var(--line)', borderRadius: 6 }}><path d={path} fill="#000" /></svg>;
}
export function TwoStep() {
  const me = useMe(), { reload } = useAuth(), { run, busy } = useSend(), [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null), [scanned, setScanned] = useState(false), [codes, setCodes] = useState<string[] | null>(null);
  const start = async () => { const next = await run<{ secret: string; otpauthUri: string }>(['POST', '/auth/mfa/enroll', {}]); if (next) { setSetup(next); setScanned(false); } };
  const save = () => { const url = URL.createObjectURL(new Blob([`ComplyOS recovery codes\nEach code works once.\n\n${codes?.join('\n')}\n`], { type: 'text/plain' })), link = document.createElement('a'); link.href = url; link.download = 'complyos-recovery-codes.txt'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  const finish = () => { setCodes(null); setSetup(null); void reload(); };
  if (!setup) return <Settings at="/settings/mfa" title="Two-step sign-in"><Head title="Two-step sign-in" sub={me.mfaEnabled ? 'It is on. You need your phone as well as your password to sign in.' : me.mfaRequired ? 'Your organization requires this. Set it up to continue. It takes about two minutes.' : 'Ask for a code from your phone as well as your password.'} chip={<Chip kind={me.mfaEnabled ? 'ok' : 'warn'}>{me.mfaEnabled ? 'On' : 'Off'}</Chip>} /><div className="row"><Button look={me.mfaEnabled ? 'sec' : 'pri'} busy={busy} onClick={() => void start()}>{me.mfaEnabled ? 'Move to a new phone' : 'Set it up'}</Button>{me.mfaEnabled && me.activeOrganizationId ? <Act label="I lost my phone and my codes" send={['POST', '/auth/mfa/reset-requests', { organizationId: me.activeOrganizationId }]} done="An owner of your organization was asked to help" confirm="An owner of your organization is asked to turn off your old codes, so that you can start again." /> : null}</div>{me.mfaEnabled ? <P>Moving to a new phone also gives you new recovery codes. Your old phone works until you finish.</P> : null}</Settings>;
  return <Settings at="/settings/mfa" title="Two-step sign-in"><Head title="Set up two-step sign-in" /><Steps list={['Scan the code', 'Enter a code', 'Save recovery codes']} at={codes ? 2 : scanned ? 1 : 0} />
    <Split main={codes ? <Panel title="Save your recovery codes"><P>Use one of these if you lose your phone. Each works once. This is the only time they are shown.</P><ul style={{ columns: 2, margin: 0, fontFamily: 'ui-monospace, monospace', lineHeight: 2 }}>{codes.map(code => <li key={code}>{code}</li>)}</ul><div className="row"><Button look="pri" onClick={save}>Download the codes</Button><Button onClick={() => void navigator.clipboard.writeText(codes.join('\n')).then(() => say('Codes copied'))}>Copy</Button><Button onClick={finish}>I have saved them</Button></div></Panel>
      : scanned ? <Panel title="Enter the code from your app"><P>Type the six digits your app shows for ComplyOS.</P><Form submit="Turn on" cancel={() => setScanned(false)} send={values => ['POST', '/auth/mfa/confirm', { code: String(values.code).replace(/\s/g, '') }]} then={result => setCodes(result.recoveryCodes as string[])} check={values => ({ code: /^\d{6}$/.test(String(values.code ?? '').replace(/\s/g, '')) ? undefined : 'Enter the six digits.' })} fields={[{ name: 'code', label: 'Six-digit code', required: true, placeholder: '000000', autoComplete: 'one-time-code' }]} /></Panel>
        : <Panel title="Scan this with your authenticator app"><P>Any authenticator app works, such as the one built into your phone or password manager.</P><Code text={setup.otpauthUri} /><details><summary>I can’t scan it</summary><p className="p">Add an account by hand and type this key:</p><code style={{ overflowWrap: 'anywhere' }}>{setup.secret.match(/.{1,4}/g)?.join(' ')}</code></details><div className="row"><Button look="pri" onClick={() => setScanned(true)}>Continue</Button><Button onClick={() => setSetup(null)}>Cancel</Button></div></Panel>}
      side={codes ? <Zone title="Keep them apart from your phone"><P>A password manager or a printed page in a safe place both work.</P></Zone> : <Zone title="Next: recovery codes"><P>You get ten codes to use if you lose your phone. Keep them somewhere safe.</P></Zone>} /></Settings>;
}

interface Device { id: string; ipAddress: string | null; userAgent: string | null; createdAt: string; lastSeenAt: string }
export const deviceName = (agent: string | null) => { if (!agent) return 'Unknown device'; const browser = /Edg\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Another app', system = /iPhone|iPad/.test(agent) ? 'an iPhone or iPad' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'a Mac' : /Linux/.test(agent) ? 'Linux' : null; return system ? `${browser} on ${system}` : browser; };
export function Devices() {
  const q = useGet<Device[]>('/auth/sessions'), me = useMe();
  return <Settings at="/settings/devices" title="Signed-in devices"><Head title="Signed-in devices" sub="Sign out any you don’t recognise, then change your password.">{(q.data?.length ?? 0) > 1 ? <Act label="Sign out all other devices" send={['POST', '/auth/sessions/revoke-others', {}]} done="Other devices signed out" confirm="Everything except this device is signed out." /> : null}</Head><Load q={q}>{rows => <Table rows={[...rows].sort((a, b) => Number(b.id === me.sessionId) - Number(a.id === me.sessionId))} id={row => row.id} min={560} cols={[{ h: 'Device', w: 40, cell: row => <Name sub={`Signed in ${when(row.createdAt)}`}>{deviceName(row.userAgent)}</Name> }, { h: 'Address', w: 20, cell: row => row.ipAddress ?? 'Unknown' }, { h: 'Last used', w: 20, cell: row => when(row.lastSeenAt) }, { h: '', w: 20, right: true, cell: row => row.id === me.sessionId ? <Chip kind="ok">This device</Chip> : <Act label="Sign out" send={['DELETE', `/auth/sessions/${row.id}`]} done="Device signed out" /> }]} />}</Load></Settings>;
}

interface Preferences { channels: string[]; frequency: string; digestDay: number | null; quietStart: string | null; quietEnd: string | null; timezone: string; emailAllowed: boolean }
export function NotificationSettings() {
  const q = useGet<Preferences>('notification-preferences');
  return <Settings at="/settings/notifications" title="Notifications"><Head title="Notifications" sub="Everything also appears under the bell. This decides what reaches you by email." /><Load q={q}>{data => <>{data.emailAllowed ? null : <Note>Your organization has turned email notifications off.</Note>}
    <Form submit="Save changes" done="Notification settings saved" check={values => ({ quietEnd: Boolean(values.quietStart) === Boolean(values.quietEnd) ? undefined : 'Fill in both times, or neither.' })} send={values => ['PUT', 'notification-preferences', { channels: ['IN_APP', ...(values.email ? ['EMAIL'] : [])], frequency: values.frequency ?? data.frequency, ...(values.frequency === 'WEEKLY' ? { digestDay: Number(values.digestDay) } : {}), ...(values.quietStart && values.quietEnd ? { quietStart: values.quietStart, quietEnd: values.quietEnd } : {}), timezone: values.timezone }]} fields={[
      { name: 'email', label: 'Send me email', type: 'check', full: true, value: data.channels.includes('EMAIL') },
      { name: 'frequency', label: 'How often', type: 'select', required: true, value: data.frequency, options: [['IMMEDIATE', 'Straight away'], ['DAILY', 'Once a day'], ['WEEKLY', 'Once a week']], show: values => values.email === true },
      { name: 'digestDay', label: 'On', type: 'select', required: true, value: String(data.digestDay ?? 1), options: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, index) => [String(index), day]), show: values => values.email === true && values.frequency === 'WEEKLY' },
      { name: 'quietStart', label: 'No email from', type: 'time', value: data.quietStart?.slice(0, 5), show: values => values.email === true }, { name: 'quietEnd', label: 'Until', type: 'time', value: data.quietEnd?.slice(0, 5), show: values => values.email === true },
      { name: 'timezone', label: 'Your time zone', type: 'select', required: true, value: data.timezone, options: withValue(timeZones, data.timezone) },
    ]} /></>}</Load></Settings>;
}
