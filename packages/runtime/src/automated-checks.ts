import { randomUUID } from 'node:crypto';
import { transaction, type Database } from './database.js';
import { membersWith, requireAny, resolveTenantContext, TenantAccessDenied } from './authorization.js';
import type { Row } from './documents.js';
import { saveGeneratedFile, type FileConfig } from './files.js';
import { notify } from './notify.js';
export type CheckKey='ADMIN_MFA_ENABLED'|'CLOUD_STORAGE_NOT_PUBLIC'|'BACKUPS_ENABLED'|'AUDIT_LOGS_ENABLED'|'PASSWORD_POLICY_MET'|'CRITICAL_VULNERABILITIES_RESOLVED'|'GITHUB_BRANCH_PROTECTION_ENABLED'|'ENCRYPTION_ENABLED'|'NO_RISKY_PUBLIC_SECURITY_GROUP_PORTS'|'USERS_REVIEWED_RECENTLY';
export type CheckStatus='PASS'|'FAIL'|'UNKNOWN'|'ERROR';
export interface CheckObservation{state?:'OBSERVED'|'UNKNOWN'|'ERROR';observedAt?:string;value?:unknown;error?:string;sourceReference?:string}
export interface CheckEvaluation{status:CheckStatus;reason:string}
const truthy=(value:unknown)=>value===true||value==='ENABLED'||value==='COMPLIANT'||value==='PASS';
export function evaluateAutomatedCheck(key:CheckKey,observations:CheckObservation[],input:{now?:Date;maxAgeMs?:number}={}):CheckEvaluation{const now=input.now??new Date(),maxAge=input.maxAgeMs??86_400_000;if(!observations.length)return{status:'UNKNOWN',reason:'No source observations were available.'};const problem=observations.find(x=>x.state==='ERROR'||x.error);if(problem)return{status:'ERROR',reason:problem.error??'The provider reported an error.'};if(observations.some(x=>x.state==='UNKNOWN'||!x.observedAt||now.getTime()-Date.parse(x.observedAt)>maxAge))return{status:'UNKNOWN',reason:'Source observations are missing or stale.'};const values=observations.map(x=>x.value);let pass=false;switch(key){case'ADMIN_MFA_ENABLED':pass=values.every(v=>{const x=v as Record<string,unknown>;return!x.isAdmin||x.mfaEnrolled===true});break;case'CLOUD_STORAGE_NOT_PUBLIC':pass=values.every(v=>{const x=v as Record<string,unknown>;return x.public!==true&&x.exposure!=='PUBLIC'});break;case'BACKUPS_ENABLED':case'AUDIT_LOGS_ENABLED':case'GITHUB_BRANCH_PROTECTION_ENABLED':case'ENCRYPTION_ENABLED':pass=values.every(truthy);break;case'PASSWORD_POLICY_MET':pass=values.every(v=>{const x=v as Record<string,unknown>;return x.compliant===true||Number(x.minimumLength)>=12&&x.mfaRequired===true});break;case'CRITICAL_VULNERABILITIES_RESOLVED':pass=values.every(v=>{const x=v as Record<string,unknown>;return Number(x.openCritical??x.count??0)===0});break;case'NO_RISKY_PUBLIC_SECURITY_GROUP_PORTS':pass=values.every(v=>{const x=v as Record<string,unknown>,ports=Array.isArray(x.publicPorts)?x.publicPorts:[];return ports.every(p=>![22,3389,445,1433,3306,5432].includes(Number(p)))});break;case'USERS_REVIEWED_RECENTLY':pass=values.every(v=>{const x=v as Record<string,unknown>,reviewed=Date.parse(String(x.reviewedAt??''));return Number.isFinite(reviewed)&&now.getTime()-reviewed<=90*86_400_000});break}return pass?{status:'PASS',reason:'All required current observations satisfy the check.'}:{status:'FAIL',reason:'One or more current observations violate the check.'}}
export interface CheckRunner { observe(integrationId: string, key: CheckKey): Promise<CheckObservation[]> }
const DAY = 86_400_000;

/** Runs one check and saves what it found. The same scheduled time is only ever saved once. */
async function runDefinition(query: Database['query'], definition: Row, scheduledFor: Date, observations: CheckObservation[]) {
  const evaluation = evaluateAutomatedCheck(definition.key as CheckKey, observations), nextRunAt = new Date(Math.max(Date.now(), scheduledFor.getTime()) + DAY);
  const failing = definition.key === 'GITHUB_BRANCH_PROTECTION_ENABLED' ? observations.find(item => item.value === false) : definition.key === 'ADMIN_MFA_ENABLED' ? observations.find(item => (item.value as { mfaEnrolled?: boolean } | undefined)?.mfaEnrolled === false) : undefined;
  const result = await query(`INSERT INTO "AutomatedCheckResult"("id","organizationId","definitionId","integrationId","checkKey","controlImplementationId","scheduledFor","status","reason","sourceReference","collectedAt","rawEvidence","nextRunAt") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    ON CONFLICT("definitionId","scheduledFor") DO UPDATE SET "id"="AutomatedCheckResult"."id" RETURNING *`,
  [randomUUID(), definition.organizationId, definition.id, definition.integrationId, definition.key, definition.controlImplementationId, scheduledFor, evaluation.status, evaluation.reason, (failing ?? observations[0])?.sourceReference ?? null, observations[0]?.observedAt ?? null, JSON.stringify(observations), nextRunAt]);
  await query('UPDATE "AutomatedCheckDefinition" SET "nextRunAt"=$2 WHERE "id"=$1', [definition.id, nextRunAt]);
  return result.rows[0];
}
/** Runs every check whose time has come. A failure in one does not stop the others. */
export async function runDueChecks(db: Database, runner: CheckRunner) {
  const due = await db.query(`UPDATE "AutomatedCheckDefinition" SET "nextRunAt"=NOW()+INTERVAL '1 hour' WHERE "id" IN (SELECT d."id" FROM "AutomatedCheckDefinition" d JOIN "Integration" i ON i."id"=d."integrationId" WHERE d."enabled" AND d."nextRunAt"<=NOW() AND i."status" IN ('CONNECTED','DEGRADED') ORDER BY d."nextRunAt" LIMIT 20 FOR UPDATE OF d SKIP LOCKED) RETURNING *`);
  const failures: string[] = [];
  for (const definition of due.rows) {
    try {
      const before = await db.query('SELECT "status" FROM "AutomatedCheckResult" WHERE "definitionId"=$1 ORDER BY "createdAt" DESC LIMIT 1', [definition.id]);
      const result = await runDefinition(db.query.bind(db) as Database['query'], definition, new Date(), await runner.observe(definition.integrationId, definition.key));
      if (result.status === 'FAIL' && before.rows[0]?.status !== 'FAIL') await notify(db.query.bind(db) as Database['query'], { organizationId: definition.organizationId, to: await membersWith(db.query.bind(db) as Database['query'], definition.organizationId, 'controls:manage', 'compliance:manage'), category: 'EVIDENCE', title: 'An automated check failed', body: `${definition.name}. ${result.sourceReference ?? ''}`, resourceType: 'AutomatedCheckResult', resourceId: result.id, url: '/settings/checks' });
    } catch (error) { failures.push(error instanceof Error ? error.message : 'Check failed.'); }
  }
  return { ran: due.rows.length, failures };
}

export function automatedCheckStore(db: Database, options: { runner?: CheckRunner; files?: FileConfig } = {}) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  const query = db.query.bind(db) as Database['query'];
  return {
    /** Every check with its latest result. */
    async list(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      return (await db.query(`SELECT d."id",d."key",d."name",d."enabled",d."nextRunAt",d."controlImplementationId",c."id" AS "controlId",c."reference" AS "controlReference",c."title" AS "controlTitle",i."name" AS "integrationName",i."status" AS "integrationStatus",
          r."id" AS "resultId",r."status",r."reason",r."sourceReference",r."createdAt" AS "checkedAt",r."evidenceId"
        FROM "AutomatedCheckDefinition" d LEFT JOIN "Integration" i ON i."id"=d."integrationId" LEFT JOIN "ControlImplementation" ci ON ci."id"=d."controlImplementationId" LEFT JOIN "UnifiedControl" c ON c."id"=ci."controlId"
        LEFT JOIN LATERAL (SELECT * FROM "AutomatedCheckResult" x WHERE x."definitionId"=d."id" ORDER BY x."createdAt" DESC LIMIT 1) r ON TRUE WHERE d."organizationId"=$1 AND COALESCE(i."status",'')<>'DISCONNECTED' ORDER BY d."name"`, [context.organizationId])).rows;
    },
    async results(userId: string, sessionId: string, definitionId: string) {
      const context = await ctx(userId, sessionId);
      return (await db.query('SELECT "id","status","reason","sourceReference","rawEvidence","createdAt","evidenceId" FROM "AutomatedCheckResult" WHERE "definitionId"=$1 AND "organizationId"=$2 ORDER BY "createdAt" DESC LIMIT 60', [definitionId, context.organizationId])).rows;
    },
    async update(userId: string, sessionId: string, id: string, input: { enabled?: boolean; controlImplementationId?: string | null }) {
      const context = await ctx(userId, sessionId);
      requireAny(context, 'controls:manage', 'compliance:manage');
      if (input.controlImplementationId && !(await db.query('SELECT 1 FROM "ControlImplementation" WHERE "id"=$1 AND "organizationId"=$2', [input.controlImplementationId, context.organizationId])).rowCount) throw new TenantAccessDenied();
      const result = await db.query('UPDATE "AutomatedCheckDefinition" SET "enabled"=COALESCE($3,"enabled"),"controlImplementationId"=CASE WHEN $4 THEN $5::uuid ELSE "controlImplementationId" END WHERE "id"=$1 AND "organizationId"=$2 RETURNING *', [id, context.organizationId, input.enabled ?? null, input.controlImplementationId !== undefined, input.controlImplementationId ?? null]);
      if (!result.rowCount) throw new TenantAccessDenied();
      return result.rows[0];
    },
    async run(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId);
      requireAny(context, 'controls:manage', 'compliance:manage');
      const definition = await db.query(`SELECT d.* FROM "AutomatedCheckDefinition" d JOIN "Integration" i ON i."id"=d."integrationId" WHERE d."id"=$1 AND d."organizationId"=$2 AND i."status"<>'DISCONNECTED'`, [id, context.organizationId]);
      if (!definition.rowCount || !options.runner) throw new TenantAccessDenied();
      return runDefinition(query, definition.rows[0], new Date(), await options.runner.observe(definition.rows[0].integrationId, definition.rows[0].key));
    },
    async runOccurrence(definitionId: string, scheduledFor: Date, observations: CheckObservation[]) {
      const definition = await db.query('SELECT * FROM "AutomatedCheckDefinition" WHERE "id"=$1 AND "enabled"=TRUE', [definitionId]);
      if (!definition.rowCount) throw new TypeError('Automated check definition not found.');
      return runDefinition(query, definition.rows[0], scheduledFor, observations);
    },
    /** Keeps the result as a file in the evidence library, as a draft that still needs review. */
    async createEvidence(userId: string, sessionId: string, resultId: string) {
      const context = await ctx(userId, sessionId);
      requireAny(context, 'controls:manage', 'compliance:manage', 'audits:manage');
      const { files } = options;
      if (!files) throw new Error('File storage is not configured.');
      return transaction(db, async client => {
        const q = client.query.bind(client) as Database['query'];
        const found = await q('SELECT r.*,d."name" FROM "AutomatedCheckResult" r JOIN "AutomatedCheckDefinition" d ON d."id"=r."definitionId" WHERE r."id"=$1 AND r."organizationId"=$2 FOR UPDATE OF r', [resultId, context.organizationId]);
        const result = found.rows[0];
        if (!result) throw new TenantAccessDenied();
        if (result.evidenceId) return { id: result.evidenceId as string, reused: true };
        const checkedAt = new Date(result.collectedAt ?? result.createdAt), day = checkedAt.toISOString().slice(0, 10);
        const data = Buffer.from(JSON.stringify({ check: result.checkKey, name: result.name, result: result.status, reason: result.reason, checkedAt: checkedAt.toISOString(), observations: result.rawEvidence }, null, 2));
        const file = await saveGeneratedFile(q, files, context, { filename: `${String(result.checkKey).toLowerCase().replace(/_/g, '-')}-${day}.json`, mimeType: 'application/json', data }), evidenceId = randomUUID();
        await q(`INSERT INTO "Evidence"("id","organizationId","title","description","type","classification","source","ownerMembershipId","collectedAt") VALUES($1,$2,$3,$4,'LOG','INTERNAL',$5,$6,$7)`, [evidenceId, context.organizationId, `${result.name} (${day})`, result.reason, result.sourceReference ?? 'Automated check', context.membershipId, day]);
        await q('INSERT INTO "EvidenceVersion"("evidenceId","version","fileId","fileVersion","sha256","createdByMembershipId") VALUES($1,1,$2,1,$3,$4)', [evidenceId, file.id, file.sha256, context.membershipId]);
        if (result.controlImplementationId) await q('INSERT INTO "EvidenceControlLink"("evidenceId","evidenceVersion","controlImplementationId") VALUES($1,1,$2)', [evidenceId, result.controlImplementationId]);
        await q('UPDATE "AutomatedCheckResult" SET "evidenceId"=$2 WHERE "id"=$1', [resultId, evidenceId]);
        return { id: evidenceId, version: 1 };
      });
    },
  };
}
