import { randomUUID } from 'node:crypto';
import type { Database } from './database.js';

export type NotificationCategory = 'ASSIGNED' | 'APPROVAL' | 'DUE' | 'EVIDENCE' | 'MENTION' | 'REPORT';
export interface NotificationInput {
  organizationId: string;
  to: string | null | undefined | Array<string | null | undefined>;
  /** The person who caused this. People are not told about their own actions. */
  actor?: string;
  category: NotificationCategory;
  title: string;
  body: string;
  resourceType: string;
  resourceId: string;
  url: string;
  /** Give a stable key when the same reminder may be raised twice. */
  key?: string;
}
/** Writes the notification next to the change that caused it, so both are saved or neither is. */
export async function notify(query: Database['query'], input: NotificationInput) {
  const recipients = [...new Set([input.to].flat())].filter((id): id is string => Boolean(id) && id !== input.actor);
  const key = input.key ?? randomUUID();
  for (const recipient of recipients) {
    await query(`INSERT INTO "Notification" ("id","organizationId","recipientMembershipId","eventKey","category","title","body","resourceType","resourceId","resourceUrl")
      SELECT $1,$2,m."id",$4,$5,$6,$7,$8,$9,$10 FROM "OrganizationMembership" m WHERE m."id"=$3 AND m."organizationId"=$2 AND m."status"='ACTIVE'
      ON CONFLICT ("organizationId","recipientMembershipId","eventKey") DO NOTHING`,
    [randomUUID(), input.organizationId, recipient, key, input.category, input.title.slice(0, 200), input.body.slice(0, 500), input.resourceType, input.resourceId, input.url]);
  }
  return recipients.length;
}
