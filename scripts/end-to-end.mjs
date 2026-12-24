/**
 * Runs the built API and worker against a throwaway database and walks through the main jobs as each role.
 * Needs TEST_DATABASE_URL (a database named complyos_test) and TEST_REDIS_URL. Email and the virus scanner are
 * stand-ins inside this process, so nothing leaves the computer.
 *
 * `--serve` keeps the API running afterwards, for the browser, and writes the sign-ins to the file named by E2E_STATE.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { createDatabase } from '@complyos/runtime/database';
import { readWorkbook, writeWorkbook } from '@complyos/runtime/documents';
import { assertTestResources } from '@complyos/runtime/testing';
import { migrate } from './migrations.mjs';
import { root } from './process.mjs';

const read = path => existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};
const env = { ...read('.env.test'), ...process.env }, application = { ...read('apps/api/.env'), ...process.env };
const SERVE = process.argv.includes('--serve'), PASSWORD = 'correct horse battery staple 9';
const children = [], servers = [], mails = [];
const uploads = mkdtempSync(join(tmpdir(), 'complyos-e2e-'));
const freePort = () => new Promise((resolve, reject) => { const server = createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); }); });
const listen = handler => new Promise(resolve => { const server = createServer(handler).listen(0, '127.0.0.1', () => { servers.push(server); resolve(server.address().port); }); });

/** Accepts every email and keeps its text. */
function mailServer(socket) {
  let body = null, text = '';
  socket.on('error', () => undefined);
  socket.write('220 test\r\n');
  socket.on('data', chunk => {
    text += chunk;
    for (let end; (end = text.indexOf('\r\n')) >= 0;) {
      const line = text.slice(0, end); text = text.slice(end + 2);
      if (body !== null) { if (line === '.') { const raw = body.join('\n'); mails.push({ to: raw.match(/^To: (.*)$/m)?.[1], text: raw.replace(/=\n/g, '').replace(/=3D/g, '=') }); body = null; socket.write('250 ok\r\n'); } else body.push(line); }
      else if (/^DATA/i.test(line)) { body = []; socket.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
}
/** Speaks just enough of the ClamAV protocol. A file that contains the word INFECTED fails the scan. */
function scanner(socket) {
  const parts = [];
  socket.on('error', () => undefined);
  socket.on('data', chunk => { parts.push(chunk); const all = Buffer.concat(parts); if (all.length > 14 && all.subarray(-4).equals(Buffer.alloc(4))) socket.end(all.includes('INFECTED') ? 'stream: Test FOUND\0' : 'stream: OK\0'); });
}
const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
async function until(what, check, timeout = 25_000) {
  for (const end = Date.now() + timeout; Date.now() < end; await delay(250)) { const value = await check(); if (value) return value; }
  throw new Error(`Timed out waiting for ${what}.`);
}
let base = '', steps = 0;
class Person {
  constructor(name, email, role) { Object.assign(this, { name, email, role }); }
  async call(method, path, body, expected) {
    const url = path.startsWith('/') ? path : `/api/v1/${path}`;
    const response = await fetch(base + url, { method, headers: { ...this.token ? { Authorization: `Bearer ${this.token}` } : {}, ...body === undefined ? {} : { 'Content-Type': 'application/json' }, ...this.headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = Buffer.from(await response.arrayBuffer());
    let value = data;
    if (response.headers.get('content-type')?.includes('json')) value = JSON.parse(data.toString());
    const fine = expected ? response.status === expected : response.ok;
    if (!fine) throw new Error(`${this.role} ${method} ${url} answered ${response.status}${expected ? ` instead of ${expected}` : ''}: ${data.toString().slice(0, 400)}`);
    steps++;
    return value;
  }
  get(path, expected) { return this.call('GET', path, undefined, expected); }
  post(path, body = {}, expected) { return this.call('POST', path, body, expected); }
  put(path, body, expected) { return this.call('PUT', path, body, expected); }
  patch(path, body, expected) { return this.call('PATCH', path, body, expected); }
  remove(path, body, expected) { return this.call('DELETE', path, body, expected); }
  async upload(filename, mimeType, data) {
    const response = await fetch(`${base}/files/upload`, { method: 'POST', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': mimeType, 'X-File-Name': encodeURIComponent(filename) }, body: data });
    const file = await response.json();
    assert.equal(response.status, 201, JSON.stringify(file));
    return file;
  }
  async cleanFile(filename, mimeType, data) {
    const file = await this.upload(filename, mimeType, data);
    await until('the virus scan', async () => (await this.get(`/files/${file.id}/status`)).scanState === 'CLEAN');
    return file.id;
  }
}
const anyone = new Person('', '', 'Visitor');
const linkToken = (email, word) => until(`the ${word} email`, () => { const mail = mails.findLast(item => item.to?.includes(email) && item.text.includes(word)); return mail && decodeURIComponent(mail.text.match(/token=([\w%.-]+)/)?.[1] ?? ''); }, 5000);

async function start() {
  if (!env.TEST_DATABASE_URL || !env.TEST_REDIS_URL) throw new Error('Set TEST_DATABASE_URL and TEST_REDIS_URL first.');
  assertTestResources(env.TEST_DATABASE_URL, env.TEST_REDIS_URL, { databaseUrl: application.DATABASE_URL, redisUrl: application.REDIS_URL });
  const db = createDatabase(env.TEST_DATABASE_URL);
  await migrate(db);
  const port = Number(env.E2E_API_PORT ?? await freePort()), secret = randomBytes(48).toString('base64url');
  const settings = { ...process.env, DATABASE_URL: env.TEST_DATABASE_URL, REDIS_URL: env.TEST_REDIS_URL, QUEUE_PREFIX: `e2e-${randomUUID().slice(0, 8)}`, NODE_ENV: 'development', PORT: String(port), WEB_ORIGIN: env.E2E_WEB_ORIGIN ?? 'http://127.0.0.1:5173', ACCESS_JWT_SECRET: secret, FILE_ENCRYPTION_SECRET: secret, FILE_STORAGE_ROOT: uploads, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(await listen(mailServer)), SMTP_SECURE: 'false', SMTP_USER: '', SMTP_PASSWORD: '', CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: String(await listen(scanner)), PASSWORD_BREACH_CHECK: 'off' };
  const log = [];
  for (const name of ['api', 'worker']) {
    const child = spawn(process.execPath, [`apps/${name}/dist/index.js`], { cwd: root, env: settings, windowsHide: true });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => log.push(...data.toString().split('\n').filter(Boolean).map(line => `${name} ${line}`)));
    child.once('exit', code => { if (code) log.push(`${name} stopped with code ${code}`); });
    children.push(child);
  }
  base = `http://127.0.0.1:${port}`;
  await until('the API', () => fetch(`${base}/health/ready`).then(response => response.ok, () => false)).catch(error => { console.error(log.slice(-20).join('\n')); throw error; });
  return { db, log };
}

async function people() {
  const stamp = Date.now();
  const owner = new Person('Amara Okafor', `owner.${stamp}@example.test`, 'Organization Owner');
  const registered = await anyone.post('/auth/register', { email: owner.email, password: PASSWORD, displayName: owner.name, organizationName: 'Northwind Health' });
  owner.token = registered.accessToken;
  await anyone.post('/auth/email-verification/request', { email: owner.email });
  await anyone.post('/auth/email-verification/consume', { token: await linkToken(owner.email, 'verify') });
  const me = await owner.get('/auth/me'), organizationId = me.activeOrganizationId;
  const roles = (await owner.get(`/invitations/roles?organizationId=${organizationId}`)), list = roles.data ?? roles.roles ?? roles;
  const team = { owner };
  const invite = [['manager', 'Leila Haddad', 'Compliance Manager'], ['risk', 'Tomas Novak', 'Risk Manager'], ['auditor', 'Grace Mbeki', 'Internal Auditor'], ['control', 'Ravi Patel', 'Control Owner'], ['author', 'Ines Duarte', 'Compliance Manager'], ['approver', 'Jonas Berg', 'Policy Approver'], ['employee', 'Mina Sato', 'Employee'], ['vendor', 'Harbor Contact', 'Vendor User'], ['external', 'Outside Auditor', 'External Auditor']];
  for (const [key, name, role] of invite) {
    const person = new Person(name, `${key}.${stamp}@example.test`, role);
    const roleId = list.find(item => item.name === role)?.id;
    assert.ok(roleId, `The role ${role} can be chosen for an invitation.`);
    await owner.post('/invitations', { organizationId, email: person.email, roleIds: [roleId] });
    const accepted = await anyone.post('/invitations/accept-new', { token: await linkToken(person.email, 'accept-invitation'), displayName: name, password: PASSWORD });
    person.token = accepted.accessToken ?? (await anyone.post('/auth/login', { email: person.email, password: PASSWORD })).accessToken;
    const profile = await person.get('/auth/me');
    if (profile.activeOrganizationId !== organizationId) person.token = (await person.post('/auth/switch-organization', { organizationId })).accessToken;
    team[key] = person;
  }
  const users = await owner.get('admin/users');
  for (const person of Object.values(team)) person.id = (users.data ?? users).find(item => item.email === person.email).id;
  return { team, organizationId };
}

async function walk({ team, organizationId }) {
  const { owner, manager, risk, auditor, control, author, approver, employee, vendor, external } = team, ids = {};
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

  // Organization
  const unit = await owner.post('business-units', { name: 'Hospital services', type: 'DIVISION' });
  const department = await owner.post('departments', { name: 'Information security', businessUnitId: unit.id, headMembershipId: manager.id });
  const place = await owner.post('locations', { name: 'Rotterdam office', address: { line1: 'Main street 40', city: 'Rotterdam' }, country: 'NL', timezone: 'Europe/Amsterdam' });

  // Framework, controls and program
  const framework = await manager.post('frameworks', { name: 'Information security framework', publisher: 'Northwind Health', ownership: 'CUSTOM' });
  const edition = await manager.post(`frameworks/${framework.id}/versions`, { versionIdentifier: '2026', effectiveDate: '2026-01-01' });
  const requirements = [];
  for (const [domainReference, domainName, reference, description] of [['A', 'Access', 'A.1', 'Review who has privileged access every quarter.'], ['A', 'Access', 'A.2', 'Require two-step sign-in for remote access.'], ['B', 'Resilience', 'B.1', 'Test that backups can be restored.']]) requirements.push(await manager.post(`framework-versions/${edition.id}/requirements`, { domainReference, domainName, reference, description, weight: 1 }));
  await manager.post(`framework-versions/${edition.id}/publish`, { expectedRequirementCount: 3 });
  const controls = [];
  for (const [reference, title, objective, category] of [['AC-02', 'Privileged access review', 'Review privileged accounts every quarter.', 'Access'], ['BC-01', 'Backup restore test', 'Prove that backups can be restored.', 'Resilience']]) controls.push(await manager.post('controls', { reference, title, objective, category, type: 'PREVENTIVE', frequency: 'QUARTERLY' }));
  const implementations = (await manager.get('controls?limit=100')).data.map(item => item.implementationId);
  assert.equal(implementations.filter(Boolean).length, 2);
  const implementation = (await manager.get(`controls/${controls[0].id}`)).implementationId;
  for (const [person, role] of [[control, 'PRIMARY'], [manager, 'REVIEWER']]) await manager.post(`control-implementations/${implementation}/owners`, { membershipId: person.id, role });
  const planned = await manager.post('programs', { name: 'Privacy program 2027', frameworkVersionId: edition.id, ownerMembershipId: manager.id, assessmentType: 'INTERNAL', stage: 'PLANNING', status: 'DRAFT' });
  assert.equal((await manager.patch(`programs/${planned.id}`, { version: planned.version, status: 'ACTIVE' })).status, 'ACTIVE');
  manager.headers = { 'Idempotency-Key': randomUUID() };
  const program = await manager.post('programs/activate', { name: 'Security certification 2027', startDate: day(-30), endDate: day(200), frameworkVersionId: edition.id, ownerMembershipId: manager.id, assessmentType: 'CERTIFICATION', stage: 'PLANNING', status: 'ACTIVE' });
  manager.headers = {};
  for (const [index, requirement] of requirements.entries()) {
    const mapping = await manager.post('control-mappings', { controlImplementationId: implementation, requirementId: requirement.id, mappingType: index ? 'PARTIAL' : 'DIRECT', coverage: index ? 50 : 100, rationale: 'The review covers this requirement.', provenance: {} });
    await owner.post(`control-mappings/${mapping.id}/decision`, { decision: 'APPROVED', comment: 'Agreed.' });
  }
  const review = await control.get(`control-implementations/${implementation}/workspace`);
  await control.patch(`control-implementations/${implementation}/notes`, { notes: 'Access lists are exported and reviewed with each manager.', version: (review.implementation ?? review).version });
  await control.post(`control-implementations/${implementation}/submit`);
  await manager.post(`control-implementations/${implementation}/review`, { decision: 'APPROVED', comment: 'Clear and complete.' });
  await control.post(`control-implementations/${implementation}/operational-state`, { status: 'IMPLEMENTED' });
  await manager.put(`control-implementations/${implementation}/retest`, { intervalDays: 90 });

  // Evidence: asked for, uploaded, checked for viruses, sent, sent back and approved
  const request = await manager.post('evidence-requests', { assigneeMembershipId: control.id, controlImplementationId: implementation, description: 'The signed access review for this quarter', dueDate: day(7) });
  await until('the notification', async () => (await control.get('notifications')).data.some(item => item.resourceUrl.startsWith('/evidence')));
  const fileId = await control.cleanFile('access review Q4.pdf', 'application/pdf', pdf);
  const evidence = await control.post('evidence', { title: 'Access review, fourth quarter', description: 'Signed by each manager', type: 'DOCUMENT', classification: 'INTERNAL', source: 'Identity system', ownerMembershipId: control.id, collectedAt: day(-1), validUntil: day(90), fileId });
  await control.post(`evidence/${evidence.id}/links`, { kind: 'CONTROL', resourceId: implementation });
  await control.post(`evidence/${evidence.id}/submit`);
  const quality = { authenticity: true, relevance: true, completeness: true, accuracy: true, timeliness: true, integrity: true, sufficiency: true };
  await control.post(`evidence/${evidence.id}/review`, { evidenceVersion: 1, decision: 'APPROVED', ...quality }, 403);
  await manager.post(`evidence/${evidence.id}/review`, { evidenceVersion: 1, decision: 'APPROVED', ...quality });
  await control.post(`evidence-requests/${request.id}/fulfill`, { evidenceId: evidence.id });
  const infected = await control.upload('bad.txt', 'text/plain', 'INFECTED');
  await until('the infected file', async () => (await control.get(`/files/${infected.id}/status`)).scanState === 'INFECTED');
  const grant = await manager.post('/files/grants', { fileId });
  assert.deepEqual(await manager.get(`/files/download?token=${encodeURIComponent(grant.token)}`), pdf);

  // Assessment
  const template = await manager.post('assessment-templates', { name: 'Access control review' });
  const section = await manager.post(`assessment-templates/${template.id}/sections`, { title: 'Accounts', position: 0 });
  const question = await manager.post(`assessment-templates/${template.id}/questions`, { sectionId: section.id, text: 'Are privileged accounts reviewed every quarter?', required: true, evidenceExpected: false, responseType: 'YES_NO', position: 0 });
  await manager.post(`assessment-templates/${template.id}/publish`);
  const assessment = await manager.post('assessments', { programId: program.id, templateId: template.id, name: 'Access control self-assessment', type: 'SELF', scope: {} });
  const first = (await manager.get(`assessments/${assessment.id}`));
  const live = first.sections?.flatMap(item => item.questions ?? []).at(0)?.id ?? first.questions?.[0]?.id ?? question.id;
  await manager.put(`assessments/${assessment.id}/assignments`, { questionId: live, assigneeMembershipId: employee.id, dueDate: day(5) });
  const answer = await employee.put(`assessments/${assessment.id}/responses`, { questionId: live, value: true });
  await employee.post(`assessment-responses/${answer.id}/submit`);
  await manager.post(`assessment-responses/${answer.id}/decision`, { decision: 'APPROVED' });
  await manager.post(`assessments/${assessment.id}/approve`, {}, 403);
  await owner.post(`assessments/${assessment.id}/approve`);

  // Risk with a sign-off step
  await risk.put('risk-scale', { likelihood: [1, 2, 3, 4, 5].map((value, i) => ({ value, label: ['Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain'][i] })), impact: [1, 2, 3, 4, 5].map((value, i) => ({ value, label: ['Negligible', 'Minor', 'Moderate', 'Major', 'Severe'][i] })), thresholds: { low: 5, medium: 10, high: 15, critical: 25 }, acceptanceAuthorityMembershipId: owner.id, reviewReminderDays: 30 });
  const asset = await risk.post('assets', { name: 'Remote access gateway', type: 'HARDWARE', ownerMembershipId: control.id, departmentId: department.id, locationId: place.id, environment: 'PRODUCTION', classification: 'CONFIDENTIAL', criticality: 'HIGH' });
  const second = await risk.post('assets', { name: 'Patient records database', type: 'DATA', ownerMembershipId: control.id, classification: 'RESTRICTED', criticality: 'CRITICAL' });
  await risk.post(`assets/${asset.id}/relationships`, { targetAssetId: second.id, type: 'CONNECTED_TO' });
  const threat = await risk.post('risks', { reference: 'R-101', title: 'Unpatched remote access gateway', category: 'CYBERSECURITY', threat: 'An attacker gets in through a known weakness.', vulnerability: 'Patches are applied late.', ownerMembershipId: control.id, reviewDate: day(14) });
  await risk.post(`risks/${threat.id}/assessments`, { inherentLikelihood: 4, inherentImpact: 5, residualLikelihood: 3, residualImpact: 4, notes: 'Patching now runs monthly.' });
  await risk.post(`risks/${threat.id}/links`, { type: 'ASSET', resourceId: asset.id });
  await risk.post(`risks/${threat.id}/links`, { type: 'CONTROL', resourceId: implementation });
  const treatment = await risk.post(`risks/${threat.id}/treatments`, { option: 'MITIGATE', ownerMembershipId: control.id, dueDate: day(30), successCriteria: 'Critical patches applied within seven days', residualTarget: 6 });
  await risk.patch(`risk-treatments/${treatment.id}`, { version: treatment.version ?? 1, status: 'IN_PROGRESS' });
  const flow = await owner.post('workflows', { name: 'High risk acceptance', trigger: 'RISK_ACCEPTANCE', conditions: [{ field: 'score', operator: 'gte', value: 10 }], actors: [{ membershipId: manager.id }], deadlineSeconds: 86400, outcomes: {} });
  const acceptance = await risk.post(`risks/${threat.id}/acceptances`, { justification: 'The replacement gateway arrives next quarter.', reviewDate: day(30), expiresAt: day(60) });
  await owner.post(`risk-acceptances/${acceptance.id}/decision`, { decision: 'APPROVED', comment: 'Fine until then.' }, 409);
  const signOff = (await manager.get('approvals')), waiting = (signOff.data ?? signOff).find(item => item.type === 'WorkflowInstance' || item.kind === 'WORKFLOW' || JSON.stringify(item).includes('High risk acceptance'));
  assert.ok(waiting, 'The sign-off is waiting for the compliance manager.');
  await manager.post(`approvals/${waiting.id}/transition`, { fromState: waiting.state ?? 'STEP_1', toState: 'APPROVED' });
  await owner.post(`risk-acceptances/${acceptance.id}/decision`, { decision: 'APPROVED', comment: 'Fine until then.' });

  // Vendor
  const supplier = await risk.post('vendors', { name: 'Harbor Cloud Backup', service: 'Offsite backup', businessOwnerMembershipId: risk.id, contacts: [{ name: 'Harbor Contact', email: 'contact@example.test' }], countries: ['NL'], dataAccess: ['Patient records'], systemAccess: ['Backup server'], contractEndDate: day(40), assessmentRenewalDate: day(20) });
  await risk.put(`vendors/${supplier.id}/classification`, { dependencyLevel: 3 });
  const form = await risk.put('vendor-questionnaire-templates', { name: 'Supplier security', version: 1, questions: [{ id: 'q1', text: 'Do you encrypt backups?', type: 'YES_NO', required: true, weight: 1 }], scoring: {} });
  const questionnaire = await risk.post('vendor-assessments', { vendorId: supplier.id, templateId: form.id, vendorMembershipId: vendor.id, dueDate: day(10) });
  assert.equal((await vendor.get('vendor-portal/assessments')).assessments.length, 1);
  await vendor.put(`vendor-assessments/${questionnaire.id}/responses`, { questionId: 'q1', value: true });
  await vendor.post(`vendor-assessments/${questionnaire.id}/submit`);
  await risk.post(`vendor-assessments/${questionnaire.id}/review`, { decision: 'APPROVED', comment: 'Good answers.' });
  const wanted = await risk.post('vendor-document-requests', { vendorId: supplier.id, documentType: 'Insurance certificate', deadline: day(12) });
  await vendor.post('vendor-documents', { vendorId: supplier.id, requestId: wanted.id, type: 'Insurance certificate', fileId: await vendor.cleanFile('insurance.pdf', 'application/pdf', pdf), expiresAt: day(300) });

  // Policy
  const policy = await author.post('policies', { number: 'ISP-07', title: 'Access control policy', category: 'Security', authorMembershipId: author.id, ownerMembershipId: manager.id, approverMembershipId: approver.id, classification: 'INTERNAL', reviewDate: day(300) });
  const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  await author.put(`policies/${policy.id}/content`, { content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Purpose' }] }, paragraph('Only people who need access get access.')] }, revision: 0 });
  const draft = (await author.get(`policies/${policy.id}/versions`)).versions[0];
  await author.post(`policies/${policy.id}/submit-review`);
  await author.post(`policy-versions/${draft.id}/approve`, {}, 403);
  await approver.post(`policy-versions/${draft.id}/approve`);
  await approver.post(`policy-versions/${draft.id}/publish`, { significantChange: true });
  assert.ok((await employee.get('policy-library')).length ?? 1);
  await employee.get(`policy-versions/${draft.id}/read`);
  await employee.post(`policy-versions/${draft.id}/acknowledge`, { statement: 'I have read this policy and will follow it.' });
  assert.equal((await manager.get(`policy-versions/${draft.id}/acknowledgment-progress`)).completed, 1);
  assert.equal((await employee.get(`policy-versions/${draft.id}/export/pdf`)).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await employee.get(`policy-versions/${draft.id}/export/word`)).subarray(0, 2).toString(), 'PK');

  // Audit, finding and corrective action
  const audit = await auditor.post('audits', { title: 'Internal security audit', type: 'INTERNAL', scope: { description: 'Access and backup controls' }, objectives: ['Check that access reviews happen'], criteria: ['Information security framework 2026'], leadAuditorMembershipId: auditor.id, startDate: day(-3), endDate: day(20), status: 'PLANNED' });
  await auditor.post(`audits/${audit.id}/team`, { membershipId: control.id, role: 'AUDITEE' });
  await auditor.post(`audits/${audit.id}/scope-approval`);
  const ask = await auditor.post('audit-requests', { auditId: audit.id, ownerMembershipId: control.id, controlIds: [controls[0].id], title: 'Latest access review', deadline: day(4) });
  await control.post(`audit-requests/${ask.id}/evidence/${evidence.id}`);
  const test = await auditor.post('audit-tests', { auditId: audit.id, controlId: controls[0].id, method: 'INSPECTION', sample: { size: 25 }, evidenceVersions: [], interviewNotes: '' });
  await auditor.patch(`audit-tests/${test.id}/result`, { version: test.version ?? 1, result: 'PARTIAL', conclusion: 'Two of the four reviews were late.' });
  const finding = await auditor.post(`audit-tests/${test.id}/findings`, { ownerMembershipId: control.id, title: 'Quarterly access review was late', description: 'The third-quarter review finished six weeks late.', severity: 'HIGH', dueDate: day(30) });
  await auditor.post('auditor-access-grants', { auditId: audit.id, membershipId: external.id, controlIds: [controls[0].id], evidenceIds: [evidence.id], expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString() });
  assert.ok(JSON.stringify(await external.get('external-auditor/workspace')).includes('Internal security audit'));
  await manager.post(`findings/${finding.id}/investigate`);
  await manager.post(`findings/${finding.id}/corrective-plan`, { rootCause: 'Nobody was reminded.', correctivePlan: 'Send a reminder two weeks before.' });
  const capa = await manager.post('capas', { findingId: finding.id, ownerMembershipId: control.id, title: 'Automate access review reminders', dueDate: day(25) });
  await manager.put(`capas/${capa.id}/containment`, { containment: 'The late review was completed.', version: capa.version ?? 1 });
  await manager.put(`capas/${capa.id}/root-cause`, { method: 'FIVE_WHYS', data: { whys: [{ why: 'Why was it late?', answer: 'Nobody was reminded.' }] } });
  const action = await manager.post(`capas/${capa.id}/actions`, { kind: 'CORRECTIVE', description: 'Set up the reminder', ownerMembershipId: control.id, dueDate: day(10) });
  await manager.post(`capas/${capa.id}/submit`);
  await owner.post(`capas/${capa.id}/approve`);
  await control.post(`capa-actions/${action.id}/complete`, { resourceId: evidence.id });
  await owner.post(`capas/${capa.id}/effectiveness`, { criteria: 'The next review is on time', method: 'Check the next review date', result: 'EFFECTIVE', evidenceId: evidence.id });
  await owner.post(`capas/${capa.id}/close`);

  // Tasks and comments
  const task = await manager.post('tasks', { title: 'Patch the remote access gateway', type: 'REMEDIATION', priority: 'HIGH', ownerMembershipId: employee.id, status: 'TODO', dueDate: day(-2) });
  await manager.post('tasks', { title: 'Restore a backup and record the result', type: 'EVIDENCE', priority: 'MEDIUM', ownerMembershipId: control.id, status: 'TODO', dueDate: day(6) });
  const item = await employee.post(`tasks/${task.id}/checklist`, { text: 'Install the update' });
  await employee.put(`tasks/${task.id}/checklist/${item.id}`, { completed: true, version: item.version ?? 1 });
  await manager.post(`tasks/${task.id}/resources`, { resourceType: 'RISK', resourceId: threat.id });
  await manager.put(`tasks/${task.id}/schedule`, { frequency: 'MONTHLY', interval: 1, timezone: 'Europe/Amsterdam', localTime: '09:00' });
  const comment = await manager.post('comments', { resourceType: 'Task', resourceId: task.id, visibility: 'INTERNAL', body: 'Can this be done before Friday?', mentionIds: [employee.id] });
  await employee.post(`comments/${comment.id}/reactions`, { emoji: '👍' });
  await employee.get(`comments?resourceType=Risk&resourceId=${threat.id}`, 403);
  assert.equal((await employee.get(`comments?resourceType=Task&resourceId=${task.id}`)).length, 1);
  await employee.post(`tasks/${task.id}/transition`, { status: 'IN_PROGRESS' });

  // People
  await manager.post('training-assignments', { membershipId: employee.id, trainingItem: 'Phishing awareness', dueDate: day(15) });
  const training = await employee.get('my/training');
  await employee.post(`training-assignments/${(training.data ?? training)[0].id}/complete`);
  const reviewers = await employee.get('employee-reports/reviewers');
  const report = await employee.post('employee-reports', { type: 'INCIDENT', title: 'Lost badge', description: 'I lost my badge on the train.', visibility: 'CONFIDENTIAL', reviewerMembershipId: reviewers.find(person => person.id === manager.id).id });
  assert.equal((await manager.get('employee-reports')).find(entry => entry.id === report.id).reporterDisplayName, null);
  await manager.patch(`employee-reports/${report.id}`, { status: 'IN_REVIEW' });

  // Reports, imports and exports
  const queued = await manager.post('reports', { type: 'RISK_REGISTER', scope: {}, filters: {}, idempotencyKey: randomUUID() });
  await until('the report', async () => { const all = await manager.get('reports'); return (all.data ?? all).find(entry => entry.id === queued.id)?.status === 'COMPLETED'; });
  const sheet = (await writeWorkbook([{ Reference: 'R-201', Title: 'Supplier outage', Category: 'THIRD_PARTY', Threat: 'The supplier stops working.', Weakness: 'There is no second supplier.', Owner: risk.email }, { Reference: 'R-202', Title: '', Category: 'NOPE', Threat: 'x', Weakness: 'y', Owner: 'nobody@example.test' }], 'Risks')).toString('base64');
  const columns = (await manager.get('imports/targets')).find(target => target.key === 'RISK').columns.map(column => column.key);
  const mapping = { Reference: 'reference', Title: 'title', Category: 'category', Threat: 'threat', Weakness: 'vulnerability', Owner: 'owner' };
  assert.ok(Object.values(mapping).every(key => columns.includes(key)));
  const preview = await manager.post('imports/preview', { format: 'EXCEL', targetType: 'RISK', content: sheet, sheetName: 'Risks', mapping });
  await manager.post(`imports/${preview.id}/confirm`);
  await until('the import', async () => ['COMPLETED', 'PARTIAL', 'COMPLETED_WITH_ERRORS'].includes((await manager.get(`imports/${preview.id}`)).status));
  assert.equal((await manager.get('risks?q=Supplier')).data.length, 1);
  assert.ok((await readWorkbook(await manager.get('exports/risks/excel'))).length >= 2);

  // What each person sees
  for (const person of Object.values(team)) { await person.get('workspace/counts'); await person.get('notifications'); await person.get('notification-preferences'); }
  for (const person of [owner, manager, risk, auditor, control, author, approver, employee]) for (const path of ['home', 'my-work', 'approvals', 'policy-library', 'my/training', 'my/questionnaires', 'employee-reports', 'tasks', 'evidence', 'assessments', `calendar/events?from=${day(-40)}&to=${day(60)}`]) await person.get(path);
  for (const path of ['risks', 'findings', 'vendors', 'assets', 'controls', 'audits', 'search?q=access', 'exports/risks/csv', 'reports']) for (const person of [employee, vendor, external]) await person.get(path, 403);
  await vendor.get(`/files/${fileId}/status`, 404).catch(() => vendor.get(`/files/${fileId}/status`, 403));
  assert.ok((await manager.get('search?q=access')).total >= 3);
  for (const type of ['members', 'controls', 'implementations', 'requirements', 'editions', 'risks', 'assets', 'vendors', 'findings', 'tasks', 'evidence', 'approved-evidence', 'policies', 'programs', 'audits', 'assessments', 'business-units']) await manager.get(`lookups/${type}?q=a`);
  const opened = [`programs/${program.id}`, `programs/${program.id}/score-explanation`, 'programs/options', `risks/${threat.id}`, `risks/${threat.id}/workspace`, 'risk-scale', `risk-acceptances/${acceptance.id}`, `assets/${asset.id}`, `assets/${asset.id}/relationships`, `vendors/${supplier.id}`, `vendors/${supplier.id}/workspace`, `vendors/${supplier.id}/documents`, `vendor-assessments/${questionnaire.id}`, 'vendor-questionnaire-templates', `vendor-questionnaire-templates/${form.id}`, `findings/${finding.id}`, `capas/${capa.id}`, 'capas', `tasks/${task.id}`, `audits/${audit.id}`, `audits/${audit.id}/workspace`, `audits/${audit.id}/requests`, `policies/${policy.id}`, `policies/${policy.id}/content`, `policies/${policy.id}/versions`, `policy-versions/${draft.id}`, 'policies', 'policy-templates', `assessments/${assessment.id}`, 'assessment-templates', `evidence/${evidence.id}`, 'evidence-requests', `frameworks/${framework.id}`, `frameworks/${framework.id}/versions`, `framework-versions/${edition.id}/requirements`, 'frameworks', `controls/${controls[0].id}`, `control-implementations/${implementation}/review`, 'training-assignments', 'imports', 'business-units', 'departments', 'locations', 'integrations', 'automated-checks', 'tags', `versions/Risk/${threat.id}`, 'risks/options', 'assets/options', 'vendors/options', 'findings/options', 'tasks/options', 'audits/options', 'policies/options', 'departments/options', 'framework-migrations/options'];
  for (const path of opened) await manager.get(path);
  for (const type of ['risks', 'controls', 'assessments', 'findings', 'tasks', 'assets', 'vendors', 'evidence']) for (const format of ['csv', 'excel']) await manager.get(`exports/${type}/${format}`);
  for (const path of ['audit-logs', 'workflows', 'admin/settings', 'admin/roles', 'admin/users', 'admin/support-access', 'admin/mfa-resets', 'platform/health', `/invitations?organizationId=${organizationId}`, 'organizations', '/files/limits', '/files/retention/eligible', '/auth/sessions']) await owner.get(path);
  for (const type of ['GAP_ASSESSMENT', 'COMPLIANCE_STATUS', 'EXECUTIVE_SUMMARY', 'RISK_TREATMENT', 'AUDIT', 'FINDINGS', 'CAPA', 'EVIDENCE_INVENTORY', 'CONTROL_IMPLEMENTATION', 'VENDOR_RISK', 'POLICY_STATUS', 'ASSET_INVENTORY', 'CERTIFICATION_READINESS', 'STATEMENT_OF_APPLICABILITY']) await manager.post('reports', { type, scope: ['COMPLIANCE_STATUS', 'GAP_ASSESSMENT', 'CERTIFICATION_READINESS', 'STATEMENT_OF_APPLICABILITY'].includes(type) ? { programId: program.id } : {}, filters: {}, idempotencyKey: randomUUID() });
  await until('every report', async () => { const all = await manager.get('reports'), rows = all.data ?? all; assert.ok(!rows.some(row => row.status === 'FAILED'), JSON.stringify(rows.filter(row => row.status === 'FAILED'))); return rows.length >= 15 && rows.every(row => row.status === 'COMPLETED'); }, 60_000);

  // Account
  await employee.post('/auth/password', { currentPassword: 'wrong password here', newPassword: 'another long password 42' }, 400);
  await employee.post('/auth/sessions/revoke-others');
  await manager.put('notification-preferences', { channels: ['IN_APP', 'EMAIL'], frequency: 'IMMEDIATE', timezone: 'Europe/Amsterdam' });
  await owner.post('comments', { resourceType: 'Task', resourceId: task.id, visibility: 'INTERNAL', body: 'Please confirm the date.', mentionIds: [manager.id] });
  await until('the notification email', () => mails.some(mail => mail.to?.includes(manager.email) && !mail.text.includes('accept-invitation')), 45_000);

  // Details the pages build on
  assert.ok((await risk.get(`assets/${asset.id}/workspace`)).risks.some(row => row.id === threat.id));
  await manager.call('DELETE', `tasks/${task.id}/links`, { kind: 'SCHEDULE' });
  const company = await owner.get(`organizations/${organizationId}`);
  const named = await owner.patch(`organizations/${organizationId}`, { version: company.version, industry: 'Health care', contacts: [{ name: 'Front desk', phone: '+31 10 555 0100' }] });
  assert.equal((await owner.patch(`organizations/${organizationId}`, { version: named.version, industry: null })).industry, null);
  assert.equal((await owner.get(`organizations/${organizationId}`)).contacts[0].name, 'Front desk');
  assert.ok((await owner.get('audit-logs')).some(row => row.actorName));

  // Platform staff see nothing until the owner agrees, and nothing once it ends
  await manager.get('platform/organizations', 403);
  await state.db.query('INSERT INTO "PlatformAdministrator"("userId") SELECT "userId" FROM "OrganizationMembership" WHERE "id"=$1', [employee.id]);
  const asked = await employee.post('platform/support-access', { organizationId, resources: ['users'], reason: 'Looking into a sign-in problem.', expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
  await employee.get(`platform/support-access/${asked.id}/users`, 403);
  await owner.post(`admin/support-access/${asked.id}/decision`, { status: 'APPROVED' });
  assert.ok((await employee.get(`platform/support-access/${asked.id}/users`)).length > 3);
  await employee.get(`platform/support-access/${asked.id}/settings`, 403);
  await owner.get(`platform/support-access/${asked.id}/users`, 403);
  await owner.post(`admin/support-access/${asked.id}/revoke`);
  await employee.get(`platform/support-access/${asked.id}/users`, 403);
  const other = await owner.post('organizations', { name: 'Northwind Labs', timezone: 'UTC' });
  await employee.post(`platform/organizations/${other.id}/disable`, { reason: 'Contract ended.' });
  await employee.post(`platform/organizations/${other.id}/enable`);
  assert.equal((await employee.get('platform/support-access')).length, 1);
  Object.assign(ids, { unit: unit.id, department: department.id, location: place.id, framework: framework.id, edition: edition.id, requirement: requirements[0].id, control: controls[0].id, implementation, program: program.id, evidence: evidence.id, template: template.id, assessment: assessment.id, asset: asset.id, risk: threat.id, acceptance: acceptance.id, workflow: flow.id, vendor: supplier.id, questionnaire: questionnaire.id, form: form.id, policy: policy.id, policyVersion: draft.id, audit: audit.id, finding: finding.id, capa: capa.id, task: task.id, report: queued.id, import: preview.id });
  return ids;
}

let state, failed = false;
function explain(error) {
  failed = true;
  console.error([error.message, ...error.stack.split('\n').filter(line => line.includes('end-to-end')).slice(0, 4), ...(state?.log ?? []).filter(line => /"level":(5|6)|"level":"(error|fatal)|stopped/i.test(line)).slice(-3).map(line => line.slice(0, 1200))].join('\n'));
}
const stop = async () => {
  for (const child of children) child.kill();
  for (const server of servers) server.close();
  await state?.db.end();
  await delay(500);
  rmSync(uploads, { recursive: true, force: true });
};
try {
  state = await start();
  const cast = await people();
  let ids = {};
  try { ids = await walk(cast); }
  catch (error) { explain(error); }
  const problems = state.log.filter(line => line.startsWith('worker') && /failed|could not|stopped/i.test(line));
  if (problems.length) { failed = true; console.error([...new Set(problems.map(line => line.replace(/"time":[^,]*,?/, '')))].join('\n').slice(0, 3000)); }
  if (!failed) console.log(`The end-to-end run passed: ${steps} requests as ${Object.keys(cast.team).length} people.`);
  if (SERVE) {
    if (env.E2E_STATE) writeFileSync(env.E2E_STATE, JSON.stringify({ base, password: PASSWORD, organizationId: cast.organizationId, ids, people: Object.fromEntries(Object.entries(cast.team).map(([key, person]) => [key, { email: person.email, id: person.id, role: person.role }])) }, null, 1));
    console.log(`Serving at ${base}. Press Ctrl+C to stop.`);
    await new Promise(resolve => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
  }
} catch (error) { explain(error); }
finally { await stop(); }
process.exitCode = failed ? 1 : 0;
