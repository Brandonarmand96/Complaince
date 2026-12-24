import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Database } from './database.js';
import { transaction } from './database.js';
import { decryptSecret, encryptSecret, generateTotpSecret, verifyTotp } from './mfa.js';
import { resolveTenantContext, TenantAccessDenied } from './authorization.js';
import { appendAudit } from './governance.js';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export class SecurityPolicyError extends Error {}
export interface BreachChecker { check(password: string): Promise<'safe' | 'compromised' | 'unavailable'> }
const COMMON = ['password', 'passw0rd', 'letmein', 'welcome', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'iloveyou', 'admin', 'administrator', 'changeme', 'dragon', 'monkey', 'football', 'baseball', 'superman', 'batman', 'trustno', 'sunshine', 'princess', 'starwars', 'whatever', 'michael', 'jennifer', 'complyos', 'company', 'secret', 'default', 'master', 'login', 'google', 'computer', 'internet', 'summer', 'winter', 'spring', 'autumn', 'january', 'february', 'october', 'november', 'december', 'monday', 'friday'];
const SEQUENCES = '01234567890123456789 98765432109876543210 abcdefghijklmnopqrstuvwxyz zyxwvutsrqponmlkjihgfedcba qwertyuiopasdfghjklzxcvbnm';
/** Offline check: a password that is one common word, a run of keys or a repeated piece, dressed up with digits and symbols. */
export function isPredictablePassword(password: string) {
  const lower = password.toLowerCase();
  const plain = lower.replace(/@/g, 'a').replace(/\$/g, 's').replace(/0/g, 'o').replace(/[1!]/g, 'i').replace(/3/g, 'e');
  for (const value of [lower, plain]) {
    const letters = value.replace(/[^a-z]/g, '');
    if (COMMON.some(word => letters.length > 0 && letters.replaceAll(word, '') === '')) return true;
    if (/^(.{1,6})\1+.{0,3}$/.test(value)) return true;
  }
  const core = lower.replace(/[^a-z0-9]/g, '');
  return core.length < 6 || SEQUENCES.split(' ').some(run => run.includes(core)) || new Set(core).size < 4;
}
export function fixtureBreachChecker(compromised: string[] = []): BreachChecker { const values = new Set(compromised.map(value => value.toLowerCase())); return { async check(password) { return values.has(password.toLowerCase()) || isPredictablePassword(password) ? 'compromised' : 'safe'; } }; }
/** Adds the public breached-password list. Only the first five characters of the SHA-1 hash leave this server. */
export function rangeBreachChecker(url = 'https://api.pwnedpasswords.com/range/'): BreachChecker {
  const offline = fixtureBreachChecker();
  return { async check(password) {
    if (await offline.check(password) === 'compromised') return 'compromised';
    const digest = createHash('sha1').update(password).digest('hex').toUpperCase();
    try {
      const response = await fetch(url + digest.slice(0, 5), { signal: AbortSignal.timeout(3000), headers: { 'Add-Padding': 'true' } });
      if (!response.ok) return 'unavailable';
      return (await response.text()).split(/\r?\n/).some(line => { const [suffix, count] = line.split(':'); return suffix === digest.slice(5) && Number(count) > 0; }) ? 'compromised' : 'safe';
    } catch { return 'unavailable'; }
  } };
}
let defaultBreachChecker = fixtureBreachChecker();
export function useBreachChecker(checker: BreachChecker) { defaultBreachChecker = checker; }
export async function enforcePasswordPolicy(db: Database, password: string, organizationIds: string[] = [], breach: BreachChecker = defaultBreachChecker) {
  const result = organizationIds.length ? await db.query('SELECT MAX("minimumPasswordLength") AS length, bool_or("requireUppercase") AS upper, bool_or("requireLowercase") AS lower, bool_or("requireNumber") AS number, bool_or("requireSymbol") AS symbol FROM "OrganizationSecurityPolicy" WHERE "organizationId" = ANY($1::uuid[])', [organizationIds]) : { rows: [{}] };
  const policy = result.rows[0] ?? {}; const minimum = Number(policy.length ?? 12);
  if (password.length < minimum || (policy.upper && !/[A-Z]/.test(password)) || (policy.lower && !/[a-z]/.test(password)) || (policy.number && !/\d/.test(password)) || (policy.symbol && !/[^A-Za-z0-9]/.test(password))) throw new SecurityPolicyError('Password does not meet the organization policy.');
  const breachResult = await breach.check(password); if (breachResult === 'compromised') throw new SecurityPolicyError('Choose a password that has not appeared in known breaches.');
  // Fail open on provider unavailability: length/complexity still apply and the local audit boundary remains available.
}
const transitions: Record<string, string[]> = { ACTIVE: ['INACTIVE', 'SUSPENDED'], INVITED: ['ACTIVE', 'INACTIVE'], INACTIVE: ['ACTIVE'], SUSPENDED: ['ACTIVE', 'INACTIVE'] };
/** Nobody may remove the last person who can manage the organization. */
export async function assertOwnerRemains(query: Database['query'], organizationId: string, exceptMembershipId: string) {
  const others = await query(`SELECT 1 FROM "OrganizationMembership" m JOIN "User" u ON u."id"=m."userId" AND u."status"='ACTIVE' JOIN "MembershipRole" mr ON mr."membershipId"=m."id" JOIN "RolePermission" rp ON rp."roleId"=mr."roleId" JOIN "Permission" p ON p."id"=rp."permissionId" WHERE m."organizationId"=$1 AND m."status"='ACTIVE' AND p."key"='organization:manage' AND m."id"<>$2 LIMIT 1`, [organizationId, exceptMembershipId]);
  if (!others.rowCount) throw new SecurityPolicyError('This is the last person who can manage the organization. Give someone else that role first.');
}
export function securityStore(db: Database, masterSecret: string) {
  return {
    /** Changes a person's access to one organization. Their account and their other organizations are not touched. */
    async transitionUserStatus(actorUserId: string, organizationId: string, targetUserId: string, status: string, requestId = 'internal') {
      return transaction(db, async client => {
        const query = client.query.bind(client) as Database['query'];
        // One change at a time per organization, so two administrators cannot remove each other.
        await query('SELECT 1 FROM "Organization" WHERE "id"=$1 FOR UPDATE', [organizationId]);
        const actor = await query(`SELECT m."id",array_agg(p."key") AS permissions FROM "OrganizationMembership" m JOIN "MembershipRole" mr ON mr."membershipId"=m."id" JOIN "RolePermission" rp ON rp."roleId"=mr."roleId" JOIN "Permission" p ON p."id"=rp."permissionId" WHERE m."userId"=$1 AND m."organizationId"=$2 AND m."status"='ACTIVE' GROUP BY m."id"`, [actorUserId, organizationId]);
        if (!(actor.rows[0]?.permissions as string[] | undefined)?.includes('users:manage')) throw new TenantAccessDenied();
        const target = await query('SELECT m."id",m."status",EXISTS(SELECT 1 FROM "MembershipRole" mr JOIN "RolePermission" rp ON rp."roleId"=mr."roleId" JOIN "Permission" p ON p."id"=rp."permissionId" WHERE mr."membershipId"=m."id" AND p."key"=\'organization:manage\') AS manages FROM "OrganizationMembership" m WHERE m."userId"=$1 AND m."organizationId"=$2 FOR UPDATE OF m', [targetUserId, organizationId]);
        const current = target.rows[0];
        if (!current || !transitions[current.status]?.includes(status)) throw new SecurityPolicyError('This status change is not possible.');
        if (targetUserId === actorUserId) throw new SecurityPolicyError('You cannot change your own status.');
        if (current.manages && !(actor.rows[0].permissions as string[]).includes('organization:manage')) throw new TenantAccessDenied();
        if (status !== 'ACTIVE' && current.manages) await assertOwnerRemains(query, organizationId, current.id);
        await query('UPDATE "OrganizationMembership" SET "status"=$2,"updatedAt"=NOW() WHERE "id"=$1', [current.id, status]);
        if (status !== 'ACTIVE') {
          await query('UPDATE "RefreshTokenFamily" SET "activeOrganizationId"=NULL WHERE "userId"=$1 AND "activeOrganizationId"=$2', [targetUserId, organizationId]);
          await query('UPDATE "FileDownloadGrant" SET "revokedAt"=COALESCE("revokedAt",NOW()) WHERE "membershipId"=$1', [current.id]);
        }
        await appendAudit(query, { organizationId, actorUserId, actorMembershipId: actor.rows[0].id, action: 'membership.status.changed', resourceType: 'OrganizationMembership', resourceId: current.id, before: { status: current.status }, after: { status }, requestId });
        return { status };
      });
    },
    async beginMfaEnrollment(userId: string, email: string) {
      const secret = generateTotpSecret(), encrypted = encryptSecret(secret, masterSecret);
      // An enrollment that already works keeps working until the new code is confirmed.
      await db.query('INSERT INTO "MfaEnrollment" ("userId","encryptedSecret","pendingSecret","status") VALUES ($1,$2,$2,\'PENDING\') ON CONFLICT ("userId") DO UPDATE SET "pendingSecret"=EXCLUDED."pendingSecret","updatedAt"=NOW()', [userId, encrypted]);
      return { secret, otpauthUri: `otpauth://totp/ComplyOS:${encodeURIComponent(email)}?secret=${secret}&issuer=ComplyOS` };
    },
    async confirmMfaEnrollment(userId: string, code: string) {
      const row = (await db.query('SELECT "pendingSecret" FROM "MfaEnrollment" WHERE "userId"=$1', [userId])).rows[0];
      if (!row?.pendingSecret || !verifyTotp(decryptSecret(row.pendingSecret, masterSecret), code)) throw new SecurityPolicyError('The authentication code is invalid.');
      const codes = Array.from({ length: 10 }, () => randomBytes(5).toString('hex').toUpperCase());
      await transaction(db, async client => {
        await client.query('UPDATE "MfaEnrollment" SET "encryptedSecret"="pendingSecret","pendingSecret"=NULL,"status"=\'ACTIVE\',"confirmedAt"=NOW(),"updatedAt"=NOW() WHERE "userId"=$1', [userId]);
        await client.query('DELETE FROM "MfaRecoveryCode" WHERE "userId"=$1', [userId]);
        for (const codeValue of codes) await client.query('INSERT INTO "MfaRecoveryCode" ("id","userId","codeHash") VALUES ($1,$2,$3)', [randomUUID(), userId, hash(codeValue)]);
      });
      return { enabled: true, recoveryCodes: codes.map(value => `${value.slice(0, 5)}-${value.slice(5)}`) };
    },
    async mfaResetRequests(userId: string, sessionId: string) {
      const context = await resolveTenantContext(db, userId, sessionId);
      return (await db.query('SELECT r."id",r."createdAt",u."displayName",u."email" FROM "MfaResetRequest" r JOIN "User" u ON u."id"=r."userId" WHERE r."organizationId"=$1 AND r."approverMembershipId"=$2 AND r."status"=\'PENDING\' ORDER BY r."createdAt"', [context.organizationId, context.membershipId])).rows;
    },
    async requestMfaReset(userId: string, organizationId: string) { const member = await db.query('SELECT 1 FROM "OrganizationMembership" WHERE "userId"=$1 AND "organizationId"=$2 AND "status"=\'ACTIVE\'', [userId, organizationId]); if (!member.rowCount) throw new TenantAccessDenied(); const approver = await db.query(`SELECT m."id" FROM "OrganizationMembership" m JOIN "MembershipRole" mr ON mr."membershipId"=m."id" JOIN "Role" r ON r."id"=mr."roleId" WHERE m."organizationId"=$1 AND m."status"='ACTIVE' AND r."name"='Organization Owner' AND m."userId"<>$2 ORDER BY m."createdAt" LIMIT 1`, [organizationId, userId]); if (!approver.rowCount) throw new SecurityPolicyError('No designated approver is available.'); const id = randomUUID(); await db.query('INSERT INTO "MfaResetRequest" ("id","userId","organizationId","approverMembershipId") VALUES ($1,$2,$3,$4)', [id, userId, organizationId, approver.rows[0].id]); return { id, status: 'PENDING' as const }; },
    async approveMfaReset(approverUserId: string, requestId: string) { return transaction(db, async client => { const request = await client.query('SELECT r.* FROM "MfaResetRequest" r JOIN "OrganizationMembership" m ON m."id"=r."approverMembershipId" WHERE r."id"=$1 AND r."status"=\'PENDING\' AND m."userId"=$2 FOR UPDATE OF r', [requestId, approverUserId]); const row = request.rows[0]; if (!row) throw new TenantAccessDenied(); await client.query('DELETE FROM "MfaEnrollment" WHERE "userId"=$1', [row.userId]); await client.query('UPDATE "MfaResetRequest" SET "status"=\'APPROVED\', "resolvedAt"=NOW() WHERE "id"=$1', [requestId]); await client.query('UPDATE "RefreshTokenFamily" SET "revokedAt"=COALESCE("revokedAt",NOW()) WHERE "userId"=$1', [row.userId]); return { approved: true } as const; }); },
  };
}
