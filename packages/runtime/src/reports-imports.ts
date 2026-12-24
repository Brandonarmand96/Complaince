import { randomUUID } from 'node:crypto';
import type { Database } from './database.js';
import { captureScore } from './scoring-dashboard.js';
import { hasAny, isStaff, requireAny, resolveTenantContext, TenantAccessDenied, type PermissionKeyList } from './authorization.js';
import { readWorkbook, safeCell, tablePdf, type Row } from './documents.js';
import { notify } from './notify.js';

export { safeCell };
export class ImportParseError extends Error {}

export const REPORT_TYPES = ['GAP_ASSESSMENT', 'COMPLIANCE_STATUS', 'EXECUTIVE_SUMMARY', 'RISK_REGISTER', 'RISK_TREATMENT', 'AUDIT', 'FINDINGS', 'CAPA', 'EVIDENCE_INVENTORY', 'CONTROL_IMPLEMENTATION', 'VENDOR_RISK', 'POLICY_STATUS', 'ASSET_INVENTORY', 'CERTIFICATION_READINESS', 'STATEMENT_OF_APPLICABILITY'] as const;
export const REPORT_TITLES: Record<typeof REPORT_TYPES[number], string> = {
  GAP_ASSESSMENT: 'Gap assessment', COMPLIANCE_STATUS: 'Compliance status', EXECUTIVE_SUMMARY: 'Executive summary', RISK_REGISTER: 'Risk register', RISK_TREATMENT: 'Risk treatment plan', AUDIT: 'Audits', FINDINGS: 'Findings', CAPA: 'Corrective actions',
  EVIDENCE_INVENTORY: 'Evidence inventory', CONTROL_IMPLEMENTATION: 'Control status', VENDOR_RISK: 'Vendor risk', POLICY_STATUS: 'Policy status', ASSET_INVENTORY: 'Asset inventory', CERTIFICATION_READINESS: 'Certification readiness', STATEMENT_OF_APPLICABILITY: 'Statement of applicability',
};

export function csvExport(rows: Row[]) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const cell = (value: unknown) => `"${safeCell(value).replace(/"/g, '""')}"`;
  return [headers.map(cell).join(','), ...rows.map(row => headers.map(header => cell(row[header])).join(','))].join('\r\n');
}

/** Reads CSV as RFC 4180 describes it, so a quoted field may hold commas, quotes and line breaks. */
export function parseCsv(text: string, maxRows = 5000) {
  if (Buffer.byteLength(text) > 5_000_000) throw new ImportParseError('CSV exceeds the 5 MB limit.');
  const source = text.replace(/^\uFEFF/, '');
  const table: string[][] = [];
  let row: string[] = [], value = '', quoted = false;
  const endRow = () => { row.push(value); value = ''; if (row.length > 1 || row[0] !== '') table.push(row); row = []; if (table.length > maxRows + 1) throw new ImportParseError(`CSV exceeds ${maxRows} rows.`); };
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) { if (character !== '"') value += character; else if (source[index + 1] === '"') { value += '"'; index++; } else quoted = false; }
    else if (character === '"' && value === '') quoted = true;
    else if (character === ',') { row.push(value); value = ''; }
    else if (character === '\n') endRow();
    else if (character !== '\r') value += character;
  }
  if (quoted) throw new ImportParseError('CSV contains an unterminated quoted field.');
  if (value !== '' || row.length) endRow();
  const headers = (table.shift() ?? []).map(header => header.trim());
  return table.map((cells, index) => {
    if (cells.length !== headers.length) throw new ImportParseError(`Row ${index + 2} has ${cells.length} columns; expected ${headers.length}.`);
    return Object.fromEntries(headers.map((header, column) => [header, cells[column]])) as Row;
  });
}
export function parseJson(text: string) {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new ImportParseError('JSON is malformed.'); }
  if (!Array.isArray(value) || value.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new ImportParseError('JSON must be an array of objects.');
  if (value.length > 5000) throw new ImportParseError('JSON exceeds 5000 rows.');
  return value as Row[];
}
export async function parseExcel(base64: string, sheet?: string) {
  try { return await readWorkbook(Buffer.from(base64, 'base64'), sheet || undefined); }
  catch (error) { throw new ImportParseError(error instanceof Error && /sheet|rows/i.test(error.message) ? error.message : 'This is not a readable Excel workbook (.xlsx).'); }
}

const person = (alias: string, membership: string) => `LEFT JOIN "OrganizationMembership" ${alias}m ON ${alias}m."id"=${membership} LEFT JOIN "User" ${alias} ON ${alias}."id"=${alias}m."userId"`;
const readiness = `SELECT p."name" AS "Program",f."name"||' '||v."versionIdentifier" AS "Framework",p."stage" AS "Stage",COALESCE(ROUND(s."score")::text||'%','Not scored') AS "Score",s."createdAt" AS "Scored on",p."endDate" AS "Target date"
  FROM "ComplianceProgram" p JOIN "FrameworkVersion" v ON v."id"=p."frameworkVersionId" JOIN "Framework" f ON f."id"=v."frameworkId" LEFT JOIN LATERAL (SELECT "score","createdAt" FROM "ScoreSnapshot" WHERE "programId"=p."id" AND "kind"='READINESS' ORDER BY "createdAt" DESC LIMIT 1) s ON TRUE WHERE p."organizationId"=$1 ORDER BY p."name"`;
/** What each report prints. Column names are what the reader sees. */
const SOURCES: Record<typeof REPORT_TYPES[number], string> = {
  GAP_ASSESSMENT: `SELECT p."name" AS "Program",r."reference" AS "Requirement",LEFT(r."description",240) AS "What it asks",COALESCE(string_agg(DISTINCT c."reference",', '),'None') AS "Controls",
    CASE WHEN bool_or(i."status"='IMPLEMENTED') THEN 'Met' WHEN bool_or(i."status"='PARTIAL') THEN 'Partly met' ELSE 'Gap' END AS "Result"
    FROM "ComplianceProgram" p JOIN "FrameworkRequirement" r ON r."frameworkVersionId"=p."frameworkVersionId" LEFT JOIN ("ControlRequirementMapping" m JOIN "ControlImplementation" i ON i."id"=m."controlImplementationId" AND i."organizationId"=$1 AND m."approvalStatus"='APPROVED' JOIN "UnifiedControl" c ON c."id"=i."controlId") ON m."requirementId"=r."id"
    WHERE p."organizationId"=$1 AND p."status" NOT IN ('ARCHIVED') GROUP BY p."name",r."id" ORDER BY p."name",r."reference"`,
  COMPLIANCE_STATUS: readiness,
  EXECUTIVE_SUMMARY: `SELECT * FROM (VALUES (1,'Active programs',(SELECT COUNT(*) FROM "ComplianceProgram" WHERE "organizationId"=$1 AND "status"='ACTIVE')),(2,'Controls in place',(SELECT COUNT(*) FROM "ControlImplementation" WHERE "organizationId"=$1 AND "status"='IMPLEMENTED')),(3,'Controls not in place',(SELECT COUNT(*) FROM "ControlImplementation" WHERE "organizationId"=$1 AND "status" IN ('PLANNED','PARTIAL'))),
    (4,'Open findings',(SELECT COUNT(*) FROM "Finding" WHERE "organizationId"=$1 AND "status"<>'CLOSED')),(5,'High and critical risks after controls',(SELECT COUNT(*) FROM "Risk" WHERE "organizationId"=$1 AND "residualScore">=10)),(6,'Overdue tasks',(SELECT COUNT(*) FROM "Task" WHERE "organizationId"=$1 AND "dueDate"<CURRENT_DATE AND "status" NOT IN ('COMPLETED','CANCELED'))),
    (7,'Approved evidence that is current',(SELECT COUNT(*) FROM "Evidence" WHERE "organizationId"=$1 AND "status"='APPROVED' AND ("validUntil" IS NULL OR "validUntil">=CURRENT_DATE))),(8,'Published policies',(SELECT COUNT(*) FROM "Policy" WHERE "organizationId"=$1 AND "status"='PUBLISHED'))) x("#","Measure","Count") ORDER BY 1`,
  RISK_REGISTER: `SELECT r."reference" AS "Reference",r."title" AS "Risk",r."category" AS "Category",o."displayName" AS "Owner",r."inherentScore" AS "Before controls",r."residualScore" AS "After controls",r."status" AS "Status",r."reviewDate" AS "Review by" FROM "Risk" r ${person('o', 'r."ownerMembershipId"')} WHERE r."organizationId"=$1 ORDER BY r."residualScore" DESC NULLS LAST,r."reference"`,
  RISK_TREATMENT: `SELECT r."reference"||' '||r."title" AS "Risk",t."option" AS "Decision",o."displayName" AS "Owner",t."successCriteria" AS "Done when",t."residualTarget" AS "Target score",t."dueDate" AS "Due",t."status" AS "Status" FROM "RiskTreatment" t JOIN "Risk" r ON r."id"=t."riskId" ${person('o', 't."ownerMembershipId"')} WHERE r."organizationId"=$1 ORDER BY t."dueDate" NULLS LAST`,
  AUDIT: `SELECT a."title" AS "Audit",a."type" AS "Type",o."displayName" AS "Lead",a."startDate" AS "Starts",a."endDate" AS "Ends",a."status" AS "Status",(SELECT COUNT(*) FROM "AuditTest" t WHERE t."auditId"=a."id") AS "Tests",(SELECT COUNT(*) FROM "Finding" f JOIN "AuditTest" t ON t."id"=f."sourceId" WHERE t."auditId"=a."id") AS "Findings" FROM "Audit" a ${person('o', 'a."leadAuditorMembershipId"')} WHERE a."organizationId"=$1 ORDER BY a."startDate" DESC NULLS LAST`,
  FINDINGS: `SELECT f."title" AS "Finding",f."type" AS "Source",f."severity" AS "Severity",o."displayName" AS "Owner",f."status" AS "Status",f."dueDate" AS "Due",f."rootCause" AS "Cause" FROM "Finding" f ${person('o', 'f."ownerMembershipId"')} WHERE f."organizationId"=$1 ORDER BY f."status"='CLOSED',f."dueDate" NULLS LAST`,
  CAPA: `SELECT c."title" AS "Corrective action",f."title" AS "Finding",o."displayName" AS "Owner",c."status" AS "Status",c."dueDate" AS "Due",(SELECT COUNT(*) FILTER (WHERE x."status"='COMPLETED')||' of '||COUNT(*) FROM "CapaAction" x WHERE x."capaId"=c."id") AS "Actions done" FROM "Capa" c JOIN "Finding" f ON f."id"=c."findingId" ${person('o', 'c."ownerMembershipId"')} WHERE c."organizationId"=$1 ORDER BY c."dueDate" NULLS LAST`,
  EVIDENCE_INVENTORY: `SELECT e."title" AS "Evidence",e."type" AS "Type",e."classification" AS "Classification",o."displayName" AS "Owner",e."status" AS "Status",e."collectedAt" AS "Collected",e."validUntil" AS "Valid until",e."currentVersion" AS "Version" FROM "Evidence" e ${person('o', 'e."ownerMembershipId"')} WHERE e."organizationId"=$1 ORDER BY e."validUntil" NULLS LAST,e."title"`,
  CONTROL_IMPLEMENTATION: `SELECT c."reference" AS "Reference",c."title" AS "Control",c."type" AS "Type",i."status" AS "Status",i."reviewStatus" AS "Review",(SELECT string_agg(u."displayName",', ') FROM "ControlOwner" o JOIN "OrganizationMembership" m ON m."id"=o."membershipId" JOIN "User" u ON u."id"=m."userId" WHERE o."controlImplementationId"=i."id" AND o."role"='PRIMARY') AS "Owner",c."frequency" AS "How often" FROM "ControlImplementation" i JOIN "UnifiedControl" c ON c."id"=i."controlId" WHERE i."organizationId"=$1 ORDER BY c."reference"`,
  VENDOR_RISK: `SELECT v."name" AS "Vendor",v."service" AS "Service",o."displayName" AS "Owner",COALESCE(v."classificationTier",'Not classified') AS "Tier",(SELECT COALESCE(a."scoreOverride",a."score") FROM "VendorAssessment" a WHERE a."vendorId"=v."id" AND a."status"='APPROVED' ORDER BY a."createdAt" DESC LIMIT 1) AS "Last score",v."contractEndDate" AS "Contract ends",v."assessmentRenewalDate" AS "Next review" FROM "Vendor" v ${person('o', 'v."businessOwnerMembershipId"')} WHERE v."organizationId"=$1 ORDER BY v."name"`,
  POLICY_STATUS: `SELECT p."number" AS "Number",p."title" AS "Policy",p."category" AS "Category",o."displayName" AS "Owner",p."status" AS "Status",p."effectiveDate" AS "In force from",p."reviewDate" AS "Review by",(SELECT COUNT(a."id")||' of '||COUNT(*) FROM "PolicyAcknowledgmentRequirement" q JOIN "PolicyVersion" v ON v."id"=q."policyVersionId" AND v."archivedAt" IS NULL LEFT JOIN "PolicyAcknowledgment" a ON a."policyVersionId"=q."policyVersionId" AND a."membershipId"=q."membershipId" WHERE v."policyId"=p."id") AS "Confirmed reading" FROM "Policy" p ${person('o', 'p."ownerMembershipId"')} WHERE p."organizationId"=$1 ORDER BY p."number"`,
  ASSET_INVENTORY: `SELECT a."name" AS "Asset",a."type" AS "Type",o."displayName" AS "Owner",a."classification" AS "Classification",a."criticality" AS "Criticality",a."environment" AS "Environment",a."lifecycleStatus" AS "Status" FROM "Asset" a ${person('o', 'a."ownerMembershipId"')} WHERE a."organizationId"=$1 ORDER BY a."name"`,
  CERTIFICATION_READINESS: readiness,
  STATEMENT_OF_APPLICABILITY: `SELECT p."name" AS "Program",c."reference" AS "Reference",c."title" AS "Control",x."applicability" AS "Applies",x."rationale" AS "Reason",i."status" AS "Status" FROM "ProgramControlApplicability" x JOIN "ComplianceProgram" p ON p."id"=x."programId" JOIN "ControlImplementation" i ON i."id"=x."controlImplementationId" JOIN "UnifiedControl" c ON c."id"=i."controlId" WHERE p."organizationId"=$1 ORDER BY p."name",c."reference"`,
};
export async function renderReport(type: string, snapshot: { rows?: Row[]; title?: string; organization?: string; color?: string | null; logo?: string | null }) {
  const rows = (snapshot.rows ?? []).map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 10) : value])));
  return { pdf: await tablePdf({ title: snapshot.title ?? REPORT_TITLES[type as typeof REPORT_TYPES[number]] ?? type, organization: snapshot.organization, color: snapshot.color, logo: snapshot.logo, rows }) };
}

export interface ImportColumn { key: string; label: string; required?: boolean; values?: readonly string[]; kind?: 'person' | 'date'; example?: string }
const LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const IMPORT_TARGETS: Record<string, { label: string; permissions: PermissionKeyList; columns: ImportColumn[] }> = {
  RISK: { label: 'Risks', permissions: ['risks:manage', 'compliance:manage'], columns: [{ key: 'reference', label: 'Reference', required: true, example: 'R-101' }, { key: 'title', label: 'Title', required: true, example: 'Laptop theft' }, { key: 'category', label: 'Category', values: ['STRATEGIC', 'OPERATIONAL', 'FINANCIAL', 'COMPLIANCE', 'CYBERSECURITY', 'PRIVACY', 'THIRD_PARTY', 'OTHER'], example: 'CYBERSECURITY' }, { key: 'threat', label: 'What could happen', required: true, example: 'A laptop is stolen' }, { key: 'vulnerability', label: 'Why it could happen', required: true, example: 'Disks are not encrypted' }, { key: 'owner', label: 'Owner email', required: true, kind: 'person', example: 'name@example.com' }, { key: 'reviewDate', label: 'Review by', kind: 'date', example: '2027-01-31' }] },
  ASSET: { label: 'Assets', permissions: ['risks:manage', 'compliance:manage'], columns: [{ key: 'name', label: 'Name', required: true, example: 'Payroll server' }, { key: 'type', label: 'Type', required: true, values: ['HARDWARE', 'SOFTWARE', 'DATA', 'SERVICE', 'FACILITY', 'OTHER'], example: 'HARDWARE' }, { key: 'owner', label: 'Owner email', required: true, kind: 'person', example: 'name@example.com' }, { key: 'classification', label: 'Classification', values: ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'], example: 'INTERNAL' }, { key: 'criticality', label: 'Criticality', values: LEVELS, example: 'MEDIUM' }] },
  VENDOR: { label: 'Vendors', permissions: ['risks:manage', 'compliance:manage'], columns: [{ key: 'name', label: 'Name', required: true, example: 'Northwind Hosting' }, { key: 'service', label: 'Service', required: true, example: 'Cloud hosting' }, { key: 'owner', label: 'Owner email', required: true, kind: 'person', example: 'name@example.com' }, { key: 'contractEndDate', label: 'Contract ends', kind: 'date', example: '2027-06-30' }] },
  CONTROL: { label: 'Controls', permissions: ['controls:manage', 'compliance:manage'], columns: [{ key: 'reference', label: 'Reference', required: true, example: 'AC-01' }, { key: 'title', label: 'Title', required: true, example: 'Access review' }, { key: 'objective', label: 'Objective', required: true, example: 'Only current staff have access' }, { key: 'type', label: 'Type', values: ['PREVENTIVE', 'DETECTIVE', 'CORRECTIVE', 'DIRECTIVE'], example: 'PREVENTIVE' }, { key: 'category', label: 'Category', example: 'Access control' }, { key: 'frequency', label: 'How often', values: ['CONTINUOUS', 'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUALLY', 'EVENT_DRIVEN'], example: 'QUARTERLY' }] },
};
const simple = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Matches the file's headings to our columns, using the mapping the person chose where there is one. */
export function mapRows(rows: Row[], columns: ImportColumn[], mapping: Record<string, string>) {
  const headers = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const from = new Map<string, string>();
  for (const [header, key] of Object.entries(mapping)) if (key) from.set(key, header);
  for (const column of columns) if (!from.has(column.key)) { const match = headers.find(header => !(header in mapping) && [simple(column.key), simple(column.label)].includes(simple(header))); if (match) from.set(column.key, match); }
  return { headers, mapping: Object.fromEntries([...from].map(([key, header]) => [header, key])), rows: rows.map(row => Object.fromEntries(columns.map(column => [column.key, String(row[from.get(column.key) ?? ''] ?? '').trim()]))) };
}
export function checkRow(row: Record<string, string>, columns: ImportColumn[], people: Map<string, string>) {
  for (const column of columns) {
    const value = row[column.key] ?? '';
    if (!value) { if (column.required) return `${column.label} is missing.`; continue; }
    if (column.values) { const code = value.toUpperCase().replace(/[\s-]+/g, '_'); if (!column.values.includes(code)) return `${column.label} "${value}" is not one of ${column.values.join(', ')}.`; row[column.key] = code; }
    if (column.kind === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)))) return `${column.label} must look like 2027-01-31.`;
    if (column.kind === 'person' && !people.has(value.toLowerCase())) return `${column.label}: ${value} is not an active member.`;
  }
  return null;
}
export async function memberDirectory(db: Database, organizationId: string) {
  const result = await db.query(`SELECT m."id",u."normalizedEmail" AS email FROM "OrganizationMembership" m JOIN "User" u ON u."id"=m."userId" WHERE m."organizationId"=$1 AND m."status"='ACTIVE'`, [organizationId]);
  return new Map<string, string>(result.rows.map(row => [row.email, row.id]));
}

const REPORT_PERMISSIONS: PermissionKeyList = ['reports:read', 'compliance:manage', 'risks:manage', 'audits:manage', 'controls:manage'];
export function reportImportStore(db: Database) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  return {
    async createReport(userId: string, sessionId: string, input: { type: string; scope: Record<string, unknown>; filters: Record<string, unknown>; idempotencyKey: string }) {
      const context = await ctx(userId, sessionId);
      requireAny(context, ...REPORT_PERMISSIONS);
      const type = input.type as typeof REPORT_TYPES[number];
      if (!SOURCES[type]) throw new ImportParseError('Unsupported report type.');
      if (['COMPLIANCE_STATUS', 'CERTIFICATION_READINESS', 'EXECUTIVE_SUMMARY'].includes(type)) for (const program of (await db.query(`SELECT "id" FROM "ComplianceProgram" WHERE "organizationId"=$1 AND "status"='ACTIVE'`, [context.organizationId])).rows) await captureScore(db.query.bind(db) as Database['query'], context.organizationId, program.id);
      const rows = await db.query(SOURCES[type], [context.organizationId]);
      const organization = await db.query('SELECT o."name",s."brandColor",s."logoDataUrl" FROM "Organization" o LEFT JOIN "OrganizationSettings" s ON s."organizationId"=o."id" WHERE o."id"=$1', [context.organizationId]);
      const result = await db.query(`INSERT INTO "Report"("id","organizationId","requesterMembershipId","type","scope","filters","sourceSnapshot","idempotencyKey") VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT("organizationId","requesterMembershipId","idempotencyKey") DO UPDATE SET "idempotencyKey"=EXCLUDED."idempotencyKey" RETURNING "id","type","status","filename","error","createdAt","updatedAt"`,
      [randomUUID(), context.organizationId, context.membershipId, type, JSON.stringify(input.scope), JSON.stringify(input.filters), JSON.stringify({ rows: rows.rows, title: REPORT_TITLES[type], organization: organization.rows[0].name, color: organization.rows[0].brandColor, logo: organization.rows[0].logoDataUrl }), input.idempotencyKey]);
      return result.rows[0];
    },
    async reports(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      return (await db.query('SELECT "id","type","status","filename","error","createdAt","updatedAt" FROM "Report" WHERE "organizationId"=$1 AND "requesterMembershipId"=$2 ORDER BY "createdAt" DESC LIMIT 100', [context.organizationId, context.membershipId])).rows;
    },
    async download(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId);
      const result = await db.query(`SELECT "artifact","contentType","filename" FROM "Report" WHERE "id"=$1 AND "organizationId"=$2 AND "requesterMembershipId"=$3 AND "status"='COMPLETED'`, [id, context.organizationId, context.membershipId]);
      if (!result.rowCount) throw new TenantAccessDenied();
      return result.rows[0];
    },
    async importTargets(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      return Object.entries(IMPORT_TARGETS).filter(([, target]) => hasAny(context, ...target.permissions)).map(([key, { label, columns }]) => ({ key, label, columns }));
    },
    async preview(userId: string, sessionId: string, input: { format: string; targetType: string; content: unknown; sheetName?: string; mapping?: Record<string, string> }) {
      const context = await ctx(userId, sessionId);
      const target = IMPORT_TARGETS[input.targetType];
      if (!target) throw new ImportParseError('Unsupported import target. Invite people from the Users page.');
      requireAny(context, ...target.permissions);
      const source = input.format === 'CSV' ? parseCsv(String(input.content ?? '')) : input.format === 'JSON' ? parseJson(String(input.content ?? '')) : await parseExcel(String(input.content ?? ''), input.sheetName);
      if (!source.length) throw new ImportParseError('The file has headings but no rows.');
      const mapped = mapRows(source, target.columns, input.mapping ?? {});
      const people = await memberDirectory(db, context.organizationId);
      const errors = mapped.rows.flatMap((row, index) => { const message = checkRow(row, target.columns, people); return message ? [{ row: index + 2, message }] : []; });
      const result = await db.query('INSERT INTO "ImportSession"("id","organizationId","requesterMembershipId","format","targetType","sheetName","mapping","sourceRows","previewRows","errors") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING "id","format","targetType","mapping","previewRows","errors","status"',
        [randomUUID(), context.organizationId, context.membershipId, input.format, input.targetType, input.sheetName ?? null, JSON.stringify(mapped.mapping), JSON.stringify(source), JSON.stringify(mapped.rows), JSON.stringify(errors)]);
      return { ...result.rows[0], headers: mapped.headers, rowCount: mapped.rows.length, previewRows: mapped.rows.slice(0, 50) };
    },
    /** Rows with errors are skipped and listed in the result. */
    async confirm(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId);
      const result = await db.query(`UPDATE "ImportSession" SET "status"='QUEUED',"updatedAt"=NOW() WHERE "id"=$1 AND "organizationId"=$2 AND "requesterMembershipId"=$3 AND "status"='PREVIEW' AND jsonb_array_length("errors")<jsonb_array_length("previewRows") RETURNING "id","status","targetType"`, [id, context.organizationId, context.membershipId]);
      if (!result.rowCount) throw new ImportParseError('Fix the file first. None of its rows can be imported.');
      return result.rows[0];
    },
    async importResult(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId);
      const result = await db.query('SELECT "id","format","targetType","status","errors","createdCount","skippedCount","failedCount","createdAt","updatedAt" FROM "ImportSession" WHERE "id"=$1 AND "organizationId"=$2 AND "requesterMembershipId"=$3', [id, context.organizationId, context.membershipId]);
      if (!result.rowCount) throw new TenantAccessDenied();
      return result.rows[0];
    },
    async imports(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      if (!isStaff(context)) throw new TenantAccessDenied();
      return (await db.query(`SELECT "id","format","targetType","status","createdCount","skippedCount","failedCount","createdAt" FROM "ImportSession" WHERE "organizationId"=$1 AND "requesterMembershipId"=$2 AND "status"<>'PREVIEW' ORDER BY "createdAt" DESC LIMIT 50`, [context.organizationId, context.membershipId])).rows;
    },
  };
}

export async function processReports(db: Database) {
  const queued = await db.query(`UPDATE "Report" SET "status"='RUNNING',"updatedAt"=NOW() WHERE "id" IN (SELECT "id" FROM "Report" WHERE "status"='QUEUED' OR ("status"='RUNNING' AND "updatedAt"<NOW()-INTERVAL '10 minutes') ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 10) RETURNING *`);
  for (const report of queued.rows) {
    try {
      const output = await renderReport(report.type, report.sourceSnapshot);
      await db.query(`UPDATE "Report" SET "status"='COMPLETED',"artifact"=$2,"contentType"='application/pdf',"filename"=$3,"updatedAt"=NOW() WHERE "id"=$1`, [report.id, output.pdf, `${report.type.toLowerCase().replace(/_/g, '-')}-${new Date().toISOString().slice(0, 10)}.pdf`]);
      await notify(db.query.bind(db) as Database['query'], { organizationId: report.organizationId, to: report.requesterMembershipId, category: 'REPORT', title: 'Your report is ready', body: REPORT_TITLES[report.type as typeof REPORT_TYPES[number]] ?? report.type, resourceType: 'Report', resourceId: report.id, url: '/reports', key: `report:${report.id}` });
    } catch (error) {
      await db.query(`UPDATE "Report" SET "status"='FAILED',"error"=$2,"updatedAt"=NOW() WHERE "id"=$1`, [report.id, error instanceof Error ? error.message : 'Render failed']);
    }
  }
  return queued.rows.length;
}
