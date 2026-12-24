import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { basename, dirname, extname, resolve, sep } from 'node:path';
import type { Database } from './database.js';
import { isStaff, requireAny, resolveTenantContext, TenantAccessDenied, type TenantContext } from './authorization.js';
import { appendAudit } from './governance.js';

export class FileSecurityError extends Error {}
export type FileConfig = { root: string; encryptionSecret: string; grantSecret: string; maxBytes: number; clamHost: string; clamPort: number };
export const FILE_TYPES = new Map([
  ['.pdf', 'application/pdf'], ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'], ['.txt', 'text/plain'], ['.csv', 'text/csv'], ['.json', 'application/json'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
]);
export const PREVIEW_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function storagePath(root: string, key: string) {
  if (key.includes('..') || key.includes('\\') || key.startsWith('/') || /^[A-Za-z]:/.test(key)) throw new FileSecurityError('Unsafe storage key.');
  const base = resolve(root), target = resolve(base, key);
  if (!target.startsWith(base + sep)) throw new FileSecurityError('Storage path escapes its root.');
  return target;
}
export function makeStorageKey() { const id = randomUUID(); return `${id.slice(0, 2)}/${id.slice(2, 4)}/${id}.bin`; }
export async function sha256Stream(chunks: AsyncIterable<Uint8Array>) { const hash = createHash('sha256'); for await (const chunk of chunks) hash.update(chunk); return hash.digest('hex'); }
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function signatureMatches(data: Buffer, mime: string) {
  if (mime === 'application/pdf') return data.subarray(0, 5).toString() === '%PDF-';
  if (mime === 'image/png') return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === 'image/jpeg') return data[0] === 255 && data[1] === 216 && data[2] === 255;
  if (mime === 'image/webp') return data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP';
  if (mime.startsWith('application/vnd.openxmlformats')) return data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
  return !data.includes(0);
}
const keyFrom = (secret: string) => createHash('sha256').update(secret).digest();
function encrypt(data: Buffer, secret: string) { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv), body = Buffer.concat([cipher.update(data), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), body]); }
function decrypt(data: Buffer, secret: string) { const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), data.subarray(0, 12)); decipher.setAuthTag(data.subarray(12, 28)); return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]); }

export async function scanWithClamAv(data: Buffer, host: string, port: number): Promise<'CLEAN' | 'INFECTED'> {
  return new Promise((ok, fail) => {
    const parts: Buffer[] = [];
    const socket = createConnection({ host, port }, () => {
      socket.write('zINSTREAM\0');
      for (let offset = 0; offset < data.length; offset += 65536) { const chunk = data.subarray(offset, offset + 65536), size = Buffer.alloc(4); size.writeUInt32BE(chunk.length); socket.write(size); socket.write(chunk); }
      socket.write(Buffer.alloc(4));
    });
    socket.setTimeout(30000);
    socket.on('data', part => parts.push(part));
    socket.on('end', () => { const response = Buffer.concat(parts).toString(); if (response.includes('FOUND')) ok('INFECTED'); else if (response.includes('OK')) ok('CLEAN'); else fail(new Error('Scanner returned an unknown response.')); });
    socket.on('timeout', () => socket.destroy(new Error('Scanner timeout.')));
    socket.on('error', fail);
  });
}

async function writeStored(config: FileConfig, data: Buffer) {
  const storageKey = makeStorageKey(), path = storagePath(config.root, storageKey);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, encrypt(data, config.encryptionSecret), { flag: 'wx' });
  return { storageKey, path };
}
/** Stores a file that ComplyOS itself produced. It never came from outside, so it does not need a virus scan. */
export async function saveGeneratedFile(query: Database['query'], config: FileConfig, context: { organizationId: string; membershipId: string }, input: { filename: string; mimeType: string; data: Buffer }) {
  const { storageKey } = await writeStored(config, input.data), id = randomUUID(), hash = sha256(input.data);
  await query(`INSERT INTO "File"("id","organizationId","originalFilename","mimeType","size","sha256","storageKey","scanState","scanMessage","createdByMembershipId") VALUES($1,$2,$3,$4,$5,$6,$7,'CLEAN','Made by ComplyOS.',$8)`, [id, context.organizationId, input.filename, input.mimeType, input.data.length, hash, storageKey, context.membershipId]);
  return { id, version: 1, sha256: hash };
}

const LINKED = `(EXISTS(SELECT 1 FROM "EvidenceVersion" x WHERE x."fileId"=f."id") OR EXISTS(SELECT 1 FROM "VendorDocument" x WHERE x."fileId"=f."id") OR EXISTS(SELECT 1 FROM "TaskAttachment" x WHERE x."fileId"=f."id") OR EXISTS(SELECT 1 FROM "AssessmentResponseAttachment" x WHERE x."fileId"=f."id") OR EXISTS(SELECT 1 FROM "CommentFile" x WHERE x."fileId"=f."id"))`;

export function fileStore(db: Database, config: FileConfig) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  const query = db.query.bind(db) as Database['query'];
  /** Staff may open any file in the organization. Everyone else only files that belong to their own work. */
  const accessible = async (context: TenantContext, id: string) => {
    const result = await db.query(`SELECT f.* FROM "File" f WHERE f."id"=$1 AND f."organizationId"=$2 AND f."archivedAt" IS NULL AND ($4 OR f."createdByMembershipId"=$3
      OR EXISTS(SELECT 1 FROM "EvidenceVersion" v JOIN "Evidence" e ON e."id"=v."evidenceId" WHERE v."fileId"=f."id" AND (e."ownerMembershipId"=$3 OR v."version"=e."currentVersion" AND e."status"='APPROVED' AND EXISTS(SELECT 1 FROM "AuditorAccessGrant" g WHERE g."membershipId"=$3 AND g."expiresAt">NOW() AND g."evidenceIds" ? e."id"::text)))
      OR EXISTS(SELECT 1 FROM "VendorDocument" d JOIN "VendorAssessment" a ON a."vendorId"=d."vendorId" WHERE d."fileId"=f."id" AND a."vendorMembershipId"=$3)
      OR EXISTS(SELECT 1 FROM "TaskAttachment" t JOIN "Task" k ON k."id"=t."taskId" WHERE t."fileId"=f."id" AND (k."ownerMembershipId"=$3 OR EXISTS(SELECT 1 FROM "TaskCollaborator" c WHERE c."taskId"=k."id" AND c."membershipId"=$3))))`,
    [id, context.organizationId, context.membershipId, isStaff(context)]);
    if (!result.rowCount) throw new TenantAccessDenied();
    return result.rows[0];
  };
  return {
    limits() { return { maxBytes: config.maxBytes, types: Object.fromEntries(FILE_TYPES) }; },
    async status(userId: string, sessionId: string, id: string) {
      const row = await accessible(await ctx(userId, sessionId), id);
      return { id: row.id, originalFilename: row.originalFilename, mimeType: row.mimeType, size: Number(row.size), scanState: row.scanState, scanAttempts: row.scanAttempts, scanMessage: row.scanMessage };
    },
    async upload(userId: string, sessionId: string, input: { filename: string; mimeType: string; data: Buffer }, requestId: string) {
      const context = await ctx(userId, sessionId);
      // eslint-disable-next-line no-control-regex -- control characters are what this removes
      const name = basename(input.filename).replace(/[\x00-\x1f"<>|:*?\\/]/g, '_').slice(0, 255), expected = FILE_TYPES.get(extname(name).toLowerCase());
      if (!expected || expected !== input.mimeType) throw new FileSecurityError(`This kind of file is not allowed. Use one of: ${[...FILE_TYPES.keys()].join(', ')}.`);
      const { data } = input;
      if (!data.length || data.length > config.maxBytes) throw new FileSecurityError(`A file can be up to ${Math.floor(config.maxBytes / 1048576)} MB and cannot be empty.`);
      if (!signatureMatches(data, input.mimeType)) throw new FileSecurityError('The content of this file does not match its name.');
      const hash = sha256(data);
      const duplicate = await db.query(`SELECT "id","scanState" FROM "File" WHERE "organizationId"=$1 AND "sha256"=$2 AND "createdByMembershipId"=$3 AND "originalFilename"=$4 AND "archivedAt" IS NULL AND "scanState"<>'ERROR' LIMIT 1`, [context.organizationId, hash, context.membershipId, name]);
      if (duplicate.rowCount) return { ...duplicate.rows[0], duplicate: true };
      const id = randomUUID(), { storageKey, path } = await writeStored(config, data);
      try {
        const result = await db.query(`WITH file AS (INSERT INTO "File"("id","organizationId","originalFilename","mimeType","size","sha256","storageKey","createdByMembershipId") VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING "id","originalFilename","mimeType","scanState"), job AS (INSERT INTO "FileScanJob"("fileId") SELECT "id" FROM file) SELECT * FROM file`,
          [id, context.organizationId, name, input.mimeType, data.length, hash, storageKey, context.membershipId]);
        await appendAudit(query, { organizationId: context.organizationId, actorUserId: userId, actorMembershipId: context.membershipId, action: 'file.uploaded', resourceType: 'File', resourceId: id, after: { mimeType: input.mimeType, size: data.length, sha256: hash, scanState: 'PENDING' }, requestId });
        return result.rows[0];
      } catch (error) { await unlink(path).catch(() => undefined); throw error; }
    },
    /** Puts a file whose scan failed back in the queue. */
    async rescan(userId: string, sessionId: string, id: string) {
      const row = await accessible(await ctx(userId, sessionId), id);
      if (row.scanState !== 'ERROR') throw new FileSecurityError('Only a file whose virus check failed can be checked again.');
      await db.query(`UPDATE "File" SET "scanState"='PENDING',"scanMessage"=NULL,"updatedAt"=NOW() WHERE "id"=$1`, [id]);
      await db.query(`INSERT INTO "FileScanJob"("fileId") VALUES($1) ON CONFLICT("fileId") DO UPDATE SET "status"='PENDING',"attempts"=0,"availableAt"=NOW(),"updatedAt"=NOW()`, [id]);
      return { id, scanState: 'PENDING' };
    },
    async grant(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId), row = await accessible(context, id);
      if (row.scanState !== 'CLEAN') throw new FileSecurityError('This file has not passed its virus check, so it cannot be opened.');
      const grantId = randomUUID(), expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      const payload = `${grantId}.${id}.${row.version}.${context.organizationId}.${context.membershipId}.${sessionId}.${expiresAt.getTime()}`;
      const signature = createHmac('sha256', config.grantSecret).update(payload).digest('base64url');
      await db.query('INSERT INTO "FileDownloadGrant"("id","fileId","fileVersion","organizationId","membershipId","sessionId","expiresAt") VALUES($1,$2,$3,$4,$5,$6,$7)', [grantId, id, row.version, context.organizationId, context.membershipId, sessionId, expiresAt]);
      return { token: `${Buffer.from(payload).toString('base64url')}.${signature}`, expiresAt: expiresAt.toISOString() };
    },
    async download(userId: string, sessionId: string, token: string, requestId: string) {
      const [encoded, signature] = token.split('.'), payload = Buffer.from(encoded ?? '', 'base64url').toString();
      const expected = createHmac('sha256', config.grantSecret).update(payload).digest(), given = Buffer.from(signature ?? '', 'base64url');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new FileSecurityError('Invalid download grant.');
      const [grantId, fileId, version, organizationId, membershipId, grantSession, expiry] = payload.split('.'), context = await ctx(userId, sessionId);
      if (context.organizationId !== organizationId || context.membershipId !== membershipId || sessionId !== grantSession || Date.now() > Number(expiry)) throw new TenantAccessDenied();
      const result = await db.query(`SELECT f.* FROM "FileDownloadGrant" g JOIN "File" f ON f."id"=g."fileId" WHERE g."id"=$1 AND g."fileId"=$2 AND g."fileVersion"=$3 AND g."revokedAt" IS NULL AND g."expiresAt">NOW() AND f."scanState"='CLEAN' AND f."archivedAt" IS NULL`, [grantId, fileId, Number(version)]);
      if (!result.rowCount) throw new TenantAccessDenied();
      const row = result.rows[0], data = decrypt(await readFile(storagePath(config.root, row.storageKey)), config.encryptionSecret);
      await appendAudit(query, { organizationId: context.organizationId, actorUserId: userId, actorMembershipId: context.membershipId, action: 'file.downloaded', resourceType: 'File', resourceId: fileId, after: { version: Number(version) }, requestId });
      return { data, mimeType: row.mimeType as string, filename: row.originalFilename as string };
    },
    /** An image marked with the name of the person looking at it. */
    async preview(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId), row = await accessible(context, id);
      if (!PREVIEW_TYPES.has(row.mimeType)) throw new FileSecurityError('This format is download-only.');
      if (row.scanState !== 'CLEAN') throw new FileSecurityError('This file has not passed its virus check, so it cannot be opened.');
      const data = decrypt(await readFile(storagePath(config.root, row.storageKey)), config.encryptionSecret);
      const person = await db.query('SELECT u."email",o."name" FROM "User" u,"Organization" o WHERE u."id"=$1 AND o."id"=$2', [userId, context.organizationId]);
      const mark = `${person.rows[0].email} - ${person.rows[0].name}`.replace(/[&<>"]/g, character => `&#${character.charCodeAt(0)};`);
      return { mimeType: 'image/svg+xml', data: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><image href="data:${row.mimeType};base64,${data.toString('base64')}" width="1200" height="900" preserveAspectRatio="xMidYMid meet"/><text x="20" y="880" fill="white" stroke="black" stroke-width="0.5" font-family="sans-serif" font-size="18">${mark}</text></svg>`) };
    },
    async retentionEligible(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      requireAny(context);
      return (await db.query(`SELECT f."id",f."originalFilename",f."size"::float AS size,f."createdAt" FROM "File" f JOIN "OrganizationSettings" os ON os."organizationId"=f."organizationId" WHERE f."organizationId"=$1 AND NOT ${LINKED} AND f."legalHold"=FALSE AND f."archivedAt" IS NULL AND COALESCE(f."expiresAt",f."createdAt"+(os."retentionDays"||' days')::interval)<NOW() ORDER BY f."createdAt" LIMIT 500`, [context.organizationId])).rows;
    },
    async purge(userId: string, sessionId: string, requestId: string) {
      const context = await ctx(userId, sessionId), rows = await this.retentionEligible(userId, sessionId);
      let purged = 0;
      for (const row of rows) {
        const file = await db.query(`UPDATE "File" f SET "archivedAt"=NOW() WHERE f."id"=$1 AND f."organizationId"=$2 AND f."archivedAt" IS NULL AND NOT ${LINKED} RETURNING "storageKey"`, [row.id, context.organizationId]);
        if (!file.rowCount) continue;
        await unlink(storagePath(config.root, file.rows[0].storageKey)).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
        await appendAudit(query, { organizationId: context.organizationId, actorUserId: userId, actorMembershipId: context.membershipId, action: 'file.purged', resourceType: 'File', resourceId: row.id, requestId });
        purged++;
      }
      return { purged };
    },
  };
}

export async function processFileScans(db: Database, config: FileConfig) {
  const jobs = await db.query(`UPDATE "FileScanJob" SET "status"='PROCESSING',"updatedAt"=NOW() WHERE "fileId" IN (SELECT "fileId" FROM "FileScanJob" WHERE ("status"='PENDING' AND "availableAt"<=NOW()) OR ("status"='PROCESSING' AND "updatedAt"<NOW()-INTERVAL '5 minutes') ORDER BY "updatedAt" FOR UPDATE SKIP LOCKED LIMIT 10) RETURNING "fileId","attempts"`);
  for (const job of jobs.rows) {
    const attempts = job.attempts + 1;
    try {
      const file = await db.query('SELECT * FROM "File" WHERE "id"=$1', [job.fileId]);
      if (!file.rowCount) continue;
      const row = file.rows[0], data = decrypt(await readFile(storagePath(config.root, row.storageKey)), config.encryptionSecret);
      const state = await scanWithClamAv(data, config.clamHost, config.clamPort);
      await db.query('UPDATE "File" SET "scanState"=$2,"scanAttempts"=$3,"scanMessage"=$4,"updatedAt"=NOW() WHERE "id"=$1', [row.id, state, attempts, state === 'CLEAN' ? 'No virus found.' : 'A virus was found. This file cannot be opened.']);
      await db.query(`UPDATE "FileScanJob" SET "status"='COMPLETED',"attempts"=$2,"updatedAt"=NOW() WHERE "fileId"=$1`, [row.id, attempts]);
    } catch (error) {
      const failed = attempts >= 3;
      await db.query('UPDATE "File" SET "scanState"=$4,"scanAttempts"=$2,"scanMessage"=$3,"updatedAt"=NOW() WHERE "id"=$1', [job.fileId, attempts, 'The virus check could not run. The file stays locked.', failed ? 'ERROR' : 'PENDING']);
      await db.query(`UPDATE "FileScanJob" SET "status"=$2,"attempts"=$3::int,"lastError"=$4,"availableAt"=NOW()+($3::int*INTERVAL '30 seconds'),"updatedAt"=NOW() WHERE "fileId"=$1`, [job.fileId, failed ? 'FAILED' : 'PENDING', attempts, error instanceof Error ? error.message : 'Scanner error']);
    }
  }
}
