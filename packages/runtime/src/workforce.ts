import { randomUUID } from 'node:crypto';
import type { Database } from './database.js';
import { hasAny, membersWith, requireAny, resolveTenantContext, TenantAccessDenied, type TenantContext } from './authorization.js';
import { auditTrail } from './governance.js';
import { notify } from './notify.js';

const REVIEWER_PERMISSIONS = ['audits:manage', 'risks:manage', 'compliance:manage', 'organization:manage'] as const;
export const REPORT_STATUSES = ['SUBMITTED', 'IN_REVIEW', 'CLOSED'] as const;

export function workforceStore(db: Database) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  const query = db.query.bind(db) as Database['query'];
  const canAssign = (context: TenantContext) => requireAny(context, 'compliance:manage', 'users:manage');
  return {
    async assignTraining(userId: string, sessionId: string, input: { membershipId: string; trainingItem: string; dueDate: string }) {
      const context = await ctx(userId, sessionId);
      canAssign(context);
      const id = randomUUID();
      const result = await db.query(`INSERT INTO "TrainingAssignment"("id","organizationId","membershipId","trainingItem","dueDate")
        SELECT $1,$2,m."id",$4,$5 FROM "OrganizationMembership" m WHERE m."id"=$3 AND m."organizationId"=$2 AND m."status"='ACTIVE' RETURNING *`, [id, context.organizationId, input.membershipId, input.trainingItem, input.dueDate]);
      if (!result.rowCount) throw new TenantAccessDenied();
      await auditTrail(query, 'TrainingAssignment')(context, 'training.assigned', id, input);
      await notify(query, { organizationId: context.organizationId, to: input.membershipId, actor: context.membershipId, category: 'ASSIGNED', title: 'You have training to finish', body: `${input.trainingItem}, due ${input.dueDate}`, resourceType: 'TrainingAssignment', resourceId: id, url: '/my-compliance' });
      return result.rows[0];
    },
    async training(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      return (await db.query('SELECT * FROM "TrainingAssignment" WHERE "organizationId"=$1 AND "membershipId"=$2 ORDER BY "status","dueDate"', [context.organizationId, context.membershipId])).rows;
    },
    async allTraining(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      canAssign(context);
      return (await db.query(`SELECT t.*,u."displayName",u."email" FROM "TrainingAssignment" t JOIN "OrganizationMembership" m ON m."id"=t."membershipId" JOIN "User" u ON u."id"=m."userId" WHERE t."organizationId"=$1 ORDER BY t."status",t."dueDate" LIMIT 500`, [context.organizationId])).rows;
    },
    async completeTraining(userId: string, sessionId: string, id: string, evidenceId?: string) {
      const context = await ctx(userId, sessionId);
      if (evidenceId) {
        const evidence = await db.query('SELECT 1 FROM "Evidence" WHERE "id"=$1 AND "organizationId"=$2 AND "ownerMembershipId"=$3', [evidenceId, context.organizationId, context.membershipId]);
        if (!evidence.rowCount) throw new TenantAccessDenied();
      }
      const result = await db.query(`UPDATE "TrainingAssignment" SET "status"='COMPLETED',"completionEvidenceId"=$4,"completedAt"=COALESCE("completedAt",NOW()) WHERE "id"=$1 AND "organizationId"=$2 AND "membershipId"=$3 RETURNING *`, [id, context.organizationId, context.membershipId, evidenceId ?? null]);
      if (!result.rowCount) throw new TenantAccessDenied();
      return result.rows[0];
    },
    async questionnaires(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      return (await db.query(`SELECT a."id" AS "assessmentId",a."name",a."status",MIN(q."dueDate") AS "dueDate",COUNT(*)::int AS "questionCount",
          COUNT(r."id") FILTER (WHERE r."status" IN ('SUBMITTED','APPROVED') OR r."naStatus"='APPROVED')::int AS "answeredCount"
        FROM "AssessmentQuestionAssignment" q JOIN "Assessment" a ON a."id"=q."assessmentId" LEFT JOIN "AssessmentResponse" r ON r."assessmentId"=q."assessmentId" AND r."questionId"=q."questionId"
        WHERE a."organizationId"=$1 AND q."assigneeMembershipId"=$2 GROUP BY a."id" ORDER BY MIN(q."dueDate") NULLS LAST`, [context.organizationId, context.membershipId])).rows;
    },
    async reviewers(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      const ids = await membersWith(query, context.organizationId, ...REVIEWER_PERMISSIONS);
      return (await db.query('SELECT m."id",u."displayName" FROM "OrganizationMembership" m JOIN "User" u ON u."id"=m."userId" WHERE m."id"=ANY($1::uuid[]) ORDER BY u."displayName"', [ids])).rows;
    },
    async report(userId: string, sessionId: string, input: { type: 'INCIDENT' | 'RISK'; title: string; description: string; visibility: 'IDENTIFIED' | 'CONFIDENTIAL'; reviewerMembershipId: string }) {
      const context = await ctx(userId, sessionId);
      if (!(await membersWith(query, context.organizationId, ...REVIEWER_PERMISSIONS)).includes(input.reviewerMembershipId)) throw new TenantAccessDenied();
      const id = randomUUID();
      const result = await db.query('INSERT INTO "EmployeeComplianceReport"("id","organizationId","reporterMembershipId","type","title","description","visibility","reviewerMembershipId") VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [id, context.organizationId, context.membershipId, input.type, input.title, input.description, input.visibility, input.reviewerMembershipId]);
      await notify(query, { organizationId: context.organizationId, to: input.reviewerMembershipId, actor: context.membershipId, category: 'REPORT', title: input.type === 'INCIDENT' ? 'Someone reported an incident' : 'Someone reported a risk', body: input.title, resourceType: 'EmployeeComplianceReport', resourceId: id, url: '/employee-reports' });
      return result.rows[0];
    },
    /** Your own reports, plus the ones sent to you. A confidential reporter is never named, not even to the reviewer. */
    async reports(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      const rows = (await db.query(`SELECT r."id",r."type",r."title",r."description",r."visibility",r."status",r."createdAt",r."reporterMembershipId"=$2 AS mine,r."reviewerMembershipId"=$2 AS "toReview",
          CASE WHEN r."visibility"='IDENTIFIED' OR r."reporterMembershipId"=$2 THEN u."displayName" END AS "reporterDisplayName",ru."displayName" AS "reviewerDisplayName"
        FROM "EmployeeComplianceReport" r JOIN "OrganizationMembership" m ON m."id"=r."reporterMembershipId" JOIN "User" u ON u."id"=m."userId" JOIN "OrganizationMembership" rm ON rm."id"=r."reviewerMembershipId" JOIN "User" ru ON ru."id"=rm."userId"
        WHERE r."organizationId"=$1 AND (r."reporterMembershipId"=$2 OR r."reviewerMembershipId"=$2 OR $3) ORDER BY r."createdAt" DESC LIMIT 200`, [context.organizationId, context.membershipId, hasAny(context)])).rows;
      return rows;
    },
    async updateReport(userId: string, sessionId: string, id: string, status: typeof REPORT_STATUSES[number]) {
      const context = await ctx(userId, sessionId);
      const result = await db.query('UPDATE "EmployeeComplianceReport" SET "status"=$3 WHERE "id"=$1 AND "organizationId"=$2 AND ("reviewerMembershipId"=$4 OR $5) RETURNING *', [id, context.organizationId, status, context.membershipId, hasAny(context)]);
      if (!result.rowCount) throw new TenantAccessDenied();
      await notify(query, { organizationId: context.organizationId, to: result.rows[0].reporterMembershipId, actor: context.membershipId, category: 'REPORT', title: 'Your report was updated', body: result.rows[0].title, resourceType: 'EmployeeComplianceReport', resourceId: id, url: '/my-compliance' });
      return { id, status };
    },
  };
}
