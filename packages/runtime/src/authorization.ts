import type { Database } from './database.js';
import { STAFF_PERMISSIONS, type PermissionKey } from './roles.js';
export interface TenantContext { userId: string; sessionId: string; organizationId: string; membershipId: string; permissions: string[] }
export class TenantAccessDenied extends Error {}
/** The organization requires two-step sign-in and this person has not set it up. */
export class MfaSetupRequired extends TenantAccessDenied {}
export async function resolveTenantContext(db: Database, userId: string, sessionId: string): Promise<TenantContext> {
  const result = await db.query(`SELECT f."activeOrganizationId" AS "organizationId", m."id" AS "membershipId", COALESCE(array_agg(DISTINCT p."key") FILTER (WHERE p."key" IS NOT NULL), ARRAY[]::TEXT[]) AS permissions,
    (EXISTS(SELECT 1 FROM "OrganizationSettings" s WHERE s."organizationId"=f."activeOrganizationId" AND s."requireMfa") OR EXISTS(SELECT 1 FROM "OrganizationSecurityPolicy" s WHERE s."organizationId"=f."activeOrganizationId" AND s."mfaRequired"))
      AND NOT EXISTS(SELECT 1 FROM "MfaEnrollment" e WHERE e."userId"=$2 AND e."status"='ACTIVE') AS "mfaMissing"
    FROM "RefreshTokenFamily" f JOIN "Organization" o ON o."id" = f."activeOrganizationId" AND o."disabledAt" IS NULL JOIN "OrganizationMembership" m ON m."organizationId" = f."activeOrganizationId" AND m."userId" = f."userId" AND m."status" = 'ACTIVE'
    LEFT JOIN "MembershipRole" mr ON mr."membershipId" = m."id" LEFT JOIN "RolePermission" rp ON rp."roleId" = mr."roleId" LEFT JOIN "Permission" p ON p."id" = rp."permissionId"
    WHERE f."id" = $1 AND f."userId" = $2 AND f."revokedAt" IS NULL GROUP BY f."activeOrganizationId", m."id"`, [sessionId, userId]);
  if (!result.rowCount || !result.rows[0].organizationId) throw new TenantAccessDenied();
  const { mfaMissing, ...context } = result.rows[0];
  if (mfaMissing) throw new MfaSetupRequired('Set up two-step sign-in to continue.');
  return { userId, sessionId, ...context };
}
export const hasAny = (context: { permissions: string[] }, ...permissions: PermissionKey[]) => context.permissions.includes('organization:manage') || permissions.some(permission => context.permissions.includes(permission));
export const isStaff = (context: { permissions: string[] }) => hasAny(context, ...STAFF_PERMISSIONS);
export function requirePermission(context: TenantContext, permission: PermissionKey) { if (!context.permissions.includes(permission)) throw new TenantAccessDenied(); }
/** The organization owner always passes. */
export function requireAny(context: TenantContext, ...permissions: PermissionKey[]) { if (!hasAny(context, ...permissions)) throw new TenantAccessDenied(); }
/**
 * Work is reviewed by someone other than the person who did it. When the organization has nobody else who could,
 * the owner of the work may review it and the caller records that in the audit log.
 */
export async function requireSeparateReviewer(query: Database['query'], context: TenantContext, authorMembershipIds: Array<string | null | undefined>, ...permissions: PermissionKey[]) {
  if (!authorMembershipIds.includes(context.membershipId)) return { selfReviewed: false };
  const others = await query(`SELECT 1 FROM "OrganizationMembership" m JOIN "MembershipRole" mr ON mr."membershipId"=m."id" JOIN "RolePermission" rp ON rp."roleId"=mr."roleId" JOIN "Permission" p ON p."id"=rp."permissionId"
    WHERE m."organizationId"=$1 AND m."status"='ACTIVE' AND p."key"=ANY($2::text[]) AND m."id"<>ALL($3::uuid[]) LIMIT 1`, [context.organizationId, ['organization:manage', ...permissions], authorMembershipIds.filter(Boolean)]);
  if (others.rowCount) throw new TenantAccessDenied('Someone else must review work that you did yourself.');
  return { selfReviewed: true };
}
/** Everyone in the tenant who holds one of the permissions. Used to tell reviewers that something waits for them. */
export async function membersWith(query: Database['query'], organizationId: string, ...permissions: PermissionKey[]) {
  const result = await query<{ id: string }>(`SELECT DISTINCT m."id" FROM "OrganizationMembership" m JOIN "MembershipRole" mr ON mr."membershipId"=m."id" JOIN "RolePermission" rp ON rp."roleId"=mr."roleId" JOIN "Permission" p ON p."id"=rp."permissionId"
    WHERE m."organizationId"=$1 AND m."status"='ACTIVE' AND p."key"=ANY($2::text[])`, [organizationId, permissions]);
  return result.rows.map(row => row.id);
}
export function enforceRecordScope(context: TenantContext, record: { organizationId: string; ownerMembershipId?: string | null; departmentId?: string | null }, scope: { ownerOnly?: boolean; departmentIds?: string[] } = {}) {
  if (record.organizationId !== context.organizationId) throw new TenantAccessDenied();
  if (scope.ownerOnly && record.ownerMembershipId !== context.membershipId) throw new TenantAccessDenied();
  if (scope.departmentIds && (!record.departmentId || !scope.departmentIds.includes(record.departmentId))) throw new TenantAccessDenied();
}
export const projectVendorRecord = <T extends { id: string; name: string; vendorVisibleSummary?: string | null }>(record: T) => ({ id: record.id, name: record.name, summary: record.vendorVisibleSummary ?? null });
export const projectAuditorRecord = <T extends { id: string; name: string; vendorVisibleSummary?: string | null }>(record: T) => ({ id: record.id, name: record.name, summary: record.vendorVisibleSummary ?? null });
export function tenantRepository(db: Database, context: TenantContext) {
  return { async findSample(id: string) { const result = await db.query('SELECT * FROM "TenantSampleRecord" WHERE "id" = $1 AND "organizationId" = $2', [id, context.organizationId]); return result.rows[0] ?? null; }, async renameSample(id: string, name: string) { const result = await db.query('UPDATE "TenantSampleRecord" SET "name" = $3 WHERE "id" = $1 AND "organizationId" = $2 RETURNING *', [id, context.organizationId, name]); return result.rows[0] ?? null; } };
}
export type PermissionKeyList = PermissionKey[];
