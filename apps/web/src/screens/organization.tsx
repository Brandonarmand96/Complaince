import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { Form, type Field, type Values } from '@/components/form';
import { Button, Chip, Facts, Go, Head, Items, Load, Name, P, Panel, Register, Table, Who, type Col } from '@/components/kit';
import { Settings } from '@/components/settings';
import { useAuth, useMe } from '@/lib/auth';
import { complain, say, useGet, useSend, type Page } from '@/lib/data';
import { countries, countryName, localZone, timeZones, withValue } from '@/lib/places';
import { choices, word } from '@/lib/words';
import { RiskScaleForm } from './risks';

interface Contact { name: string; email?: string; phone?: string }
interface Organization { id: string; name: string; industry: string | null; registrationNumber: string | null; country: string | null; timezone: string; employeeCount: number | null; website: string | null; contacts: Contact[]; version: number }

/* General */
interface General { dateFormat: string; currency: string; retentionDays: number; brandColor: string; logoDataUrl: string | null; requireMfa: boolean; emailNotifications: boolean; version: number }
const MONEY = ['EUR', 'USD', 'GBP', 'NGN', 'CHF', 'CAD', 'AUD', 'JPY', 'CNY', 'INR', 'ZAR', 'KES', 'GHS', 'XAF', 'XOF', 'EGP', 'AED', 'SAR', 'SGD', 'BRL', 'MXN', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'TRY'], currencyName = new Intl.DisplayNames(['en'], { type: 'currency' });
export function GeneralSettings() {
  const me = useMe(), q = useGet<General>('admin/settings'), { reload } = useAuth(), { run, busy } = useSend();
  const logo = (file?: File) => { if (!file) return; if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 500_000) { complain(new Error('Choose a PNG or JPEG picture of at most 500 KB.')); return; } const reader = new FileReader(); reader.onload = () => void run(['PUT', 'admin/settings/logo', { logoDataUrl: String(reader.result) }], 'Logo saved'); reader.readAsDataURL(file); };
  return <Settings at="/settings" title="Settings"><Head title="General settings" sub={`These apply to everyone at ${me.memberships.find(item => item.organizationId === me.activeOrganizationId)?.organizationName ?? 'your organization'}.`}><Go to={`/settings/organizations/${me.activeOrganizationId ?? ''}`}>Organization details</Go></Head>
    <Load q={q}>{data => <><Form key={data.version} submit="Save changes" done="Settings saved" then={() => void reload()} send={values => ['PUT', 'admin/settings', { ...values, version: data.version }]} sections={[
      { title: 'Dates and money', fields: [{ name: 'dateFormat', label: 'Date format', type: 'select', required: true, value: data.dateFormat, options: [['YYYY-MM-DD', '2026-12-24'], ['DD/MM/YYYY', '24/12/2026'], ['MM/DD/YYYY', '12/24/2026']] }, { name: 'currency', label: 'Currency', type: 'select', required: true, value: data.currency, options: withValue(MONEY.map(code => [code, `${code}, ${currencyName.of(code) ?? code}`]), data.currency) }] },
      { title: 'Security', fields: [{ name: 'requireMfa', label: 'Require two-step sign-in for everyone', type: 'check', full: true, value: data.requireMfa, hint: 'People without it are asked to set it up the next time they open ComplyOS.' }, { name: 'retentionDays', label: 'Keep deleted files for (days)', type: 'number', required: true, min: 30, max: 36500, value: data.retentionDays, hint: 'Seven years is about 2555 days.' }] },
      { title: 'Messages and reports', fields: [{ name: 'emailNotifications', label: 'Allow notifications by email', type: 'check', full: true, value: data.emailNotifications, hint: 'Each person still chooses for themselves.' }, { name: 'brandColor', label: 'Accent color in reports', type: 'color', required: true, value: data.brandColor }] },
    ]} />
      <Panel title="Logo"><div className="row">{data.logoDataUrl ? <img src={data.logoDataUrl} alt="Your logo" style={{ maxHeight: 64, maxWidth: 200 }} /> : <P>No logo yet.</P>}<label className="btn sec" htmlFor="logo-file">{busy ? 'Saving…' : data.logoDataUrl ? 'Change logo' : 'Add a logo'}</label><input id="logo-file" className="sr" type="file" accept="image/png,image/jpeg" onChange={event => { logo(event.target.files?.[0]); event.target.value = ''; }} /></div><P>Printed on the reports you create.</P></Panel>
      <Panel title="Risk scale" action={<Go to="/settings/risk-scale">Change the scale</Go>}><P>The levels of likelihood and impact, and the scores that count as high.</P></Panel></>}</Load></Settings>;
}

export function RiskScale() { return <Settings at="/settings" title="Risk scale"><Head title="Risk scale" sub="How your organization scores risks. Changing it does not change scores that are already saved." /><RiskScaleForm /></Settings>; }

/* Organizations */
export function Organizations() {
  const q = useGet<Page<Organization>>('organizations?limit=100', {}), me = useMe(), { switchOrganization, can } = useAuth();
  const others = me.memberships.filter(item => !q.data?.data.some(row => row.id === item.organizationId));
  const open = (id: string) => void switchOrganization(id).then(() => { say('You are now working in another organization'); }, complain);
  return <Settings at="/settings/organizations" title="All organizations"><Head title="Your organizations" sub="Work in one at a time. Each keeps its own records, people and settings.">{can('organization:manage') ? <Go to="/settings/organizations/new" look="pri" icon="plus">New organization</Go> : null}</Head>
    {me.activeOrganizationId ? <Load q={q}>{({ data }) => <Table rows={data} id={row => row.id} min={560} cols={[{ h: 'Organization', w: 40, cell: row => <Name to={`/settings/organizations/${row.id}`} sub={row.industry}>{row.name}</Name> }, { h: 'Country', w: 25, cell: row => countryName(row.country) ?? 'Not set' }, { h: '', w: 35, right: true, cell: row => row.id === me.activeOrganizationId ? <Chip kind="ok">Open now</Chip> : <Button onClick={() => open(row.id)}>Work in this one</Button> }]} />}</Load> : <P>Choose an organization to work in.</P>}
    {others.length ? <Items list={others.map(item => ({ key: item.id, title: item.organizationName, sub: item.roles.join(', '), end: item.status === 'ACTIVE' ? <Button onClick={() => open(item.organizationId)}>Work in this one</Button> : <Chip code={item.status} /> }))} /> : null}</Settings>;
}
export function OrganizationDetail() {
  const { id = '' } = useParams(), q = useGet<Organization>(`organizations/${id}`), me = useMe(), { can } = useAuth();
  return <Settings at="/settings/organizations" title="Organization" crumbs={[['All organizations', '/settings/organizations']]}><Load q={q}>{row => <><Head title={row.name} sub={row.industry}>{can('organization:manage') && row.id === me.activeOrganizationId ? <Go to={`/settings/organizations/${id}/edit`}>Edit</Go> : null}</Head>
    <Panel title="Details"><Facts rows={[['Country', countryName(row.country)], ['Time zone', row.timezone.replace(/_/g, ' ')], ['Registration number', row.registrationNumber], ['Employees', row.employeeCount], ['Website', row.website ? <a href={row.website} target="_blank" rel="noreferrer">{row.website}</a> : null]]} /></Panel>
    <Panel title="Contacts"><Items empty="No contacts yet." list={row.contacts.map((contact, index) => ({ key: String(index), title: contact.name, sub: [contact.email, contact.phone].filter(Boolean).join(', ') }))} /></Panel></>}</Load></Settings>;
}
const contactOf = (row?: Organization) => row?.contacts[0];
export function OrganizationForm() {
  const { id } = useParams(), q = useGet<Organization>(id ? `organizations/${id}` : null), { reload } = useAuth(), crumbs: Array<[string, string]> = [['All organizations', '/settings/organizations']];
  const send = (row?: Organization) => (values: Values): ['POST' | 'PATCH', string, unknown] => { const { contactName, contactEmail, contactPhone, ...rest } = values, first = contactName ? [{ name: contactName, ...(contactEmail ? { email: contactEmail } : {}), ...(contactPhone ? { phone: contactPhone } : {}) }] : []; return [row ? 'PATCH' : 'POST', row ? `organizations/${row.id}` : 'organizations', { ...rest, contacts: [...first, ...(row?.contacts.slice(1) ?? [])], ...(row ? { version: row.version } : {}) }]; };
  const form = (row?: Organization) => <Form submit={row ? 'Save changes' : 'Create organization'} done={row ? 'Organization saved' : 'Organization created'} cancel={row ? `/settings/organizations/${row.id}` : '/settings/organizations'} to={result => `/settings/organizations/${String(result.id ?? row?.id ?? '')}`} then={() => void reload()} send={send(row)} check={values => ({ contactName: (values.contactEmail || values.contactPhone) && !values.contactName ? 'Add the name of this contact.' : undefined })} sections={[
    { title: 'About', fields: [{ name: 'name', label: 'Name', required: true, maxLength: 120, value: row?.name }, { name: 'industry', label: 'Industry', maxLength: 100, value: row?.industry }, { name: 'registrationNumber', label: 'Registration number', maxLength: 100, value: row?.registrationNumber }, { name: 'employeeCount', label: 'Employees', type: 'number', min: 0, value: row?.employeeCount }, { name: 'website', label: 'Website', type: 'url', value: row?.website }] },
    { title: 'Place', fields: [{ name: 'country', label: 'Country', type: 'select', options: withValue(countries, row?.country), value: row?.country }, { name: 'timezone', label: 'Time zone', type: 'select', required: true, options: withValue(timeZones, row?.timezone), value: row?.timezone ?? localZone() }] },
    { title: 'Main contact', fields: [{ name: 'contactName', label: 'Name', maxLength: 100, value: contactOf(row)?.name }, { name: 'contactEmail', label: 'Email', type: 'email', value: contactOf(row)?.email }, { name: 'contactPhone', label: 'Phone', type: 'tel', maxLength: 40, value: contactOf(row)?.phone }] },
  ]} />;
  return <Settings at="/settings/organizations" title={id ? 'Edit organization' : 'New organization'} crumbs={crumbs}><Head title={id ? 'Edit organization' : 'New organization'} sub={id ? undefined : 'You will be its owner. Your current organization stays as it is.'} />{id ? <Load q={q}>{form}</Load> : form()}</Settings>;
}

/* Business units, departments and locations work the same way. */
interface Unit { id: string; name: string; version: number; type?: string; parentUnitId?: string | null; parentName?: string | null; businessUnitId?: string | null; businessUnitName?: string | null; headMembershipId?: string | null; headName?: string | null; address?: { line1: string; line2?: string; city: string; state?: string; postalCode?: string }; country?: string; timezone?: string }
interface Kind { path: string; title: string; one: string; sub: string; cols: Col<Unit>[]; fields(row?: Unit): Field[]; body?(values: Values): Record<string, unknown>; facts(row: Unit): Array<[string, ReactNode]>; used(row: Unit): Array<{ key: string; title: string; to: string }> }
const KINDS: Record<string, Kind> = {
  'business-units': { path: 'business-units', title: 'Business units', one: 'business unit', sub: 'The parts your organization is made of. Programs, risks and assets can belong to one.',
    cols: [{ h: 'Kind', w: 25, cell: row => word(row.type) }, { h: 'Part of', w: 30, cell: row => row.parentName ?? 'The organization' }],
    fields: row => [{ name: 'name', label: 'Name', required: true, maxLength: 120, value: row?.name }, { name: 'type', label: 'Kind', type: 'select', required: true, options: choices(['DIVISION', 'SUBSIDIARY', 'FUNCTION', 'OTHER']), value: row?.type }, { name: 'parentUnitId', label: 'Part of', type: 'pick', lookup: 'business-units', value: row?.parentUnitId }],
    facts: row => [['Kind', word(row.type)], ['Part of', row.parentName ?? 'The organization']], used: row => [{ key: 'departments', title: 'Departments', to: '/settings/departments' }, { key: 'programs', title: 'Programs', to: `/programs?q=${encodeURIComponent(row.name)}` }] },
  departments: { path: 'departments', title: 'Departments', one: 'department', sub: 'Who works together, and who leads them.',
    cols: [{ h: 'Led by', w: 30, cell: row => <Who name={row.headName} /> }, { h: 'Part of', w: 25, cell: row => row.businessUnitName ?? 'The organization' }],
    fields: row => [{ name: 'name', label: 'Name', required: true, maxLength: 120, value: row?.name }, { name: 'businessUnitId', label: 'Business unit', type: 'pick', lookup: 'business-units', value: row?.businessUnitId }, { name: 'headMembershipId', label: 'Lead', type: 'pick', lookup: 'members', value: row?.headMembershipId }],
    facts: row => [['Led by', row.headName ? <Who name={row.headName} /> : null], ['Business unit', row.businessUnitName ?? 'The organization']], used: () => [{ key: 'assets', title: 'Assets', to: '/assets' }, { key: 'risks', title: 'Risks', to: '/risks' }] },
  locations: { path: 'locations', title: 'Locations', one: 'location', sub: 'Offices, sites and data centers.',
    cols: [{ h: 'City', w: 30, cell: row => row.address?.city }, { h: 'Country', w: 25, cell: row => countryName(row.country) }],
    fields: row => [{ name: 'name', label: 'Name', required: true, full: true, maxLength: 120, value: row?.name }, { name: 'line1', label: 'Address', required: true, maxLength: 200, value: row?.address?.line1 }, { name: 'line2', label: 'Address, second line', maxLength: 200, value: row?.address?.line2 }, { name: 'city', label: 'City', required: true, maxLength: 100, value: row?.address?.city }, { name: 'state', label: 'State or region', maxLength: 100, value: row?.address?.state }, { name: 'postalCode', label: 'Postal code', maxLength: 30, value: row?.address?.postalCode }, { name: 'country', label: 'Country', type: 'select', required: true, options: withValue(countries, row?.country), value: row?.country }, { name: 'timezone', label: 'Time zone', type: 'select', required: true, options: withValue(timeZones, row?.timezone), value: row?.timezone ?? localZone() }],
    body: ({ name, country, timezone, ...address }) => ({ name, country, timezone, address: Object.fromEntries(Object.entries(address).filter(([, value]) => value)) }),
    facts: row => [['Address', [row.address?.line1, row.address?.line2, row.address?.postalCode, row.address?.city, row.address?.state].filter(Boolean).join(', ')], ['Country', countryName(row.country)], ['Time zone', row.timezone?.replace(/_/g, ' ')]], used: () => [{ key: 'assets', title: 'Assets', to: '/assets' }] },
};
export function Units({ kind }: { kind: string }) {
  const it = KINDS[kind], { can } = useAuth();
  return <Settings at={`/settings/${it.path}`} title={it.title}><Head title={it.title} sub={it.sub}>{can('organization:manage') ? <Go to={`/settings/${it.path}/new`} look="pri" icon="plus">Add a {it.one}</Go> : null}</Head><Register<Unit> path={it.path} what={it.title.toLowerCase()} search={`Search ${it.title.toLowerCase()}`} min={560} params={['q']} empty={`No ${it.title.toLowerCase()} yet.`} cols={[{ h: 'Name', w: 45, cell: row => <Name to={`/settings/${it.path}/${row.id}`}>{row.name}</Name> }, ...it.cols]} /></Settings>;
}
export function UnitDetail({ kind }: { kind: string }) {
  const it = KINDS[kind], { id = '' } = useParams(), q = useGet<Unit>(`${it.path}/${id}`), { can } = useAuth();
  return <Settings at={`/settings/${it.path}`} title={q.data?.name ?? it.title} crumbs={[[it.title, `/settings/${it.path}`]]}><Load q={q}>{row => <><Head title={row.name}>{can('organization:manage') ? <Go to={`/settings/${it.path}/${id}/edit`}>Edit</Go> : null}</Head><Panel title="Details"><Facts rows={it.facts(row)} /></Panel><Panel title="See also"><Items list={it.used(row)} /></Panel></>}</Load></Settings>;
}
export function UnitForm({ kind }: { kind: string }) {
  const it = KINDS[kind], { id } = useParams(), q = useGet<Unit>(id ? `${it.path}/${id}` : null), title = id ? `Edit ${it.one}` : `Add a ${it.one}`;
  const form = (row?: Unit) => <Form submit={id ? 'Save changes' : 'Add'} done="Saved" fields={it.fields(row)} cancel={row ? `/settings/${it.path}/${row.id}` : `/settings/${it.path}`} to={result => `/settings/${it.path}/${String(result.id ?? row?.id ?? '')}`} send={values => { const body = it.body?.(values) ?? values; return row ? ['PATCH', `${it.path}/${row.id}`, { ...body, version: row.version }] : ['POST', it.path, body]; }} />;
  return <Settings at={`/settings/${it.path}`} title={title} crumbs={[[it.title, `/settings/${it.path}`]]}><Head title={title} />{id ? <Load q={q}>{form}</Load> : form()}</Settings>;
}

