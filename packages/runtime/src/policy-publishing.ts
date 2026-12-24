import { randomUUID } from 'node:crypto';
import { transaction, type Database } from './database.js';
import { hasAny, isStaff, requireAny, requireSeparateReviewer, resolveTenantContext, TenantAccessDenied, type TenantContext } from './authorization.js';
import { policyDocx, policyPdf } from './documents.js';
import { auditTrail } from './governance.js';
import { notify } from './notify.js';
import { PolicyContentConflict, sanitizePolicyContent } from './policy-content.js';
import { requireSignOffs } from './workflows.js';

type Block = Record<string, unknown>;
const blocksOf = (document: unknown): Block[] => ((document as { content?: Block[] } | null)?.content ?? []);
const textOf = (node: unknown): string => {
  if (!node || typeof node !== 'object') return '';
  const value = node as { text?: unknown; content?: unknown[] };
  return (typeof value.text === 'string' ? value.text : '') + (Array.isArray(value.content) ? value.content.map(textOf).join('') : '');
};
/** Lines up two versions paragraph by paragraph (longest common subsequence). */
export function comparePolicyText(left: unknown, right: unknown) {
  const before = blocksOf(left).map(textOf), after = blocksOf(right).map(textOf);
  const lengths = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--) lengths[i][j] = before[i] === after[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
  const lines: Array<{ change: 'SAME' | 'ADDED' | 'REMOVED'; text: string }> = [];
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) { lines.push({ change: 'SAME', text: before[i] }); i++; j++; }
    else if (j >= after.length || i < before.length && lengths[i + 1][j] >= lengths[i][j + 1]) lines.push({ change: 'REMOVED', text: before[i++] });
    else lines.push({ change: 'ADDED', text: after[j++] });
  }
  return lines.filter(line => line.text.trim());
}

export function policyPublishingStore(db: Database) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  const query = db.query.bind(db) as Database['query'];
  const version = async (organizationId: string, id: string, q: Database['query'] = query) => {
    const result = await q(`SELECT v.*,p."organizationId",p."approverMembershipId",p."ownerMembershipId",p."authorMembershipId",p."title",p."number",p."classification" FROM "PolicyVersion" v JOIN "Policy" p ON p."id"=v."policyId" WHERE v."id"=$1 AND p."organizationId"=$2`, [id, organizationId]);
    if (!result.rowCount) throw new TenantAccessDenied();
    return result.rows[0];
  };
  /** Drafts are for staff and for the people named on the policy. Everyone may read what is published. */
  const readable = (context: TenantContext, row: { status: string; ownerMembershipId: string; authorMembershipId: string; approverMembershipId: string | null }) => {
    if (row.status !== 'PUBLISHED' && !isStaff(context) && ![row.ownerMembershipId, row.authorMembershipId, row.approverMembershipId].includes(context.membershipId)) throw new TenantAccessDenied();
  };
  const isEditor = (context: TenantContext, row: { ownerMembershipId: string; authorMembershipId: string }) => row.ownerMembershipId === context.membershipId || row.authorMembershipId === context.membershipId || hasAny(context, 'compliance:manage');
  return {
    async versions(userId: string, sessionId: string, policyId: string) {
      const context = await ctx(userId, sessionId);
      const policy = await db.query('SELECT * FROM "Policy" WHERE "id"=$1 AND "organizationId"=$2', [policyId, context.organizationId]);
      if (!policy.rowCount) throw new TenantAccessDenied();
      readable(context, { ...policy.rows[0], status: 'DRAFT' });
      const [versions, controls, risks, frameworks] = await Promise.all([
        db.query(`SELECT v."id",v."versionNumber",v."status",v."revision",v."createdAt",v."updatedAt",v."publishedAt",v."archivedAt",v."significantChange",v."reviewComment",u."displayName" AS "createdByDisplayName",
          (SELECT COUNT(*)::int FROM "PolicyAcknowledgmentRequirement" q WHERE q."policyVersionId"=v."id") AS "required",(SELECT COUNT(*)::int FROM "PolicyAcknowledgment" a WHERE a."policyVersionId"=v."id") AS "acknowledged"
          FROM "PolicyVersion" v JOIN "OrganizationMembership" m ON m."id"=v."createdByMembershipId" JOIN "User" u ON u."id"=m."userId" WHERE v."policyId"=$1 ORDER BY v."versionNumber" DESC`, [policyId]),
        db.query('SELECT i."id",c."id" AS "controlId",c."reference",c."title" FROM "PolicyControlLink" l JOIN "ControlImplementation" i ON i."id"=l."controlImplementationId" JOIN "UnifiedControl" c ON c."id"=i."controlId" WHERE l."policyId"=$1 ORDER BY c."reference"', [policyId]),
        db.query('SELECT r."id",r."reference",r."title" FROM "PolicyRiskLink" l JOIN "Risk" r ON r."id"=l."riskId" WHERE l."policyId"=$1 ORDER BY r."reference"', [policyId]),
        db.query('SELECT v."id",f."id" AS "frameworkId",f."name",v."versionIdentifier" FROM "PolicyFrameworkLink" l JOIN "FrameworkVersion" v ON v."id"=l."frameworkVersionId" JOIN "Framework" f ON f."id"=v."frameworkId" WHERE l."policyId"=$1 ORDER BY f."name"', [policyId]),
      ]);
      const row = policy.rows[0];
      return { versions: versions.rows, controls: controls.rows, risks: risks.rows, frameworks: frameworks.rows, canEdit: isEditor(context, row), canApprove: row.approverMembershipId === context.membershipId, canPublish: hasAny(context, 'policies:approve') };
    },
    /** One version with its text, comments and suggested changes. */
    async version(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      readable(context, row);
      const [comments, changes] = await Promise.all([
        db.query('SELECT c.*,u."displayName" AS "authorDisplayName" FROM "PolicyVersionComment" c JOIN "OrganizationMembership" m ON m."id"=c."authorMembershipId" JOIN "User" u ON u."id"=m."userId" WHERE c."policyVersionId"=$1 ORDER BY c."createdAt"', [id]),
        db.query('SELECT c.*,u."displayName" AS "authorDisplayName" FROM "PolicyTrackedChange" c JOIN "OrganizationMembership" m ON m."id"=c."authorMembershipId" JOIN "User" u ON u."id"=m."userId" WHERE c."policyVersionId"=$1 ORDER BY c."createdAt"', [id]),
      ]);
      return { ...row, comments: comments.rows, changes: changes.rows.map(change => ({ ...change, beforeText: textOf(change.beforeContent), afterText: textOf(change.afterContent) })), canEdit: isEditor(context, row), canApprove: row.approverMembershipId === context.membershipId && row.status === 'IN_REVIEW', canPublish: hasAny(context, 'policies:approve') && row.status === 'APPROVED' };
    },
    async library(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      return (await db.query(`SELECT v."id" AS "versionId",p."id",p."number",p."title",p."category",v."versionNumber",v."publishedAt",a."acknowledgedAt",q."membershipId" IS NOT NULL AS "mustAcknowledge"
        FROM "PolicyVersion" v JOIN "Policy" p ON p."id"=v."policyId" LEFT JOIN "PolicyAcknowledgment" a ON a."policyVersionId"=v."id" AND a."membershipId"=$2 LEFT JOIN "PolicyAcknowledgmentRequirement" q ON q."policyVersionId"=v."id" AND q."membershipId"=$2
        WHERE p."organizationId"=$1 AND v."status"='PUBLISHED' AND v."archivedAt" IS NULL ORDER BY (q."membershipId" IS NOT NULL AND a."id" IS NULL) DESC,p."number"`, [context.organizationId, context.membershipId])).rows;
    },
    async approve(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      if (row.approverMembershipId !== context.membershipId) throw new TenantAccessDenied('Only the approver named on the policy can approve it.');
      const separate = await requireSeparateReviewer(query, context, [row.authorMembershipId, row.createdByMembershipId], 'policies:approve');
      await requireSignOffs(query, context.organizationId, 'POLICY_APPROVAL', row.policyId);
      const result = await db.query(`UPDATE "PolicyVersion" SET "status"='APPROVED',"reviewedByMembershipId"=$2,"updatedAt"=NOW() WHERE "id"=$1 AND "status"='IN_REVIEW' RETURNING *`, [id, context.membershipId]);
      if (!result.rowCount) throw new PolicyContentConflict('Only an in-review version can be approved.');
      await auditTrail(query, 'Policy')(context, 'policy.approved', row.policyId, { versionId: id, ...separate });
      await notify(query, { organizationId: context.organizationId, to: [row.ownerMembershipId, row.authorMembershipId], actor: context.membershipId, category: 'APPROVAL', title: 'Your policy was approved', body: `${row.number} ${row.title}`, resourceType: 'Policy', resourceId: row.policyId, url: `/policies/${row.policyId}` });
      return result.rows[0];
    },
    async publish(userId: string, sessionId: string, id: string, input: { significantChange: boolean }) {
      const context = await ctx(userId, sessionId);
      requireAny(context, 'policies:approve');
      return transaction(db, async client => {
        const q = client.query.bind(client) as Database['query'];
        await q('SELECT 1 FROM "PolicyVersion" WHERE "id"=$1 FOR UPDATE', [id]);
        const row = await version(context.organizationId, id, q);
        if (row.status !== 'APPROVED') throw new PolicyContentConflict('Only an approved version can be published.');
        const prior = await q(`UPDATE "PolicyVersion" SET "archivedAt"=NOW() WHERE "policyId"=$1 AND "status"='PUBLISHED' AND "archivedAt" IS NULL RETURNING "id"`, [row.policyId]);
        const result = await q(`UPDATE "PolicyVersion" SET "status"='PUBLISHED',"publishedAt"=NOW(),"supersedesVersionId"=$2,"significantChange"=$3 WHERE "id"=$1 RETURNING *`, [id, prior.rows[0]?.id ?? row.supersedesVersionId ?? null, input.significantChange]);
        await q(`UPDATE "Policy" SET "status"='PUBLISHED',"effectiveDate"=CASE WHEN "effectiveDate" IS NULL AND ("reviewDate" IS NULL OR "reviewDate">=CURRENT_DATE) THEN CURRENT_DATE ELSE "effectiveDate" END,"version"="version"+1,"updatedAt"=NOW() WHERE "id"=$1`, [row.policyId]);
        if (input.significantChange || !prior.rowCount) {
          const people = await q(`INSERT INTO "PolicyAcknowledgmentRequirement"("policyVersionId","membershipId") SELECT DISTINCT $1::uuid,m."id" FROM "OrganizationMembership" m JOIN "MembershipRole" mr ON mr."membershipId"=m."id" JOIN "RolePermission" rp ON rp."roleId"=mr."roleId" JOIN "Permission" p ON p."id"=rp."permissionId"
            WHERE m."organizationId"=$2 AND m."status"='ACTIVE' AND p."key" NOT IN ('vendor_portal:access','auditor_portal:access') ON CONFLICT DO NOTHING RETURNING "membershipId"`, [id, context.organizationId]);
          await notify(q, { organizationId: context.organizationId, to: people.rows.map(person => person.membershipId), category: 'ASSIGNED', title: 'Please read a policy', body: `${row.number} ${row.title}`, resourceType: 'PolicyVersion', resourceId: id, url: `/policy-versions/${id}`, key: `policy-read:${id}` });
        }
        await auditTrail(q, 'Policy')(context, 'policy.published', row.policyId, { versionId: id, significantChange: input.significantChange });
        return result.rows[0];
      });
    },
    async supersede(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      if (!isEditor(context, row)) throw new TenantAccessDenied();
      if (row.status !== 'PUBLISHED') throw new PolicyContentConflict('Only a published version can be superseded.');
      const newest = await db.query('SELECT MAX("versionNumber")::int AS n,bool_or("status"<>\'PUBLISHED\') AS draft FROM "PolicyVersion" WHERE "policyId"=$1', [row.policyId]);
      if (newest.rows[0].draft) throw new PolicyContentConflict('This policy already has a draft. Finish that one first.');
      return (await db.query('INSERT INTO "PolicyVersion"("id","policyId","versionNumber","content","createdByMembershipId","supersedesVersionId") VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [randomUUID(), row.policyId, newest.rows[0].n + 1, JSON.stringify(row.content), context.membershipId, id])).rows[0];
    },
    async archive(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId);
      requireAny(context, 'policies:approve');
      const row = await version(context.organizationId, id);
      if (row.status !== 'PUBLISHED' || row.archivedAt) throw new PolicyContentConflict('Only a published version can be withdrawn.');
      return transaction(db, async client => {
        const result = await client.query('UPDATE "PolicyVersion" SET "archivedAt"=NOW() WHERE "id"=$1 RETURNING *', [id]);
        await client.query(`UPDATE "Policy" SET "status"='ARCHIVED',"version"="version"+1,"updatedAt"=NOW() WHERE "id"=$1`, [row.policyId]);
        await auditTrail(client.query.bind(client) as Database['query'], 'Policy')(context, 'policy.withdrawn', row.policyId, { versionId: id });
        return result.rows[0];
      });
    },
    async compare(userId: string, sessionId: string, leftId: string, rightId: string) {
      const context = await ctx(userId, sessionId), left = await version(context.organizationId, leftId), right = await version(context.organizationId, rightId);
      readable(context, left); readable(context, right);
      if (left.policyId !== right.policyId) throw new PolicyContentConflict('Versions must belong to the same policy.');
      const lines = comparePolicyText(left.content, right.content);
      return { left: { id: left.id, version: left.versionNumber }, right: { id: right.id, version: right.versionNumber }, lines, added: lines.filter(line => line.change === 'ADDED').map(line => line.text), removed: lines.filter(line => line.change === 'REMOVED').map(line => line.text) };
    },
    /** A suggestion replaces the paragraphs from `fromPosition` up to, not including, `toPosition`. */
    async proposeChange(userId: string, sessionId: string, id: string, input: { fromPosition: number; toPosition: number; afterContent: unknown }) {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      if (!isStaff(context)) readable(context, row);
      if (!['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED'].includes(row.status)) throw new PolicyContentConflict('Changes can only be suggested on a draft.');
      const blocks = blocksOf(row.content);
      if (input.toPosition < input.fromPosition || input.toPosition > blocks.length) throw new PolicyContentConflict('That part of the policy no longer exists.');
      const before = { type: 'doc', content: blocks.slice(input.fromPosition, input.toPosition) };
      return (await db.query('INSERT INTO "PolicyTrackedChange"("id","policyVersionId","authorMembershipId","fromPosition","toPosition","beforeContent","afterContent") VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *', [randomUUID(), id, context.membershipId, input.fromPosition, input.toPosition, JSON.stringify(before), JSON.stringify(sanitizePolicyContent(input.afterContent))])).rows[0];
    },
    async decideChange(userId: string, sessionId: string, changeId: string, decision: 'ACCEPTED' | 'REJECTED') {
      const context = await ctx(userId, sessionId);
      return transaction(db, async client => {
        const q = client.query.bind(client) as Database['query'];
        const found = await q(`SELECT c.* FROM "PolicyTrackedChange" c JOIN "PolicyVersion" v ON v."id"=c."policyVersionId" JOIN "Policy" p ON p."id"=v."policyId" WHERE c."id"=$1 AND p."organizationId"=$2 AND c."status"='PENDING' FOR UPDATE OF c,v`, [changeId, context.organizationId]);
        if (!found.rowCount) throw new TenantAccessDenied();
        const change = found.rows[0], row = await version(context.organizationId, change.policyVersionId, q);
        if (!isEditor(context, row)) throw new TenantAccessDenied();
        if (decision === 'ACCEPTED') {
          if (!['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED'].includes(row.status)) throw new PolicyContentConflict('This version can no longer be changed.');
          const blocks = blocksOf(row.content), current = blocks.slice(change.fromPosition, change.toPosition);
          if (textOf({ content: current }) !== textOf(change.beforeContent)) throw new PolicyContentConflict('The text changed after this suggestion was made. Make the change by hand, then reject the suggestion.');
          const replacement = blocksOf(change.afterContent), shift = replacement.length - current.length;
          const content = { type: 'doc', content: [...blocks.slice(0, change.fromPosition), ...replacement, ...blocks.slice(change.toPosition)] };
          await q('UPDATE "PolicyVersion" SET "content"=$2,"revision"="revision"+1,"updatedAt"=NOW() WHERE "id"=$1', [row.id, JSON.stringify(sanitizePolicyContent(content))]);
          if (shift) await q(`UPDATE "PolicyTrackedChange" SET "fromPosition"="fromPosition"+$3,"toPosition"="toPosition"+$3 WHERE "policyVersionId"=$1 AND "status"='PENDING' AND "id"<>$4 AND "fromPosition">=$2`, [row.id, change.toPosition, shift, changeId]);
        }
        return (await q('UPDATE "PolicyTrackedChange" SET "status"=$2,"decidedByMembershipId"=$3,"decidedAt"=NOW() WHERE "id"=$1 RETURNING *', [changeId, decision, context.membershipId])).rows[0];
      });
    },
    async comment(userId: string, sessionId: string, id: string, input: { body: string; position?: unknown }) {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      readable(context, row);
      const result = await db.query('INSERT INTO "PolicyVersionComment"("id","policyVersionId","authorMembershipId","body","position") VALUES($1,$2,$3,$4,$5) RETURNING *', [randomUUID(), id, context.membershipId, input.body, input.position ? JSON.stringify(input.position) : null]);
      await notify(query, { organizationId: context.organizationId, to: [row.ownerMembershipId, row.authorMembershipId], actor: context.membershipId, category: 'MENTION', title: 'New comment on your policy', body: `${row.number}: ${input.body}`, resourceType: 'Policy', resourceId: row.policyId, url: `/policies/${row.policyId}/review` });
      return result.rows[0];
    },
    async acknowledge(userId: string, sessionId: string, id: string, input: { statement: string; ipAddress?: string; device?: string }) {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      if (row.status !== 'PUBLISHED' || row.archivedAt) throw new PolicyContentConflict('Only the current accessible published version can be acknowledged.');
      return (await db.query(`INSERT INTO "PolicyAcknowledgment"("id","policyVersionId","membershipId","statement","ipAddress","device") VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT("policyVersionId","membershipId") DO UPDATE SET "statement"="PolicyAcknowledgment"."statement" RETURNING *`, [randomUUID(), id, context.membershipId, input.statement, input.ipAddress ?? null, input.device ?? null])).rows[0];
    },
    async read(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      if (row.status !== 'PUBLISHED') throw new TenantAccessDenied();
      const [acknowledgment, required] = await Promise.all([
        db.query('SELECT * FROM "PolicyAcknowledgment" WHERE "policyVersionId"=$1 AND "membershipId"=$2', [id, context.membershipId]),
        db.query('SELECT 1 FROM "PolicyAcknowledgmentRequirement" WHERE "policyVersionId"=$1 AND "membershipId"=$2', [id, context.membershipId]),
      ]);
      return { version: row, acknowledgment: acknowledgment.rows[0] ?? null, mustAcknowledge: Boolean(required.rowCount) };
    },
    async progress(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId);
      await version(context.organizationId, id);
      if (!isStaff(context)) throw new TenantAccessDenied();
      const people = await db.query('SELECT u."displayName",u."email",a."acknowledgedAt" FROM "PolicyAcknowledgmentRequirement" q JOIN "OrganizationMembership" m ON m."id"=q."membershipId" JOIN "User" u ON u."id"=m."userId" LEFT JOIN "PolicyAcknowledgment" a ON a."policyVersionId"=q."policyVersionId" AND a."membershipId"=q."membershipId" WHERE q."policyVersionId"=$1 ORDER BY a."acknowledgedAt" NULLS FIRST,u."displayName"', [id]);
      return { required: people.rows.length, completed: people.rows.filter(person => person.acknowledgedAt).length, people: people.rows };
    },
    async export(userId: string, sessionId: string, id: string, format: 'PDF' | 'WORD') {
      const context = await ctx(userId, sessionId), row = await version(context.organizationId, id);
      readable(context, row);
      const policy = { number: row.number, title: row.title, version: row.versionNumber, classification: row.classification, publishedAt: row.publishedAt, content: row.content };
      const name = `${row.number}-v${row.versionNumber}`.replace(/[^\w.-]+/g, '-');
      return format === 'PDF'
        ? { mimeType: 'application/pdf', filename: `${name}.pdf`, data: await policyPdf(policy) }
        : { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filename: `${name}.docx`, data: await policyDocx(policy) };
    },
  };
}

export async function schedulePolicyReviews(db: Database) {
  return transaction(db, async client => {
    const rows = (await client.query(`WITH due AS (INSERT INTO "PolicyReviewRequest"("policyId","reviewDate") SELECT "id","reviewDate" FROM "Policy" WHERE "reviewDate"<=CURRENT_DATE AND "status"<>'ARCHIVED' ON CONFLICT DO NOTHING RETURNING *)
      SELECT due.*,p."organizationId",p."ownerMembershipId",p."number",p."title" FROM due JOIN "Policy" p ON p."id"=due."policyId"`)).rows;
    for (const row of rows) await notify(client.query.bind(client) as Database['query'], { organizationId: row.organizationId, to: row.ownerMembershipId, category: 'DUE', title: 'A policy is due for review', body: `${row.number} ${row.title}`, resourceType: 'Policy', resourceId: row.policyId, url: `/policies/${row.policyId}`, key: `policy-review:${row.policyId}:${row.reviewDate}` });
    return rows;
  });
}
