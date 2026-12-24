import { randomUUID } from 'node:crypto';
import { transaction, type Database } from './database.js';
import { TenantAccessDenied, type TenantContext } from './authorization.js';
import { ConcurrencyConflict } from './governance.js';
import { notify } from './notify.js';

export class WorkflowPending extends Error {}
export class WorkflowInvalid extends Error {}
type Condition = { field: string; operator: 'eq' | 'neq' | 'in' | 'exists' | 'gte'; value?: unknown };
export function evaluateConditions(conditions: Condition[], subject: Record<string, unknown>) {
  return conditions.every(({ field, operator, value }) => {
    if (!['eq', 'neq', 'in', 'exists', 'gte'].includes(operator)) throw new TypeError(`Unsupported workflow operator: ${operator as string}`);
    if (operator === 'exists') return subject[field] !== undefined && subject[field] !== null;
    if (operator === 'in') { if (!Array.isArray(value)) throw new TypeError('The in operator requires an array.'); return value.includes(subject[field]); }
    if (operator === 'gte') return Number(subject[field] ?? 0) >= Number(value);
    return operator === 'eq' ? subject[field] === value : subject[field] !== value;
  });
}

/** The moments a workflow can add sign-offs to. The normal approval waits until every sign-off is in. */
export const WORKFLOW_TRIGGERS = {
  RISK_ACCEPTANCE: { label: 'Someone asks to accept a risk', resourceType: 'RiskAcceptance' },
  EVIDENCE_REVIEW: { label: 'Evidence is sent for review', resourceType: 'Evidence' },
  POLICY_APPROVAL: { label: 'A policy is sent for approval', resourceType: 'Policy' },
  CONTROL_REVIEW: { label: 'A control is sent for review', resourceType: 'ControlImplementation' },
} as const;
export type WorkflowTrigger = keyof typeof WORKFLOW_TRIGGERS;
interface Definition { id: string; version: number; name: string; conditions: Condition[]; actors: Array<{ membershipId: string }>; deadlineSeconds: number | null; escalation: { membershipId?: string } | null }

/** Starts the sign-offs for a record that was just sent for approval. Sending it again starts them afresh. */
export async function startWorkflows(query: Database['query'], context: TenantContext, trigger: WorkflowTrigger, resource: { id: string; label: string; subject?: Record<string, unknown> }) {
  const { resourceType } = WORKFLOW_TRIGGERS[trigger];
  await query(`UPDATE "WorkflowInstance" SET "state"='SUPERSEDED',"completedAt"=COALESCE("completedAt",NOW()) WHERE "organizationId"=$1 AND "resourceType"=$2 AND "resourceId"=$3 AND "state"<>'SUPERSEDED'`, [context.organizationId, resourceType, resource.id]);
  const definitions = await query<Definition & { active: boolean }>(`SELECT * FROM (SELECT DISTINCT ON ("id") * FROM "WorkflowDefinition" WHERE "organizationId"=$1 ORDER BY "id","version" DESC) d WHERE d."active" AND d."trigger"=$2`, [context.organizationId, trigger]);
  for (const definition of definitions.rows) {
    if (!definition.actors.length || !evaluateConditions(definition.conditions, resource.subject ?? {})) continue;
    const id = randomUUID(), first = definition.actors[0].membershipId;
    await query(`INSERT INTO "WorkflowInstance"("id","organizationId","definitionId","definitionVersion","resourceType","resourceId","state","assignedMembershipId","dueAt") VALUES($1,$2,$3,$4,$5,$6,'STEP_1',$7,NOW()+($8::int*INTERVAL '1 second'))`, [id, context.organizationId, definition.id, definition.version, resourceType, resource.id, first, definition.deadlineSeconds]);
    await notify(query, { organizationId: context.organizationId, to: first, category: 'APPROVAL', title: `Your sign-off is needed: ${definition.name}`, body: resource.label, resourceType: 'WorkflowInstance', resourceId: id, url: '/approvals' });
  }
}
export async function requireSignOffs(query: Database['query'], organizationId: string, trigger: WorkflowTrigger, resourceId: string) {
  const open = await query(`SELECT i."state",d."name",u."displayName" FROM "WorkflowInstance" i JOIN "WorkflowDefinition" d ON d."id"=i."definitionId" AND d."version"=i."definitionVersion" LEFT JOIN "OrganizationMembership" m ON m."id"=i."assignedMembershipId" LEFT JOIN "User" u ON u."id"=m."userId"
    WHERE i."organizationId"=$1 AND i."resourceType"=$2 AND i."resourceId"=$3 AND i."state" NOT IN ('APPROVED','SUPERSEDED') LIMIT 1`, [organizationId, WORKFLOW_TRIGGERS[trigger].resourceType, resourceId]);
  if (!open.rowCount) return;
  const { state, name, displayName } = open.rows[0];
  throw new WorkflowPending(state === 'REJECTED' ? `The sign-off "${name}" was refused. Send this back instead of approving it.` : `Waiting for ${displayName ?? 'someone'} to sign off "${name}".`);
}

export function workflowStore(db: Database) {
  return {
    async transition(context: TenantContext, instanceId: string, fromState: string, toState: string, comment?: string) {
      if (!['APPROVED', 'REJECTED'].includes(toState)) throw new WorkflowInvalid('Approve or refuse this request.');
      if (toState === 'REJECTED' && !comment?.trim()) throw new WorkflowInvalid('Say why you refuse it.');
      return transaction(db, async client => {
        const query = client.query.bind(client) as Database['query'];
        const found = await query(`SELECT i.*,d."name",d."actors",d."deadlineSeconds" FROM "WorkflowInstance" i JOIN "WorkflowDefinition" d ON d."id"=i."definitionId" AND d."version"=i."definitionVersion" WHERE i."id"=$1 AND i."organizationId"=$2 FOR UPDATE OF i`, [instanceId, context.organizationId]);
        const instance = found.rows[0];
        if (!instance || instance.assignedMembershipId !== context.membershipId && !context.permissions.includes('organization:manage')) throw new TenantAccessDenied();
        if (instance.completedAt || instance.state !== fromState) throw new ConcurrencyConflict('Someone already decided this request.');
        const step = Number(instance.state.replace('STEP_', '')), next = toState === 'APPROVED' ? instance.actors[step]?.membershipId as string | undefined : undefined;
        const state = next ? `STEP_${step + 1}` : toState;
        const updated = await query(`UPDATE "WorkflowInstance" SET "state"=$2,"assignedMembershipId"=COALESCE($3::uuid,"assignedMembershipId"),"dueAt"=CASE WHEN $3::uuid IS NULL THEN "dueAt" ELSE NOW()+($4::int*INTERVAL '1 second') END,"escalatedAt"=NULL,"completedAt"=CASE WHEN $3::uuid IS NULL THEN NOW() END WHERE "id"=$1 RETURNING *`, [instanceId, state, next ?? null, instance.deadlineSeconds]);
        await query(`INSERT INTO "WorkflowActionHistory" ("id","instanceId","actorMembershipId","fromState","toState","comment") VALUES ($1,$2,$3,$4,$5,$6)`, [randomUUID(), instanceId, context.membershipId, fromState, state, comment ?? null]);
        if (next) await notify(query, { organizationId: context.organizationId, to: next, category: 'APPROVAL', title: `Your sign-off is needed: ${instance.name}`, body: 'The step before yours was approved.', resourceType: 'WorkflowInstance', resourceId: instanceId, url: '/approvals' });
        return updated.rows[0];
      });
    },
    /** Reminds the person whose turn it is and tells the person named for escalation. */
    async escalateOverdue() {
      return transaction(db, async client => {
        const due = await client.query(`UPDATE "WorkflowInstance" i SET "escalatedAt"=NOW() FROM "WorkflowDefinition" d WHERE d."id"=i."definitionId" AND d."version"=i."definitionVersion" AND i."dueAt"<=NOW() AND i."completedAt" IS NULL AND i."escalatedAt" IS NULL RETURNING i."id",i."organizationId",i."assignedMembershipId",d."name",d."escalation"`);
        for (const row of due.rows) await notify(client.query.bind(client) as Database['query'], { organizationId: row.organizationId, to: [row.assignedMembershipId, row.escalation?.membershipId], category: 'DUE', title: `A sign-off is overdue: ${row.name}`, body: 'Nobody has answered this request in time.', resourceType: 'WorkflowInstance', resourceId: row.id, url: '/approvals' });
        return due.rows.length;
      });
    },
  };
}

const mentionPattern = /@\[([^\]]+)\]\(([0-9a-f-]{36})\)/gi;
export function parseMentionIds(body: string) { return [...body.matchAll(mentionPattern)].map(match => match[2]); }

export function commentStore(db: Database) {
  return {
    async create(context: TenantContext, input: { resourceType: string; resourceId: string; parentId?: string; visibility: 'INTERNAL' | 'EXTERNAL'; body: string; url?: string }) {
      const mentions = [...new Set(parseMentionIds(input.body))], id = randomUUID();
      return transaction(db, async client => {
        const query = client.query.bind(client) as Database['query'];
        if (input.parentId) {
          const parent = await query('SELECT 1 FROM "Comment" WHERE "id"=$1 AND "organizationId"=$2 AND "resourceType"=$3 AND "resourceId"=$4', [input.parentId, context.organizationId, input.resourceType, input.resourceId]);
          if (!parent.rowCount) throw new TenantAccessDenied('Reply parent is outside this resource.');
        }
        const recipients = await query('SELECT "id" FROM "OrganizationMembership" WHERE "id"=ANY($1::uuid[]) AND "organizationId"=$2 AND "status"=\'ACTIVE\'', [mentions, context.organizationId]);
        if (recipients.rowCount !== mentions.length) throw new TenantAccessDenied('Mention recipient cannot access this resource.');
        await query(`INSERT INTO "Comment" ("id","organizationId","resourceType","resourceId","parentId","authorMembershipId","visibility","body") VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, context.organizationId, input.resourceType, input.resourceId, input.parentId ?? null, context.membershipId, input.visibility, input.body]);
        for (const memberId of mentions) await query(`INSERT INTO "CommentMention" ("commentId","membershipId") VALUES ($1,$2)`, [id, memberId]);
        await notify(query, { organizationId: context.organizationId, to: mentions, actor: context.membershipId, category: 'MENTION', title: 'Someone mentioned you', body: input.body.replace(mentionPattern, '@$1'), resourceType: input.resourceType, resourceId: input.resourceId, url: input.url ?? '/notifications', key: `mention:${id}` });
        return { id };
      });
    },
    async edit(context: TenantContext, id: string, body: string) {
      await transaction(db, async client => {
        const prior = await client.query(`SELECT "body" FROM "Comment" WHERE "id"=$1 AND "organizationId"=$2 AND "authorMembershipId"=$3 FOR UPDATE`, [id, context.organizationId, context.membershipId]);
        if (!prior.rowCount) throw new TenantAccessDenied();
        await client.query(`INSERT INTO "CommentEdit" ("id","commentId","actorMembershipId","priorBody") VALUES ($1,$2,$3,$4)`, [randomUUID(), id, context.membershipId, prior.rows[0].body]);
        await client.query(`UPDATE "Comment" SET "body"=$2,"updatedAt"=NOW() WHERE "id"=$1`, [id, body]);
      });
    },
    async list(context: TenantContext, resourceType: string, resourceId: string, external = false) {
      return (await db.query(`SELECT c."id",c."parentId",c."authorMembershipId",u."displayName" AS "authorDisplayName",c."visibility",c."body",c."createdAt",c."updatedAt",
          COALESCE((SELECT json_agg(json_build_object('emoji',r."emoji",'count',r.n,'mine',r.mine) ORDER BY r."emoji") FROM (SELECT "emoji",COUNT(*)::int AS n,bool_or("membershipId"=$5) AS mine FROM "CommentReaction" WHERE "commentId"=c."id" GROUP BY "emoji") r),'[]') AS reactions,
          COALESCE((SELECT json_agg(json_build_object('id',f."id",'filename',f."originalFilename")) FROM "CommentFile" x JOIN "File" f ON f."id"=x."fileId" WHERE x."commentId"=c."id"),'[]') AS files
        FROM "Comment" c JOIN "OrganizationMembership" m ON m."id"=c."authorMembershipId" JOIN "User" u ON u."id"=m."userId"
        WHERE c."organizationId"=$1 AND c."resourceType"=$2 AND c."resourceId"=$3 AND ($4=FALSE OR c."visibility"='EXTERNAL') ORDER BY c."createdAt"`, [context.organizationId, resourceType, resourceId, external, context.membershipId])).rows;
    },
    async toggleReaction(context: TenantContext, commentId: string, emoji: string) {
      const deleted = await db.query(`DELETE FROM "CommentReaction" r USING "Comment" c WHERE r."commentId"=$1 AND r."membershipId"=$2 AND r."emoji"=$3 AND c."id"=r."commentId" AND c."organizationId"=$4`, [commentId, context.membershipId, emoji, context.organizationId]);
      if (deleted.rowCount) return false;
      await db.query(`INSERT INTO "CommentReaction" ("commentId","membershipId","emoji") SELECT "id",$2,$3 FROM "Comment" WHERE "id"=$1 AND "organizationId"=$4`, [commentId, context.membershipId, emoji, context.organizationId]);
      return true;
    },
  };
}
