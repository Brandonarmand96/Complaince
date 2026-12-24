import { createHmac, randomUUID } from 'node:crypto';
import { transaction, type Database } from './database.js';
import { resolveTenantContext, TenantAccessDenied } from './authorization.js';
import type { Mailer } from './mail.js';
import { notify } from './notify.js';

export type Delivery = { url: string; body: Record<string, unknown>; secret?: string };
const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
/** The hour, weekday and date on the clock of the person who receives the message. */
function localTime(now: Date, timezone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(part => [part.type, part.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, minutes: Number(parts.hour) * 60 + Number(parts.minute), weekday: new Date(`${date}T00:00:00Z`).getUTCDay() };
}
export function nextAllowedDelivery(now: Date, preference: { quietStart?: string | null; quietEnd?: string | null; timezone: string }) {
  if (!preference.quietStart || !preference.quietEnd) return now;
  const current = localTime(now, preference.timezone).minutes, start = minutes(preference.quietStart), end = minutes(preference.quietEnd);
  const quiet = start > end ? current >= start || current < end : current >= start && current < end;
  return quiet ? new Date(now.getTime() + (end - current + 1440) % 1440 * 60000) : now;
}
async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Notification delivery failed: ${response.status}`);
}
export const notificationAdapters = {
  email: async (mailer: Mailer, input: { to: string; title: string; body: string }) => mailer.send({ to: input.to, subject: input.title, text: input.body }),
  slack: async (input: Delivery) => post(input.url, { text: input.body.text }),
  teams: async (input: Delivery) => post(input.url, { type: 'message', text: input.body.text }),
  webhook: async (input: Delivery) => post(input.url, input.body, { 'x-complyos-signature': `sha256=${createHmac('sha256', input.secret ?? '').update(JSON.stringify(input.body)).digest('hex')}` }),
  sms: async (input: Delivery & { category: string }) => input.category === 'CRITICAL' ? post(input.url, input.body) : undefined,
};

export function notificationSearchStore(db: Database) {
  const ctx = (userId: string, sessionId: string) => resolveTenantContext(db, userId, sessionId);
  return {
    async create(input: { organizationId: string; recipientMembershipId: string; eventKey: string; category: string; title: string; body: string; resourceType?: string; resourceId?: string; resourceUrl?: string }) {
      return (await db.query(`INSERT INTO "Notification"("id","organizationId","recipientMembershipId","eventKey","category","title","body","resourceType","resourceId","resourceUrl") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT("organizationId","recipientMembershipId","eventKey") DO UPDATE SET "eventKey"=EXCLUDED."eventKey" RETURNING *`,
        [randomUUID(), input.organizationId, input.recipientMembershipId, input.eventKey, input.category, input.title, input.body, input.resourceType ?? null, input.resourceId ?? null, input.resourceUrl ?? null])).rows[0];
    },
    async list(userId: string, sessionId: string, input: { page: number; unread?: boolean; category?: string }) {
      const context = await ctx(userId, sessionId);
      const [rows, counts] = await Promise.all([
        db.query(`SELECT * FROM "Notification" WHERE "organizationId"=$1 AND "recipientMembershipId"=$2 AND ($4=FALSE OR "readAt" IS NULL) AND ($5::text IS NULL OR "category"=$5) ORDER BY "createdAt" DESC,"id" LIMIT 25 OFFSET $3`, [context.organizationId, context.membershipId, (input.page - 1) * 25, Boolean(input.unread), input.category ?? null]),
        db.query(`SELECT COUNT(*) FILTER (WHERE ($3=FALSE OR "readAt" IS NULL) AND ($4::text IS NULL OR "category"=$4))::int AS total,COUNT(*) FILTER (WHERE "readAt" IS NULL)::int AS unread FROM "Notification" WHERE "organizationId"=$1 AND "recipientMembershipId"=$2`, [context.organizationId, context.membershipId, Boolean(input.unread), input.category ?? null]),
      ]);
      return { data: rows.rows, total: counts.rows[0].total as number, unread: counts.rows[0].unread as number, page: input.page, limit: 25 };
    },
    async read(userId: string, sessionId: string, id: string) {
      const context = await ctx(userId, sessionId);
      const result = await db.query('UPDATE "Notification" SET "readAt"=COALESCE("readAt",NOW()) WHERE "id"=$1 AND "organizationId"=$2 AND "recipientMembershipId"=$3 RETURNING *', [id, context.organizationId, context.membershipId]);
      if (!result.rowCount) throw new TenantAccessDenied();
      return result.rows[0];
    },
    async readAll(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      const result = await db.query('UPDATE "Notification" SET "readAt"=NOW() WHERE "organizationId"=$1 AND "recipientMembershipId"=$2 AND "readAt" IS NULL', [context.organizationId, context.membershipId]);
      return { read: result.rowCount ?? 0 };
    },
    async preference(userId: string, sessionId: string, input: { channels: string[]; frequency: string; digestDay?: number; quietStart?: string; quietEnd?: string; timezone: string }) {
      const context = await ctx(userId, sessionId);
      return (await db.query(`INSERT INTO "NotificationPreference"("organizationId","membershipId","channels","frequency","digestDay","quietStart","quietEnd","timezone") VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT("organizationId","membershipId") DO UPDATE SET "channels"=$3,"frequency"=$4,"digestDay"=$5,"quietStart"=$6,"quietEnd"=$7,"timezone"=$8,"updatedAt"=NOW() RETURNING *`,
      [context.organizationId, context.membershipId, JSON.stringify(input.channels), input.frequency, input.digestDay ?? null, input.quietStart ?? null, input.quietEnd ?? null, input.timezone])).rows[0];
    },
    async getPreference(userId: string, sessionId: string) {
      const context = await ctx(userId, sessionId);
      const [preference, organization] = await Promise.all([
        db.query('SELECT * FROM "NotificationPreference" WHERE "organizationId"=$1 AND "membershipId"=$2', [context.organizationId, context.membershipId]),
        db.query('SELECT s."emailNotifications",o."timezone" FROM "Organization" o LEFT JOIN "OrganizationSettings" s ON s."organizationId"=o."id" WHERE o."id"=$1', [context.organizationId]),
      ]);
      return { ...(preference.rows[0] ?? { channels: ['IN_APP'], frequency: 'IMMEDIATE', digestDay: null, quietStart: null, quietEnd: null, timezone: organization.rows[0]?.timezone ?? 'UTC' }), emailAllowed: organization.rows[0]?.emailNotifications ?? true };
    },
  };
}

const DIGEST_HOUR = 8 * 60;
/** Emails what people have not read yet, as often as each of them asked. */
export async function deliverNotificationEmails(db: Database, mailer: Mailer, webOrigin: string, now = new Date()) {
  const people = await db.query(`SELECT p."membershipId",p."organizationId",p."frequency",p."digestDay",p."quietStart",p."quietEnd",p."timezone",u."email",o."name" AS organization,
      (SELECT MAX("emailedAt") FROM "Notification" x WHERE x."recipientMembershipId"=p."membershipId") AS "lastEmailAt"
    FROM "NotificationPreference" p JOIN "OrganizationMembership" m ON m."id"=p."membershipId" AND m."status"='ACTIVE' JOIN "User" u ON u."id"=m."userId" JOIN "Organization" o ON o."id"=p."organizationId" LEFT JOIN "OrganizationSettings" s ON s."organizationId"=o."id"
    WHERE p."channels" ? 'EMAIL' AND COALESCE(s."emailNotifications",TRUE) AND EXISTS(SELECT 1 FROM "Notification" n WHERE n."recipientMembershipId"=p."membershipId" AND n."emailedAt" IS NULL AND n."readAt" IS NULL AND n."createdAt">NOW()-INTERVAL '14 days') LIMIT 200`);
  let sent = 0;
  const failures: string[] = [];
  for (const person of people.rows) {
    if (nextAllowedDelivery(now, person) > now) continue;
    if (person.frequency !== 'IMMEDIATE') {
      const local = localTime(now, person.timezone);
      if (local.minutes < DIGEST_HOUR || person.lastEmailAt && localTime(new Date(person.lastEmailAt), person.timezone).date === local.date) continue;
      if (person.frequency === 'WEEKLY' && local.weekday !== (person.digestDay ?? 1)) continue;
    }
    // Claimed before sending, so two workers cannot email the same thing.
    const claimed = await db.query(`UPDATE "Notification" SET "emailedAt"=NOW() WHERE "id" IN (SELECT "id" FROM "Notification" WHERE "recipientMembershipId"=$1 AND "emailedAt" IS NULL AND "readAt" IS NULL AND "createdAt">NOW()-INTERVAL '14 days' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 50) RETURNING "id","title","body","resourceUrl","createdAt"`, [person.membershipId]);
    const items = claimed.rows.sort((a, b) => a.createdAt - b.createdAt);
    if (!items.length) continue;
    const text = `${items.map(item => `${item.title}\n${item.body ? `${item.body}\n` : ''}${item.resourceUrl ? `${webOrigin}${item.resourceUrl}` : ''}`.trim()).join('\n\n')}\n\nYou can change these emails at ${webOrigin}/settings/notifications`;
    try { await mailer.send({ to: person.email, subject: items.length === 1 ? items[0].title : `${items.length} updates from ${person.organization}`, text }); sent++; }
    catch (error) { await db.query('UPDATE "Notification" SET "emailedAt"=NULL WHERE "id"=ANY($1::uuid[])', [items.map(item => item.id)]); failures.push(error instanceof Error ? error.message : 'Email could not be sent.'); }
  }
  return { sent, failures };
}

/** Tells the owner when work becomes overdue, and again after a week. */
export async function evaluateEscalations(db: Database) {
  return transaction(db, async client => {
    const rows = (await client.query(`WITH late AS (
        SELECT 'TASK' AS type,"id","organizationId","title","dueDate","ownerMembershipId",'/tasks/' AS path FROM "Task" WHERE "dueDate"<CURRENT_DATE AND "status" NOT IN ('COMPLETED','CANCELED')
        UNION ALL SELECT 'FINDING',"id","organizationId","title","dueDate","ownerMembershipId",'/findings/' FROM "Finding" WHERE "dueDate"<CURRENT_DATE AND "status"<>'CLOSED'
        UNION ALL SELECT 'CAPA',"id","organizationId","title","dueDate","ownerMembershipId",'/capas/' FROM "Capa" WHERE "dueDate"<CURRENT_DATE AND "status"<>'CLOSED'
      ), added AS (INSERT INTO "EscalationDelivery"("resourceType","resourceId","stage","recipientMembershipId","createdAt") SELECT type,"id",CASE WHEN CURRENT_DATE-"dueDate">7 THEN 2 ELSE 1 END,"ownerMembershipId",NOW() FROM late WHERE "ownerMembershipId" IS NOT NULL ON CONFLICT DO NOTHING RETURNING "resourceType","resourceId","stage")
      SELECT late.*,added."stage" FROM added JOIN late ON late.type=added."resourceType" AND late."id"=added."resourceId"`)).rows;
    for (const row of rows) await notify(client.query.bind(client) as Database['query'], { organizationId: row.organizationId, to: row.ownerMembershipId, category: 'DUE', title: row.stage === 2 ? 'More than a week overdue' : 'Now overdue', body: `${row.title} was due on ${row.dueDate}.`, resourceType: row.type, resourceId: row.id, url: `${row.path}${row.id}`, key: `overdue:${row.type}:${row.id}:${row.stage}:${row.dueDate}` });
    return rows;
  });
}

export const NOTIFICATION_EVENTS = {
  CONTROL_ASSIGNED: { title: 'Control assigned', path: '/controls/' }, EVIDENCE_REQUESTED: { title: 'Evidence requested', path: '/evidence/' }, EVIDENCE_REJECTED: { title: 'Evidence rejected', path: '/evidence/' }, EVIDENCE_EXPIRING: { title: 'Evidence expiring', path: '/evidence/' },
  TASK_OVERDUE: { title: 'Task overdue', path: '/tasks/' }, ASSESSMENT_DUE: { title: 'Assessment due', path: '/assessments/' }, AUDIT_SCHEDULED: { title: 'Audit scheduled', path: '/audits/' }, FINDING_RAISED: { title: 'Finding raised', path: '/findings/' }, CAPA_OVERDUE: { title: 'CAPA overdue', path: '/capas/' },
  POLICY_APPROVAL_REQUESTED: { title: 'Policy approval requested', path: '/policies/' }, POLICY_ACKNOWLEDGMENT_REQUESTED: { title: 'Policy acknowledgment requested', path: '/policy-versions/' }, RISK_REVIEW_DUE: { title: 'Risk review due', path: '/risks/' }, VENDOR_CERTIFICATE_EXPIRING: { title: 'Vendor certificate expiring', path: '/vendors/' },
} as const;
export async function handleNotificationEvent(db: Database, event: { id: string; eventType: string; payload: Record<string, unknown> }) {
  const spec = NOTIFICATION_EVENTS[event.eventType as keyof typeof NOTIFICATION_EVENTS], { payload } = event;
  if (!spec || typeof payload.organizationId !== 'string' || typeof payload.recipientMembershipId !== 'string' || typeof payload.resourceId !== 'string') return null;
  return notificationSearchStore(db).create({ organizationId: payload.organizationId, recipientMembershipId: payload.recipientMembershipId, eventKey: `${event.eventType}:${event.id}`, category: String(payload.category ?? 'GENERAL'), title: spec.title, body: String(payload.summary ?? spec.title).slice(0, 500), resourceType: String(payload.resourceType ?? event.eventType), resourceId: payload.resourceId, resourceUrl: `${spec.path}${payload.resourceId}` });
}
