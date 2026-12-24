import { randomUUID } from 'node:crypto';
import type { Database } from './database.js';
import { requireAny, resolveTenantContext, TenantAccessDenied, type PermissionKeyList } from './authorization.js';
import { writeWorkbook } from './documents.js';
import { checkRow, csvExport, IMPORT_TARGETS, memberDirectory } from './reports-imports.js';

const REGISTER: PermissionKeyList = ['reports:read', 'compliance:manage', 'risks:manage', 'audits:manage', 'controls:manage'];
const exportSql: Record<string, string> = {
  risks: 'SELECT "reference","title","category","status","inherentScore","residualScore","reviewDate" FROM "Risk" WHERE "organizationId"=$1 ORDER BY "reference"',
  controls: 'SELECT "reference","title","type","category","frequency" FROM "UnifiedControl" WHERE "organizationId"=$1 OR "organizationId" IS NULL ORDER BY "reference"',
  assessments: 'SELECT "name","type","status","approvedAt" FROM "Assessment" WHERE "organizationId"=$1 ORDER BY "name"',
  findings: 'SELECT "title","type","severity","status","dueDate" FROM "Finding" WHERE "organizationId"=$1 ORDER BY "dueDate"',
  tasks: 'SELECT "title","type","priority","status","dueDate","progress" FROM "Task" WHERE "organizationId"=$1 ORDER BY "dueDate"',
  assets: 'SELECT "name","type","classification","criticality","lifecycleStatus","hostname" FROM "Asset" WHERE "organizationId"=$1 ORDER BY "name"',
  vendors: 'SELECT "name","service","classificationTier","contractEndDate" FROM "Vendor" WHERE "organizationId"=$1 ORDER BY "name"',
  evidence: 'SELECT "title","type","classification","status","collectedAt","validUntil" FROM "Evidence" WHERE "organizationId"=$1 ORDER BY "title"',
};

export function exportImportHandlers(db: Database) {
  return {
    async exportRecords(userId: string, sessionId: string, type: string, format: string) {
      const context = await resolveTenantContext(db, userId, sessionId);
      requireAny(context, ...REGISTER);
      const sql = Object.hasOwn(exportSql, type) ? exportSql[type] : undefined;
      if (!sql || !['csv', 'excel'].includes(format)) throw new TenantAccessDenied();
      const rows = (await db.query(sql, [context.organizationId])).rows;
      return format === 'csv'
        ? { body: Buffer.from(`\uFEFF${csvExport(rows)}`), contentType: 'text/csv; charset=utf-8', filename: `${type}.csv` }
        : { body: await writeWorkbook(rows, type), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: `${type}.xlsx` };
    },
    async processImport(id: string) {
      const session = await db.query(`SELECT * FROM "ImportSession" WHERE "id"=$1 AND "status"='RUNNING'`, [id]);
      if (!session.rowCount) return null;
      const { organizationId, targetType, previewRows } = session.rows[0];
      const target = IMPORT_TARGETS[targetType];
      const people = await memberDirectory(db, organizationId);
      const errors: Array<{ row: number; message: string }> = [];
      let created = 0, skipped = 0;
      for (const [index, row] of (previewRows as Array<Record<string, string>>).entries()) {
        const problem = target ? checkRow(row, target.columns, people) : 'Unsupported import target.';
        if (problem) { errors.push({ row: index + 2, message: problem }); continue; }
        try { await importRow(db, organizationId, targetType, row, people); created++; }
        catch (error) {
          if ((error as { code?: string }).code === '23505') { skipped++; errors.push({ row: index + 2, message: 'Skipped. A record with this reference already exists.' }); }
          else errors.push({ row: index + 2, message: 'This row could not be saved.' });
        }
      }
      const failed = errors.length - skipped;
      await db.query(`UPDATE "ImportSession" SET "status"='COMPLETED',"createdCount"=$2,"skippedCount"=$3,"failedCount"=$4,"errors"=$5,"updatedAt"=NOW() WHERE "id"=$1`, [id, created, skipped, failed, JSON.stringify(errors)]);
      return { created, skipped, failed, errors };
    },
  };
}

async function importRow(db: Database, organizationId: string, type: string, row: Record<string, string>, people: Map<string, string>) {
  const owner = people.get((row.owner ?? '').toLowerCase());
  if (type === 'ASSET') await db.query('INSERT INTO "Asset"("id","organizationId","name","type","ownerMembershipId","classification","criticality") VALUES($1,$2,$3,$4,$5,$6,$7)', [randomUUID(), organizationId, row.name, row.type, owner, row.classification || 'INTERNAL', row.criticality || 'MEDIUM']);
  else if (type === 'RISK') await db.query('INSERT INTO "Risk"("id","organizationId","reference","title","category","threat","vulnerability","ownerMembershipId","reviewDate") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [randomUUID(), organizationId, row.reference, row.title, row.category || 'OTHER', row.threat, row.vulnerability, owner, row.reviewDate || null]);
  else if (type === 'VENDOR') await db.query('INSERT INTO "Vendor"("id","organizationId","name","service","businessOwnerMembershipId","contractEndDate") VALUES($1,$2,$3,$4,$5,$6)', [randomUUID(), organizationId, row.name, row.service, owner, row.contractEndDate || null]);
  else {
    const id = randomUUID();
    await db.query(`WITH control AS (INSERT INTO "UnifiedControl"("id","organizationId","reference","title","objective","type","category","frequency") VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING "id")
      INSERT INTO "ControlImplementation"("id","organizationId","controlId","implementationScope","status") SELECT $9,$2,"id",'{}','PLANNED' FROM control`,
    [id, organizationId, row.reference, row.title, row.objective, row.type || 'PREVENTIVE', row.category || 'General', row.frequency || 'ANNUALLY', randomUUID()]);
  }
}

export async function processMappedImports(db: Database) {
  const queued = await db.query(`UPDATE "ImportSession" SET "status"='RUNNING',"updatedAt"=NOW() WHERE "id" IN (SELECT "id" FROM "ImportSession" WHERE "status"='QUEUED' FOR UPDATE SKIP LOCKED LIMIT 5) RETURNING "id"`);
  const handlers = exportImportHandlers(db);
  for (const row of queued.rows) {
    try { await handlers.processImport(row.id); }
    catch { await db.query(`UPDATE "ImportSession" SET "status"='FAILED',"updatedAt"=NOW() WHERE "id"=$1`, [row.id]); }
  }
  return queued.rows.length;
}
