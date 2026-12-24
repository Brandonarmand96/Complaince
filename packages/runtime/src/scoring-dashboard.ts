import { randomUUID } from 'node:crypto';
import type { Database } from './database.js';
import { requireAny, resolveTenantContext, TenantAccessDenied } from './authorization.js';

/** 2: only approved mappings count, and the score is taken when the program changes and once a day. */
export const SCORE_FORMULA_VERSION = 2;
export type RequirementInput = { id: string; weight: number; status: 'COMPLIANT' | 'PARTIAL' | 'NONCOMPLIANT'; naDecision?: 'APPROVED' | 'PENDING' | 'REJECTED'; mappingKey?: string };

export function requirementCompliance(rows: RequirementInput[]) {
  const unique = new Map<string, RequirementInput>();
  for (const row of rows) if (!unique.has(row.mappingKey ?? row.id)) unique.set(row.mappingKey ?? row.id, row);
  const applicable = [...unique.values()].filter(row => row.naDecision !== 'APPROVED');
  const denominator = applicable.reduce((sum, row) => sum + Number(row.weight), 0);
  const earned = applicable.reduce((sum, row) => sum + Number(row.weight) * (row.status === 'COMPLIANT' ? 1 : row.status === 'PARTIAL' ? 0.5 : 0), 0);
  return { score: denominator ? Math.round(earned / denominator * 100) : null, allNotApplicable: unique.size > 0 && denominator === 0, denominator, earned, sourceIds: applicable.map(row => row.id), formulaVersion: SCORE_FORMULA_VERSION };
}
export const implementationScore = (rows: Array<{ implemented: boolean }>) => rows.length ? Math.round(rows.filter(row => row.implemented).length / rows.length * 100) : null;
export const effectivenessScore = (rows: Array<{ result: string }>) => rows.length ? Math.round(rows.reduce((sum, row) => sum + (row.result === 'EFFECTIVE' ? 1 : row.result === 'PARTIAL' ? 0.5 : 0), 0) / rows.length * 100) : null;
export function evidenceFreshness(rows: Array<{ id: string; state: 'CURRENT' | 'NEAR_EXPIRY' | 'EXPIRED' | 'NONE'; approved: boolean }>) {
  const weights = { CURRENT: 1, NEAR_EXPIRY: 0.75, EXPIRED: 0.25, NONE: 0 };
  return rows.length ? Math.round(rows.reduce((sum, row) => sum + (row.approved ? weights[row.state] : 0), 0) / rows.length * 100) : null;
}
export const remediationCompletion = (rows: Array<{ applicable: boolean; complete: boolean }>) => { const applicable = rows.filter(row => row.applicable); return applicable.length ? Math.round(applicable.filter(row => row.complete).length / applicable.length * 100) : null; };
export const auditPreparedness = (input: { scopeApproved: boolean; requestCompletion: number; testCompletion: number; reportApproved: boolean }) => Math.round((input.scopeApproved ? 20 : 0) + input.requestCompletion * 0.3 + input.testCompletion * 0.4 + (input.reportApproved ? 10 : 0));
export const compositeReadiness = (input: { compliance: number; implementation: number; evidence: number; remediation: number }) => Math.round(input.compliance * 0.4 + input.implementation * 0.25 + input.evidence * 0.2 + input.remediation * 0.15);

/** A requirement counts by its best approved control. It is left out when every approved control for it is not applicable. */
async function requirements(query: Database['query'], organizationId: string, programId: string) {
  const result = await query(`SELECT fr."id",fr."reference",LEFT(fr."description",240) AS "description",fr."weight"::float AS weight,
      CASE WHEN bool_or(ci."status"='IMPLEMENTED') THEN 'COMPLIANT' WHEN bool_or(ci."status"='PARTIAL') THEN 'PARTIAL' ELSE 'NONCOMPLIANT' END AS status,
      CASE WHEN COUNT(ci."id")>0 AND bool_and(COALESCE(pca."applicability",'')='NOT_APPLICABLE' OR ci."status"='NOT_APPLICABLE') THEN 'APPROVED' END AS "naDecision",
      COALESCE(json_agg(json_build_object('id',c."id",'reference',c."reference",'title',c."title",'status',ci."status") ORDER BY c."reference") FILTER (WHERE ci."id" IS NOT NULL),'[]') AS controls
    FROM "ComplianceProgram" p JOIN "FrameworkRequirement" fr ON fr."frameworkVersionId"=p."frameworkVersionId"
    LEFT JOIN ("ControlRequirementMapping" crm JOIN "ControlImplementation" ci ON ci."id"=crm."controlImplementationId" AND ci."organizationId"=$2 AND crm."approvalStatus"='APPROVED' JOIN "UnifiedControl" c ON c."id"=ci."controlId") ON crm."requirementId"=fr."id"
    LEFT JOIN "ProgramControlApplicability" pca ON pca."programId"=p."id" AND pca."controlImplementationId"=ci."id"
    WHERE p."id"=$1 AND p."organizationId"=$2 GROUP BY fr."id" ORDER BY fr."reference"`, [programId, organizationId]);
  return result.rows;
}
export async function explainScore(query: Database['query'], organizationId: string, programId: string) {
  const rows = await requirements(query, organizationId, programId);
  return { ...requirementCompliance(rows), weights: { COMPLIANT: 1, PARTIAL: 0.5, NONCOMPLIANT: 0 }, programId, requirements: rows };
}
/** Lists show the score as it is now, the same as the program's own page. A finished program keeps its last saved score. */
export async function withLiveScores<T extends Record<string, unknown>>(query: Database['query'], organizationId: string, programs: T[]): Promise<T[]> {
  const out: T[] = [];
  for (const program of programs) out.push(['COMPLETED', 'ARCHIVED'].includes(String(program.status)) ? program : { ...program, score: (await explainScore(query, organizationId, String(program.id))).score });
  return out;
}
export async function captureScore(query: Database['query'], organizationId: string, programId: string) {
  const { requirements: rows, ...score } = await explainScore(query, organizationId, programId);
  const inputs = { ...score, met: rows.filter(row => !row.naDecision && row.status === 'COMPLIANT').length, partial: rows.filter(row => !row.naDecision && row.status === 'PARTIAL').length, gaps: rows.filter(row => !row.naDecision && row.status === 'NONCOMPLIANT').length };
  return (await query(`INSERT INTO "ScoreSnapshot"("id","organizationId","programId","kind","score","allNotApplicable","formulaVersion","inputs","sourceIds") VALUES($1,$2,$3,'READINESS',$4,$5,$6,$7,$8) RETURNING *`,
    [randomUUID(), organizationId, programId, score.score, score.allNotApplicable, score.formulaVersion, JSON.stringify(inputs), JSON.stringify(score.sourceIds)])).rows[0];
}
/** Takes the score of every running program that has none from today. */
export async function captureDailyScores(db: Database) {
  const due = await db.query(`SELECT p."id",p."organizationId" FROM "ComplianceProgram" p WHERE p."status"='ACTIVE' AND NOT EXISTS(SELECT 1 FROM "ScoreSnapshot" s WHERE s."programId"=p."id" AND s."kind"='READINESS' AND s."createdAt">=CURRENT_DATE) LIMIT 200`);
  for (const program of due.rows) await captureScore(db.query.bind(db) as Database['query'], program.organizationId, program.id);
  return due.rows;
}

export function scoringDashboardStore(db: Database) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  const query = db.query.bind(db) as Database['query'];
  const program = async (organizationId: string, id: string) => { const result = await db.query('SELECT "id","name" FROM "ComplianceProgram" WHERE "id"=$1 AND "organizationId"=$2', [id, organizationId]); if (!result.rowCount) throw new TenantAccessDenied(); return result.rows[0]; };
  return {
    async explain(userId: string, sessionId: string, programId: string) {
      const context = await ctx(userId, sessionId), { name } = await program(context.organizationId, programId);
      const history = await db.query(`SELECT "score"::float AS score,"createdAt" FROM "ScoreSnapshot" WHERE "programId"=$1 AND "kind"='READINESS' ORDER BY "createdAt" DESC LIMIT 60`, [programId]);
      return { ...await explainScore(query, context.organizationId, programId), programName: name, history: history.rows.reverse() };
    },
    async snapshot(userId: string, sessionId: string, programId: string) {
      const context = await ctx(userId, sessionId);
      requireAny(context, 'compliance:manage', 'controls:manage');
      await program(context.organizationId, programId);
      return captureScore(query, context.organizationId, programId);
    },
    async auditor(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      return (await db.query(`SELECT a.*,(SELECT COUNT(*) FROM "AuditRequest" r WHERE r."auditId"=a."id" AND r."status"='REQUESTED')::int AS "pendingRequests",(SELECT COUNT(*) FROM "AuditTest" t WHERE t."auditId"=a."id" AND t."result"='NOT_STARTED')::int AS "pendingTests"
        FROM "Audit" a WHERE a."organizationId"=$1 AND EXISTS(SELECT 1 FROM "AuditMembership" m WHERE m."auditId"=a."id" AND m."membershipId"=$2) ORDER BY a."startDate" NULLS LAST`, [context.organizationId, context.membershipId])).rows;
    },
  };
}
