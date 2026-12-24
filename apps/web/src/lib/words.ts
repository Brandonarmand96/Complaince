/** Turns stored codes into the words people read, and picks the colour that goes with them. */
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'off';
const WORDS: Record<string, string> = {
  TODO: 'To do', PENDING_REVIEW: 'Waiting for review', PENDING_APPROVAL: 'Waiting for approval', IN_REVIEW: 'In review', CHANGES_REQUESTED: 'Needs changes', CORRECTIVE_PLAN: 'Planning the fix', REMEDIATION: 'Being fixed', VERIFICATION: 'Being verified',
  EFFECTIVENESS_REVIEW: 'Checking it worked', IMPLEMENTING: 'In progress', NOT_STARTED: 'Not tested', PARTIAL: 'Partly in place', IMPLEMENTED: 'In place', NOT_APPLICABLE: 'Not applicable', SELF: 'Self-assessment', SELF_ASSESSMENT: 'Self-assessment',
  YES_NO: 'Yes or no', MULTIPLE_CHOICE: 'One choice', FREE_TEXT: 'Text', TEXT: 'Text', NUMERIC: 'Number', FILE_UPLOAD: 'File', RISK_RATING: 'Risk level', COMPLIANCE_STATUS: 'Compliance level', ANNUALLY: 'Yearly', EVENT_DRIVEN: 'When something happens',
  FIVE_WHYS: 'Five whys', FISHBONE: 'Fishbone', FAULT_TREE: 'Fault tree', PROCESS_MAP: 'Process map', CUSTOM: 'Yours', GLOBAL: 'Library', UNTESTED: 'Not tested', DEGRADED: 'Needs attention', HOSTED_ON: 'Runs on', LOCATED_IN: 'Is located in', CONNECTED_TO: 'Is connected to', DEPENDS_ON: 'Depends on',
  THIRD_PARTY: 'Third party', CYBERSECURITY: 'Security', CONTROL_TEST: 'Control test', EVIDENCE_REQUEST: 'Evidence request', CAPA: 'Corrective action', CAPA_ACTION: 'Corrective action', RISK_TREATMENT: 'Risk treatment', AUDIT_REQUEST: 'Audit request', POLICY_READ: 'Policy to read', POLICY_REVISION: 'Policy to change', VENDOR_ASSESSMENT: 'Vendor questionnaire', RISK_ACCEPTANCE: 'Risk acceptance', MAPPING: 'Control mapping', MFA_RESET: 'Two-step reset', SUPPORT: 'Support access', WORKFLOW: 'Sign-off',
  COMPLIANT: 'Met', NONCOMPLIANT: 'Not met', MET: 'Met', FULFILLED: 'Done', REQUESTED: 'Waiting', RECEIVED: 'Received', CANCELED: 'Canceled', ON_HOLD: 'On hold', EXPIRING: 'Expires soon', EXPIRING_SOON: 'Expires soon', PENDING: 'Waiting', CLEAN: 'Clean', INFECTED: 'Blocked, a virus was found', ERROR: 'Could not be checked', LEAD: 'Lead auditor', AUDITEE: 'Answers for the area', APPROVER: 'Approver', PRIMARY: 'Owner', SECONDARY: 'Backup owner', REVIEWER: 'Reviewer',
};
const TONES: Record<Tone, string> = {
  ok: 'APPROVED IMPLEMENTED ACTIVE PUBLISHED COMPLETE COMPLETED CLOSED EFFECTIVE PASS PASSED ACCEPTED FULFILLED RECEIVED CONNECTED CLEAN CURRENT COMPLIANT MET LOW ACTIVE',
  info: 'IN_REVIEW PENDING_REVIEW IN_PROGRESS INVESTIGATING ASSESSMENT VERIFICATION EFFECTIVENESS_REVIEW IMPLEMENTING SUBMITTED REPORTING RUNNING PROCESSING READINESS INVITED REQUESTED QUEUED',
  warn: 'PENDING PENDING_APPROVAL PARTIAL EXPIRING EXPIRING_SOON MEDIUM CORRECTIVE_PLAN REMEDIATION NOT_STARTED ON_HOLD MAINTENANCE DEGRADED LOCKED WAITING',
  bad: 'REJECTED EXPIRED OVERDUE HIGH CRITICAL URGENT FAILED FAIL INEFFECTIVE BLOCKED CHANGES_REQUESTED NONCOMPLIANT INFECTED ERROR SUSPENDED DISCONNECTED',
  off: '',
};
const toneOf = new Map((Object.entries(TONES) as Array<[Tone, string]>).flatMap(([tone, codes]) => codes.split(' ').filter(Boolean).map(code => [code, tone] as const)));
export const tone = (code: string | null | undefined): Tone => toneOf.get(code ?? '') ?? 'off';
export function word(code: string | null | undefined) {
  if (!code) return '';
  if (WORDS[code]) return WORDS[code];
  if (!/^[A-Z][A-Z0-9_]*$/.test(code)) return code;
  const text = code.toLowerCase().replace(/_/g, ' ');
  return text[0].toUpperCase() + text.slice(1);
}
export const choices = (codes: readonly string[]): Array<[string, string]> => codes.map(code => [code, word(code)]);
export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
export const initials = (name: string) => name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();

let format = 'YYYY-MM-DD';
export function setDateFormat(value?: string) { format = value ?? 'YYYY-MM-DD'; }
const two = (value: number) => String(value).padStart(2, '0');
export function date(value: string | Date | null | undefined, empty = 'Not set') {
  if (!value) return empty;
  const plain = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null, at = plain ? null : new Date(value);
  if (at && Number.isNaN(at.getTime())) return empty;
  const [year, month, day] = plain ? plain.slice(1) : [String(at!.getFullYear()), two(at!.getMonth() + 1), two(at!.getDate())];
  return format.replace('YYYY', year).replace('MM', month).replace('DD', day);
}
const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
/** When something happened, in the reader's own time zone. */
export function when(value: string | null | undefined, empty = 'Never') {
  if (!value) return empty;
  const at = new Date(value), days = Math.round((startOfDay(new Date()) - startOfDay(at)) / 86_400_000), time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date(at)}, ${time}`;
}
export const today = () => { const now = new Date(); return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`; };
export function addDays(days: number, from = new Date()) { const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days); return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`; }
export const daysUntil = (value: string) => Math.round((new Date(`${value.slice(0, 10)}T00:00`).getTime() - startOfDay(new Date())) / 86_400_000);
/** A stage, unless the due date says something more urgent. */
export function dueState(due: string | null | undefined, status: string, done = false): string {
  if (!due || done) return status;
  const left = daysUntil(due);
  return left < 0 ? 'OVERDUE' : left <= 7 ? 'DUE_SOON' : status;
}
WORDS.DUE_SOON = 'Due soon'; toneOf.set('DUE_SOON', 'warn');
export const fileSize = (bytes: number | string | null | undefined) => { const size = Number(bytes ?? 0); return size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`; };
