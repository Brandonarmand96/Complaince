import type { Database } from './database.js';
import { withLiveScores } from './scoring-dashboard.js';
import { hasAny, isStaff, resolveTenantContext, TenantAccessDenied, type TenantContext } from './authorization.js';

export interface WorkItem { kind: string; id: string; title: string; detail: string | null; dueDate: string | null; status: string; url: string }
export interface ApprovalItem { kind: string; id: string; title: string; detail: string | null; requestedBy: string | null; requestedAt: string; url: string; mine: boolean }

/** Pickers. `id` is what the API expects for that kind of record. */
/** People whose roles include, or stop at, a permission. */
const people = (condition: string) => `SELECT m."id",COALESCE(u."displayName",u."email") AS label,u."email" AS detail FROM "OrganizationMembership" m JOIN "User" u ON u."id"=m."userId" WHERE m."organizationId"=$1 AND m."status"='ACTIVE' AND EXISTS(SELECT 1 FROM "MembershipRole" mr JOIN "RolePermission" rp ON rp."roleId"=mr."roleId" JOIN "Permission" p ON p."id"=rp."permissionId" WHERE mr."membershipId"=m."id" AND p."key" ${condition})`;
const LOOKUPS: Record<string, string> = {
  members: people(`NOT IN ('vendor_portal:access','auditor_portal:access')`),
  'vendor-contacts': people(`='vendor_portal:access'`),
  'external-auditors': people(`='auditor_portal:access'`),
  departments: `SELECT "id","name" AS label,NULL::text AS detail FROM "Department" WHERE "organizationId"=$1`,
  locations: `SELECT "id","name" AS label,"country" AS detail FROM "Location" WHERE "organizationId"=$1`,
  'published-editions': `SELECT v."id",f."name"||' '||v."versionIdentifier" AS label,f."publisher" AS detail FROM "FrameworkVersion" v JOIN "Framework" f ON f."id"=v."frameworkId" WHERE v."status"='PUBLISHED' AND (f."organizationId"=$1 OR f."organizationId" IS NULL)`,
  controls: `SELECT c."id",c."reference"||' '||c."title" AS label,c."category" AS detail FROM "UnifiedControl" c WHERE c."organizationId"=$1 OR c."organizationId" IS NULL`,
  implementations: `SELECT i."id",c."reference"||' '||c."title" AS label,i."status" AS detail FROM "ControlImplementation" i JOIN "UnifiedControl" c ON c."id"=i."controlId" WHERE i."organizationId"=$1`,
  requirements: `SELECT r."id",f."name"||' '||r."reference" AS label,LEFT(r."description",160) AS detail FROM "FrameworkRequirement" r JOIN "FrameworkVersion" v ON v."id"=r."frameworkVersionId" AND v."status"='PUBLISHED' JOIN "Framework" f ON f."id"=v."frameworkId" WHERE f."organizationId"=$1 OR f."organizationId" IS NULL`,
  editions: `SELECT v."id",f."name"||' '||v."versionIdentifier" AS label,v."status" AS detail FROM "FrameworkVersion" v JOIN "Framework" f ON f."id"=v."frameworkId" WHERE (f."organizationId"=$1 OR f."organizationId" IS NULL)`,
  risks: `SELECT "id","reference"||' '||"title" AS label,"category" AS detail FROM "Risk" WHERE "organizationId"=$1`,
  assets: `SELECT "id","name" AS label,"type" AS detail FROM "Asset" WHERE "organizationId"=$1`,
  vendors: `SELECT "id","name" AS label,"service" AS detail FROM "Vendor" WHERE "organizationId"=$1`,
  findings: `SELECT "id","title" AS label,"status" AS detail FROM "Finding" WHERE "organizationId"=$1`,
  tasks: `SELECT "id","title" AS label,"status" AS detail FROM "Task" WHERE "organizationId"=$1`,
  evidence: `SELECT "id","title" AS label,"status" AS detail FROM "Evidence" WHERE "organizationId"=$1`,
  'approved-evidence': `SELECT "id","title" AS label,"validUntil"::text AS detail FROM "Evidence" WHERE "organizationId"=$1 AND "status"='APPROVED'`,
  policies: `SELECT "id","number"||' '||"title" AS label,"category" AS detail FROM "Policy" WHERE "organizationId"=$1`,
  programs: `SELECT "id","name" AS label,"stage" AS detail FROM "ComplianceProgram" WHERE "organizationId"=$1`,
  audits: `SELECT "id","title" AS label,"status" AS detail FROM "Audit" WHERE "organizationId"=$1`,
  assessments: `SELECT "id","name" AS label,"status" AS detail FROM "Assessment" WHERE "organizationId"=$1`,
  'business-units': `SELECT "id","name" AS label,"type" AS detail FROM "BusinessUnit" WHERE "organizationId"=$1`,
};
export const LOOKUP_TYPES = Object.keys(LOOKUPS);

const SEARCH = `
  SELECT 'PROGRAM' AS type,"id","name" AS title,'/programs/'||"id" AS href,"status",'' AS words FROM "ComplianceProgram" WHERE "organizationId"=$1
  UNION ALL SELECT 'FRAMEWORK',"id","name",'/frameworks/'||"id",NULL,"publisher" FROM "Framework" WHERE "organizationId"=$1 OR "organizationId" IS NULL
  UNION ALL SELECT 'CONTROL',"id","reference"||' '||"title",'/controls/'||"id",NULL,"category" FROM "UnifiedControl" WHERE "organizationId"=$1 OR "organizationId" IS NULL
  UNION ALL SELECT 'ASSESSMENT',"id","name",'/assessments/'||"id","status",'' FROM "Assessment" WHERE "organizationId"=$1
  UNION ALL SELECT 'EVIDENCE',"id","title",'/evidence/'||"id","status","source" FROM "Evidence" WHERE "organizationId"=$1
  UNION ALL SELECT 'POLICY',"id","number"||' '||"title",'/policies/'||"id","status","category" FROM "Policy" WHERE "organizationId"=$1
  UNION ALL SELECT 'RISK',"id","reference"||' '||"title",'/risks/'||"id","status","category" FROM "Risk" WHERE "organizationId"=$1
  UNION ALL SELECT 'VENDOR',"id","name",'/vendors/'||"id",NULL,"service" FROM "Vendor" WHERE "organizationId"=$1
  UNION ALL SELECT 'ASSET',"id","name",'/assets/'||"id","lifecycleStatus",COALESCE("hostname",'') FROM "Asset" WHERE "organizationId"=$1
  UNION ALL SELECT 'AUDIT',"id","title",'/audits/'||"id","status",'' FROM "Audit" WHERE "organizationId"=$1
  UNION ALL SELECT 'FINDING',"id","title",'/findings/'||"id","status",'' FROM "Finding" WHERE "organizationId"=$1
  UNION ALL SELECT 'CAPA',"id","title",'/capas/'||"id","status",'' FROM "Capa" WHERE "organizationId"=$1
  UNION ALL SELECT 'TASK',"id","title",'/tasks/'||"id","status",'' FROM "Task" WHERE "organizationId"=$1`;

const like = (value: string) => `%${value.trim().replace(/[\\%_]/g, '\\$&')}%`;
const nameOf = (membership: string) => `(SELECT name_u."displayName" FROM "OrganizationMembership" name_m JOIN "User" name_u ON name_u."id"=name_m."userId" WHERE name_m."id"=${membership})`;

export function workspaceStore(db: Database) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);

  /** Everything that waits on this person. */
  const work = async (context: TenantContext) => (await db.query<WorkItem>(`SELECT * FROM (
      SELECT 'TASK' AS kind,t."id",t."title",t."priority" AS detail,t."dueDate"::text AS "dueDate",t."status",'/tasks/'||t."id" AS url FROM "Task" t WHERE t."organizationId"=$1 AND t."status" NOT IN ('COMPLETED','CANCELED') AND (t."ownerMembershipId"=$2 OR EXISTS(SELECT 1 FROM "TaskCollaborator" c WHERE c."taskId"=t."id" AND c."membershipId"=$2))
      UNION ALL SELECT 'EVIDENCE_REQUEST',r."id",r."description",c."reference"||' '||c."title",r."dueDate"::text,CASE WHEN r."fulfilledEvidenceId" IS NULL THEN 'OPEN' ELSE 'IN_REVIEW' END,'/evidence/requests' FROM "EvidenceRequest" r JOIN "ControlImplementation" i ON i."id"=r."controlImplementationId" JOIN "UnifiedControl" c ON c."id"=i."controlId" WHERE r."organizationId"=$1 AND r."assigneeMembershipId"=$2 AND r."status"='OPEN'
      UNION ALL SELECT 'EVIDENCE',e."id",e."title",e."rejectionReason",e."validUntil"::text,e."status",'/evidence/'||e."id" FROM "Evidence" e WHERE e."organizationId"=$1 AND e."ownerMembershipId"=$2 AND (e."status" IN ('DRAFT','REJECTED') OR e."validUntil"<=CURRENT_DATE+30)
      UNION ALL SELECT 'ASSESSMENT',a."id",a."name",COUNT(*)||CASE WHEN COUNT(*)=1 THEN ' question' ELSE ' questions' END,MIN(q."dueDate")::text,a."status",'/assessments/'||a."id" FROM "AssessmentQuestionAssignment" q JOIN "Assessment" a ON a."id"=q."assessmentId" LEFT JOIN "AssessmentResponse" r ON r."assessmentId"=q."assessmentId" AND r."questionId"=q."questionId" WHERE a."organizationId"=$1 AND q."assigneeMembershipId"=$2 AND a."status"<>'APPROVED' AND COALESCE(r."status",'DRAFT') IN ('DRAFT','REJECTED') AND COALESCE(r."naStatus",'NONE')<>'APPROVED' GROUP BY a."id"
      UNION ALL SELECT 'FINDING',f."id",f."title",f."severity",f."dueDate"::text,f."status",'/findings/'||f."id" FROM "Finding" f WHERE f."organizationId"=$1 AND f."ownerMembershipId"=$2 AND f."status" NOT IN ('CLOSED','VERIFICATION') AND $3
      UNION ALL SELECT 'CAPA_ACTION',x."id",x."description",c."title",x."dueDate"::text,x."status",'/capas/'||c."id" FROM "CapaAction" x JOIN "Capa" c ON c."id"=x."capaId" WHERE c."organizationId"=$1 AND x."ownerMembershipId"=$2 AND x."status"<>'COMPLETED' AND $3
      UNION ALL SELECT 'CAPA',c."id",c."title",NULL,c."dueDate"::text,c."status",'/capas/'||c."id" FROM "Capa" c WHERE c."organizationId"=$1 AND c."ownerMembershipId"=$2 AND c."status" IN ('DRAFT','APPROVED','IMPLEMENTING') AND $3
      UNION ALL SELECT 'RISK_TREATMENT',t."id",r."reference"||' '||r."title",t."successCriteria",t."dueDate"::text,t."status",'/risks/'||r."id" FROM "RiskTreatment" t JOIN "Risk" r ON r."id"=t."riskId" WHERE t."organizationId"=$1 AND t."ownerMembershipId"=$2 AND t."status" NOT IN ('COMPLETED','CANCELED') AND $3
      UNION ALL SELECT 'AUDIT_REQUEST',r."id",r."title",a."title",r."deadline"::text,r."status",'/audits/'||a."id"||'/workspace' FROM "AuditRequest" r JOIN "Audit" a ON a."id"=r."auditId" WHERE r."organizationId"=$1 AND r."ownerMembershipId"=$2 AND r."status"='REQUESTED'
      UNION ALL SELECT 'TRAINING',t."id",t."trainingItem",NULL,t."dueDate"::text,t."status",'/my-compliance' FROM "TrainingAssignment" t WHERE t."organizationId"=$1 AND t."membershipId"=$2 AND t."status"<>'COMPLETED'
      UNION ALL SELECT 'POLICY_READ',v."id",p."number"||' '||p."title",'Read and confirm',NULL,'OPEN','/policy-versions/'||v."id" FROM "PolicyAcknowledgmentRequirement" q JOIN "PolicyVersion" v ON v."id"=q."policyVersionId" AND v."archivedAt" IS NULL JOIN "Policy" p ON p."id"=v."policyId" WHERE p."organizationId"=$1 AND q."membershipId"=$2 AND NOT EXISTS(SELECT 1 FROM "PolicyAcknowledgment" a WHERE a."policyVersionId"=v."id" AND a."membershipId"=$2)
      UNION ALL SELECT 'POLICY_REVISION',p."id",p."number"||' '||p."title",v."reviewComment",NULL,v."status",'/policies/'||p."id"||'/content' FROM "PolicyVersion" v JOIN "Policy" p ON p."id"=v."policyId" WHERE p."organizationId"=$1 AND v."status"='CHANGES_REQUESTED' AND $2 IN (p."ownerMembershipId",p."authorMembershipId")
      UNION ALL SELECT 'VENDOR_ASSESSMENT',a."id",v."name",a."templateSnapshot"->>'name',a."dueDate"::text,a."status",'/vendor-assessments/'||a."id" FROM "VendorAssessment" a JOIN "Vendor" v ON v."id"=a."vendorId" WHERE a."organizationId"=$1 AND a."vendorMembershipId"=$2 AND a."status" IN ('OPEN','REJECTED')
    ) x ORDER BY "dueDate" NULLS LAST,title LIMIT 300`, [context.organizationId, context.membershipId, isStaff(context)])).rows;

  /** Decisions this person may make, whoever asked for them. */
  const approvals = async (context: TenantContext) => {
    const audits = hasAny(context, 'audits:manage'), controls = hasAny(context, 'controls:manage', 'compliance:manage'), risks = hasAny(context, 'risks:manage', 'compliance:manage'), capas = hasAny(context, 'audits:manage', 'compliance:manage'), owner = context.permissions.includes('organization:manage'), users = hasAny(context, 'users:manage');
    return (await db.query<ApprovalItem>(`SELECT * FROM (
        SELECT 'EVIDENCE' AS kind,e."id",e."title",e."type" AS detail,${nameOf('e."submittedByMembershipId"')} AS "requestedBy",e."updatedAt" AS "requestedAt",'/evidence/'||e."id" AS url,COALESCE(e."submittedByMembershipId"=$2,FALSE) OR e."ownerMembershipId"=$2 AS mine FROM "Evidence" e WHERE e."organizationId"=$1 AND e."status"='PENDING_REVIEW' AND $3
        UNION ALL SELECT 'ASSESSMENT',a."id",a."name",COUNT(*)||' answers to review',NULL,MAX(r."updatedAt"),'/assessments/'||a."id",bool_and(r."submitterMembershipId"=$2) FROM "AssessmentResponse" r JOIN "Assessment" a ON a."id"=r."assessmentId" WHERE a."organizationId"=$1 AND (r."status"='SUBMITTED' OR r."naStatus"='REQUESTED') AND a."status"<>'APPROVED' AND $3 GROUP BY a."id"
        UNION ALL SELECT 'CONTROL',c."id",c."reference"||' '||c."title",'Control review',${nameOf('i."submittedByMembershipId"')},COALESCE((SELECT MAX("createdAt") FROM "ControlReviewRequest" q WHERE q."controlImplementationId"=i."id"),(SELECT MAX(l."createdAt") FROM "AuditLog" l WHERE l."resourceId"=i."id"),c."updatedAt"),'/controls/'||c."id",COALESCE(i."submittedByMembershipId"=$2,FALSE) FROM "ControlImplementation" i JOIN "UnifiedControl" c ON c."id"=i."controlId" WHERE i."organizationId"=$1 AND i."reviewStatus"='PENDING' AND ($4 OR EXISTS(SELECT 1 FROM "ControlOwner" o WHERE o."controlImplementationId"=i."id" AND o."membershipId"=$2 AND o."role" IN ('REVIEWER','APPROVER')))
        UNION ALL SELECT 'MAPPING',m."id",c."reference"||' covers '||f."name"||' '||r."reference",m."rationale",${nameOf('m."createdByMembershipId"')},c."updatedAt",'/controls/'||c."id"||'/mappings',COALESCE(m."createdByMembershipId"=$2,FALSE) FROM "ControlRequirementMapping" m JOIN "ControlImplementation" i ON i."id"=m."controlImplementationId" JOIN "UnifiedControl" c ON c."id"=i."controlId" JOIN "FrameworkRequirement" r ON r."id"=m."requirementId" JOIN "FrameworkVersion" v ON v."id"=r."frameworkVersionId" JOIN "Framework" f ON f."id"=v."frameworkId" WHERE i."organizationId"=$1 AND m."approvalStatus" IN ('DRAFT','PENDING') AND $4
        UNION ALL SELECT 'POLICY',p."id",p."number"||' '||p."title",'Version '||v."versionNumber",${nameOf('v."createdByMembershipId"')},v."updatedAt",'/policies/'||p."id"||'/review',COALESCE(p."authorMembershipId"=$2,FALSE) FROM "PolicyVersion" v JOIN "Policy" p ON p."id"=v."policyId" WHERE p."organizationId"=$1 AND v."status"='IN_REVIEW' AND p."approverMembershipId"=$2
        UNION ALL SELECT 'RISK_ACCEPTANCE',x."id",r."reference"||' '||r."title",x."justification",${nameOf('x."requestedByMembershipId"')},x."createdAt",'/risk-acceptances/'||x."id",x."requestedByMembershipId"=$2 FROM "RiskAcceptance" x JOIN "Risk" r ON r."id"=x."riskId" LEFT JOIN "RiskScale" s ON s."organizationId"=x."organizationId" WHERE x."organizationId"=$1 AND x."status"='PENDING' AND CASE WHEN s."acceptanceAuthorityMembershipId" IS NULL THEN $5 ELSE s."acceptanceAuthorityMembershipId"=$2 END
        UNION ALL SELECT 'CAPA',c."id",c."title",'Corrective action plan',${nameOf('c."submittedByMembershipId"')},c."updatedAt",'/capas/'||c."id",$2 IN (c."ownerMembershipId",c."submittedByMembershipId") FROM "Capa" c WHERE c."organizationId"=$1 AND c."status"='PENDING_APPROVAL' AND $6
        UNION ALL SELECT 'FINDING',f."id",f."title",'Check that the fix worked',${nameOf('f."ownerMembershipId"')},COALESCE(f."verificationRequestedAt",f."updatedAt"),'/findings/'||f."id",f."ownerMembershipId"=$2 FROM "Finding" f WHERE f."organizationId"=$1 AND f."status"='VERIFICATION' AND $3
        UNION ALL SELECT 'VENDOR_ASSESSMENT',a."id",v."name",a."templateSnapshot"->>'name',${nameOf('a."vendorMembershipId"')},COALESCE(a."submittedAt",a."createdAt"),'/vendor-assessments/'||a."id"||'/review',a."vendorMembershipId"=$2 FROM "VendorAssessment" a JOIN "Vendor" v ON v."id"=a."vendorId" WHERE a."organizationId"=$1 AND a."status"='SUBMITTED' AND $5
        UNION ALL SELECT 'SUPPORT',s."id",'Support access request',s."reason",(SELECT "displayName" FROM "User" WHERE "id"=s."requesterUserId"),s."createdAt",'/settings/support',FALSE FROM "SupportAccessRequest" s WHERE s."organizationId"=$1 AND s."status"='PENDING' AND s."expiresAt">NOW() AND (s."approverMembershipId"=$2 OR s."approverMembershipId" IS NULL AND $7)
        UNION ALL SELECT 'MFA_RESET',r."id",'Two-step sign-in reset',(SELECT "email" FROM "User" WHERE "id"=r."userId"),(SELECT "displayName" FROM "User" WHERE "id"=r."userId"),r."createdAt",'/settings/users',FALSE FROM "MfaResetRequest" r WHERE r."organizationId"=$1 AND r."status"='PENDING' AND (r."approverMembershipId"=$2 OR $8)
        UNION ALL SELECT 'WORKFLOW',i."id",d."name",i."resourceType",NULL,i."createdAt",'/approvals',FALSE FROM "WorkflowInstance" i JOIN "WorkflowDefinition" d ON d."id"=i."definitionId" AND d."version"=i."definitionVersion" WHERE i."organizationId"=$1 AND i."completedAt" IS NULL AND (i."assignedMembershipId"=$2 OR $7)
      ) x ORDER BY "requestedAt" LIMIT 300`, [context.organizationId, context.membershipId, audits, controls, risks, capas, owner, users])).rows;
  };

  return {
    async lookup(userId: string, sessionId: string, type: string, input: { q?: string; id?: string }) {
      const context = await ctx(userId, sessionId);
      const sql = Object.hasOwn(LOOKUPS, type) ? LOOKUPS[type] : undefined;
      if (!sql || !isStaff(context)) throw new TenantAccessDenied();
      return (await db.query(`SELECT * FROM (${sql}) x WHERE ($2::text IS NULL OR label ILIKE $2 OR detail ILIKE $2) AND ($3::uuid IS NULL OR "id"=$3) ORDER BY label LIMIT 30`, [context.organizationId, input.q?.trim() ? like(input.q) : null, input.id ?? null])).rows;
    },
    async search(userId: string, sessionId: string, input: { q: string; type?: string; page: number }) {
      const context = await ctx(userId, sessionId);
      if (!isStaff(context)) throw new TenantAccessDenied();
      if (input.q.trim().length < 2) return { data: [], total: 0, page: 1, limit: 25, types: {} };
      const values = [context.organizationId, like(input.q)];
      const [rows, counts] = await Promise.all([
        db.query(`SELECT type,"id",title,href,status FROM (${SEARCH}) x WHERE (title ILIKE $2 OR words ILIKE $2) AND ($3::text IS NULL OR type=$3) ORDER BY POSITION(LOWER($5) IN LOWER(title))=0,title LIMIT 25 OFFSET $4`, [...values, input.type ?? null, (input.page - 1) * 25, input.q.trim()]),
        db.query(`SELECT type,COUNT(*)::int AS n FROM (${SEARCH}) x WHERE title ILIKE $2 OR words ILIKE $2 GROUP BY type`, values),
      ]);
      const types = Object.fromEntries(counts.rows.map(row => [row.type, row.n])) as Record<string, number>;
      return { data: rows.rows, total: input.type ? types[input.type] ?? 0 : Object.values(types).reduce((sum, n) => sum + n, 0), page: input.page, limit: 25, types };
    },
    async myWork(userId: string, sessionId: string) { return work(await ctx(userId, sessionId)); },
    async approvals(userId: string, sessionId: string) { return approvals(await ctx(userId, sessionId)); },
    async counts(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      const [items, decisions, unread] = await Promise.all([work(context), approvals(context), db.query('SELECT COUNT(*)::int AS n FROM "Notification" WHERE "organizationId"=$1 AND "recipientMembershipId"=$2 AND "readAt" IS NULL', [context.organizationId, context.membershipId])]);
      return { work: items.length, approvals: decisions.length, unread: unread.rows[0].n as number };
    },
    async home(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      const [items, decisions] = await Promise.all([work(context), approvals(context)]);
      const today = new Date().toISOString().slice(0, 10);
      const mine = { work: items.slice(0, 8), workCount: items.length, overdueCount: items.filter(item => item.dueDate && item.dueDate < today).length, approvals: decisions.slice(0, 5), approvalCount: decisions.length };
      if (!isStaff(context)) return { ...mine, organization: null };
      const [totals, programs, trend, risks, audits] = await Promise.all([
        db.query(`SELECT (SELECT COUNT(*) FROM "Finding" WHERE "organizationId"=$1 AND "status"<>'CLOSED')::int AS "openFindings",
          (SELECT COUNT(*) FROM "Finding" WHERE "organizationId"=$1 AND "status"<>'CLOSED' AND "dueDate"<CURRENT_DATE)::int AS "overdueFindings",
          (SELECT COUNT(*) FROM "Task" WHERE "organizationId"=$1 AND "dueDate"<CURRENT_DATE AND "status" NOT IN ('COMPLETED','CANCELED'))::int AS "overdueTasks",
          (SELECT COUNT(*) FROM "ControlImplementation" WHERE "organizationId"=$1 AND "status"='IMPLEMENTED')::int AS "controlsInPlace",
          (SELECT COUNT(*) FROM "ControlImplementation" WHERE "organizationId"=$1 AND "status"<>'NOT_APPLICABLE')::int AS "controlsTotal",
          (SELECT COUNT(*) FROM "Evidence" WHERE "organizationId"=$1 AND "status"='APPROVED' AND "validUntil" BETWEEN CURRENT_DATE AND CURRENT_DATE+30)::int AS "evidenceExpiring",
          (SELECT COUNT(*) FROM "Evidence" WHERE "organizationId"=$1 AND "validUntil"<CURRENT_DATE)::int AS "evidenceExpired",
          (SELECT COUNT(*) FROM "Risk" WHERE "organizationId"=$1 AND COALESCE("residualScore","inherentScore",0)>=10 AND "status"<>'ACCEPTED')::int AS "highRisks",
          (SELECT COUNT(*) FROM "Policy" WHERE "organizationId"=$1 AND "reviewDate"<=CURRENT_DATE+30 AND "status"<>'ARCHIVED')::int AS "policyReviews"`, [context.organizationId]),
        db.query(`SELECT p."id",p."name",p."stage",f."name" AS "frameworkName",p."endDate",s."score"::float AS score,s."createdAt" AS "scoredAt" FROM "ComplianceProgram" p JOIN "FrameworkVersion" v ON v."id"=p."frameworkVersionId" JOIN "Framework" f ON f."id"=v."frameworkId" LEFT JOIN LATERAL (SELECT "score","createdAt" FROM "ScoreSnapshot" WHERE "programId"=p."id" AND "kind"='READINESS' ORDER BY "createdAt" DESC LIMIT 1) s ON TRUE WHERE p."organizationId"=$1 AND p."status" IN ('ACTIVE','DRAFT','ON_HOLD') ORDER BY p."name" LIMIT 6`, [context.organizationId]),
        db.query(`SELECT to_char(date_trunc('week',"createdAt"),'YYYY-MM-DD') AS week,ROUND(AVG("score"))::int AS score FROM "ScoreSnapshot" WHERE "organizationId"=$1 AND "kind"='READINESS' AND "score" IS NOT NULL AND "createdAt">NOW()-INTERVAL '12 weeks' GROUP BY 1 ORDER BY 1`, [context.organizationId]),
        db.query(`SELECT r."id",r."reference",r."title",r."inherentScore",r."residualScore",u."displayName" AS "ownerDisplayName" FROM "Risk" r JOIN "OrganizationMembership" m ON m."id"=r."ownerMembershipId" JOIN "User" u ON u."id"=m."userId" WHERE r."organizationId"=$1 AND r."status"<>'ACCEPTED' AND COALESCE(r."residualScore",r."inherentScore") IS NOT NULL ORDER BY COALESCE(r."residualScore",r."inherentScore") DESC,r."reference" LIMIT 5`, [context.organizationId]),
        db.query(`SELECT "id","title","status","startDate","endDate" FROM "Audit" WHERE "organizationId"=$1 AND "status" NOT IN ('COMPLETED','CANCELED') ORDER BY "startDate" NULLS LAST LIMIT 4`, [context.organizationId]),
      ]);
      return { ...mine, organization: { ...totals.rows[0], programs: await withLiveScores(db.query.bind(db) as Database['query'], context.organizationId, programs.rows), trend: trend.rows, topRisks: risks.rows, audits: audits.rows } };
    },
    async calendar(userId: string, sessionId: string, input: { from: string; to: string }) {
      const context = await ctx(userId, sessionId);
      return (await db.query(`SELECT * FROM (
          SELECT 'TASK' AS type,t."id",t."title",t."dueDate"::text AS date,'/tasks/'||t."id" AS href,t."status" FROM "Task" t WHERE t."organizationId"=$1 AND ($3 OR t."ownerMembershipId"=$2) AND t."status"<>'CANCELED'
          UNION ALL SELECT 'TRAINING',t."id",t."trainingItem",t."dueDate"::text,'/my-compliance',t."status" FROM "TrainingAssignment" t WHERE t."organizationId"=$1 AND t."membershipId"=$2
          UNION ALL SELECT 'EVIDENCE_REQUEST',r."id",r."description",r."dueDate"::text,'/evidence/requests',r."status" FROM "EvidenceRequest" r WHERE r."organizationId"=$1 AND ($3 OR r."assigneeMembershipId"=$2) AND r."status"='OPEN'
          UNION ALL SELECT 'ASSESSMENT',a."id",a."name",MIN(q."dueDate")::text,'/assessments/'||a."id",a."status" FROM "Assessment" a JOIN "AssessmentQuestionAssignment" q ON q."assessmentId"=a."id" WHERE a."organizationId"=$1 AND ($3 OR q."assigneeMembershipId"=$2) GROUP BY a."id"
          UNION ALL SELECT 'AUDIT',a."id",a."title"||' starts',a."startDate"::text,'/audits/'||a."id",a."status" FROM "Audit" a WHERE a."organizationId"=$1 AND $3
          UNION ALL SELECT 'AUDIT',a."id",a."title"||' ends',a."endDate"::text,'/audits/'||a."id",a."status" FROM "Audit" a WHERE a."organizationId"=$1 AND $3 AND a."endDate" IS DISTINCT FROM a."startDate"
          UNION ALL SELECT 'EVIDENCE',e."id",e."title"||' expires',e."validUntil"::text,'/evidence/'||e."id",e."status" FROM "Evidence" e WHERE e."organizationId"=$1 AND ($3 OR e."ownerMembershipId"=$2)
          UNION ALL SELECT 'FINDING',f."id",f."title",f."dueDate"::text,'/findings/'||f."id",f."status" FROM "Finding" f WHERE f."organizationId"=$1 AND $3 AND f."status"<>'CLOSED'
          UNION ALL SELECT 'POLICY',p."id",p."title"||' review',p."reviewDate"::text,'/policies/'||p."id",p."status" FROM "Policy" p WHERE p."organizationId"=$1 AND $3
          UNION ALL SELECT 'RISK',r."id",r."reference"||' review',r."reviewDate"::text,'/risks/'||r."id",r."status" FROM "Risk" r WHERE r."organizationId"=$1 AND $3
          UNION ALL SELECT 'VENDOR',v."id",v."name"||' contract ends',v."contractEndDate"::text,'/vendors/'||v."id",NULL FROM "Vendor" v WHERE v."organizationId"=$1 AND $3
          UNION ALL SELECT 'VENDOR',v."id",v."name"||' review',v."assessmentRenewalDate"::text,'/vendors/'||v."id",NULL FROM "Vendor" v WHERE v."organizationId"=$1 AND $3
        ) x WHERE date BETWEEN $4 AND $5 ORDER BY date,title LIMIT 1000`, [context.organizationId, context.membershipId, isStaff(context), input.from, input.to])).rows;
    },
  };
}
