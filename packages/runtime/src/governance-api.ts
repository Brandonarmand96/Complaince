import { randomUUID } from 'node:crypto';
import type { Database } from './database.js';
import { isStaff, resolveTenantContext, TenantAccessDenied, type TenantContext } from './authorization.js';
import { governanceStore } from './governance.js';
import { commentStore, WORKFLOW_TRIGGERS, WorkflowInvalid, workflowStore, type WorkflowTrigger } from './workflows.js';

export function governanceApi(db: Database) {
  const governance = governanceStore(db); const workflows = workflowStore(db); const comments = commentStore(db);
  const context = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  /** People outside the compliance team only reach the discussion on work that is theirs. */
  const OWN: Record<string, string> = {
    Task: `SELECT 1 FROM "Task" t WHERE t."id"=$1 AND (t."ownerMembershipId"=$2 OR EXISTS(SELECT 1 FROM "TaskCollaborator" c WHERE c."taskId"=t."id" AND c."membershipId"=$2))`,
    Evidence: `SELECT 1 FROM "Evidence" WHERE "id"=$1 AND "ownerMembershipId"=$2`,
    Assessment: `SELECT 1 FROM "AssessmentQuestionAssignment" WHERE "assessmentId"=$1 AND "assigneeMembershipId"=$2`,
  };
  const assertResourceAccess = async (ctx: TenantContext, resourceType: string, resourceId: string) => {
    const { organizationId } = ctx;
    const tables: Record<string,string> = { Finding: 'Finding', Risk: 'Risk', Asset: 'Asset', Vendor: 'Vendor', ComplianceProgram: 'ComplianceProgram', TenantSampleRecord: 'TenantSampleRecord', WorkflowInstance: 'WorkflowInstance', Task: 'Task', Policy: 'Policy', Audit: 'Audit', Control: 'ControlImplementation', Evidence: 'Evidence', Assessment: 'Assessment', Capa: 'Capa' };
    const table = tables[resourceType]; if (!table) throw new TenantAccessDenied('Unsupported resource type.');
    const result = await db.query(`SELECT 1 FROM "${table}" WHERE "id"=$1 AND "organizationId"=$2`, [resourceId, organizationId]);
    if (!result.rowCount) throw new TenantAccessDenied('Resource is unavailable.');
    if (!isStaff(ctx) && !(OWN[resourceType] && (await db.query(OWN[resourceType], [resourceId, ctx.membershipId])).rowCount)) throw new TenantAccessDenied();
  };
  return {
    async disableOrganization(userId: string, organizationId: string, reason: string) { return governance.disableOrganization(userId, organizationId, reason); },
    async updateSubscription(userId: string, organizationId: string, input: { plan: string; status: string; seatLimit?: number }) { return governance.updateSubscription(userId, organizationId, input); },
    async listAudit(userId: string, sessionId: string, input: { action?: string; resourceType?: string; actorUserId?: string; limit?: number; before?: Date }) { return governance.listAudit(await context(userId, sessionId), input); },
    async saveWorkflow(userId: string, sessionId: string, input: { id?: string; name: string; trigger: string; conditions: unknown[]; actors: unknown[]; deadlineSeconds?: number; escalation?: unknown; outcomes: unknown; active?: boolean }) {
      const ctx = await context(userId, sessionId); if (!ctx.permissions.includes('organization:manage')) throw new TenantAccessDenied(); const id = input.id ?? randomUUID();
      if (!Object.hasOwn(WORKFLOW_TRIGGERS, input.trigger as WorkflowTrigger)) throw new WorkflowInvalid('Choose when this workflow starts.');
      const people = [...new Set((input.actors as Array<{ membershipId?: unknown }>).map(actor => String(actor?.membershipId ?? '')))], lead = (input.escalation as { membershipId?: string } | undefined)?.membershipId;
      if (!people.length || people.some(person => !/^[0-9a-f-]{36}$/i.test(person))) throw new WorkflowInvalid('Choose at least one person who signs off.');
      const wanted = [...new Set([...people, ...(lead ? [lead] : [])])], active = await db.query(`SELECT 1 FROM "OrganizationMembership" WHERE "id"=ANY($1::uuid[]) AND "organizationId"=$2 AND "status"='ACTIVE'`, [wanted, ctx.organizationId]);
      if (active.rowCount !== wanted.length) throw new WorkflowInvalid('Everyone in a workflow must be an active member.');
      const prior = await db.query<{ version: number }>('SELECT COALESCE(MAX("version"),0)::int AS version FROM "WorkflowDefinition" WHERE "id"=$1 AND "organizationId"=$2', [id, ctx.organizationId]); const version = prior.rows[0].version + 1;
      const result = await db.query(`INSERT INTO "WorkflowDefinition" ("id","organizationId","version","name","trigger","conditions","actors","deadlineSeconds","escalation","outcomes","active") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [id, ctx.organizationId, version, input.name, input.trigger, JSON.stringify(input.conditions), JSON.stringify(input.actors), input.deadlineSeconds ?? null, input.escalation ? JSON.stringify(input.escalation) : null, JSON.stringify(input.outcomes), input.active ?? true]); return result.rows[0];
    },
    async listWorkflows(userId: string, sessionId: string) { const ctx = await context(userId, sessionId); const result = await db.query(`SELECT DISTINCT ON ("id") * FROM "WorkflowDefinition" WHERE "organizationId"=$1 ORDER BY "id","version" DESC`, [ctx.organizationId]); return result.rows; },

    async transition(userId: string, sessionId: string, id: string, input: { fromState: string; toState: string; comment?: string }) { return workflows.transition(await context(userId, sessionId), id, input.fromState, input.toState, input.comment); },
    async createComment(userId: string, sessionId: string, input: { resourceType: string; resourceId: string; parentId?: string; visibility: 'INTERNAL'|'EXTERNAL'; body: string; mentionIds?: string[] }) { const ctx = await context(userId, sessionId); await assertResourceAccess(ctx,input.resourceType,input.resourceId); const pages: Record<string,string> = { Finding: 'findings', Risk: 'risks', Asset: 'assets', Vendor: 'vendors', ComplianceProgram: 'programs', Task: 'tasks', Policy: 'policies', Audit: 'audits', Evidence: 'evidence', Assessment: 'assessments', Capa: 'capas' }; const control = input.resourceType === 'Control' ? (await db.query('SELECT "controlId" FROM "ControlImplementation" WHERE "id"=$1', [input.resourceId])).rows[0]?.controlId as string : undefined; return comments.create(ctx, { ...input, url: control ? `/controls/${control}` : pages[input.resourceType] ? `/${pages[input.resourceType]}/${input.resourceId}` : undefined }); },
    async editComment(userId: string, sessionId: string, id: string, body: string) { return comments.edit(await context(userId, sessionId), id, body); },
    async listComments(userId: string, sessionId: string, input: { resourceType: string; resourceId: string; external?: boolean }) { const ctx=await context(userId,sessionId);await assertResourceAccess(ctx,input.resourceType,input.resourceId);return comments.list(ctx, input.resourceType, input.resourceId, Boolean(input.external)); },
    async toggleReaction(userId: string, sessionId: string, id: string, emoji: string) {
      const ctx = await context(userId, sessionId), comment = await db.query('SELECT "resourceType","resourceId" FROM "Comment" WHERE "id"=$1 AND "organizationId"=$2', [id, ctx.organizationId]);
      if (!comment.rowCount) throw new TenantAccessDenied();
      await assertResourceAccess(ctx, comment.rows[0].resourceType, comment.rows[0].resourceId);
      return { active: await comments.toggleReaction(ctx, id, emoji) };
    },
    async attachCommentFile(userId:string,sessionId:string,commentId:string,fileId:string){const ctx=await context(userId,sessionId);const file=await db.query(`SELECT f."id",f."version" FROM "File" f JOIN "Comment" c ON c."id"=$1 AND c."organizationId"=f."organizationId" AND c."authorMembershipId"=$4 WHERE f."id"=$2 AND f."organizationId"=$3 AND f."scanState"='CLEAN' AND f."archivedAt" IS NULL AND (f."createdByMembershipId"=$4 OR $5)`,[commentId,fileId,ctx.organizationId,ctx.membershipId,isStaff(ctx)]);if(!file.rowCount)throw new TenantAccessDenied('Only authorized, clean files may be attached.');await db.query(`INSERT INTO "CommentFile"("commentId","fileId","fileVersion") VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[commentId,fileId,file.rows[0].version]);return{attached:true,fileVersion:file.rows[0].version}},
  };
}
