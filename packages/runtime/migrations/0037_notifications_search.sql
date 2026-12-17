-- T0595-T0616 notifications, preferences, delivery tracking and authorized search.
CREATE TABLE IF NOT EXISTS "Notification"("id" UUID PRIMARY KEY,"organizationId" UUID NOT NULL,"recipientMembershipId" UUID NOT NULL,"eventKey" TEXT NOT NULL,"category" TEXT NOT NULL,"title" TEXT NOT NULL,"body" TEXT NOT NULL,"resourceType" TEXT,"resourceId" UUID,"resourceUrl" TEXT,"readAt" TIMESTAMPTZ,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("organizationId","recipientMembershipId","eventKey"));
CREATE INDEX IF NOT EXISTS "Notification_recipient_state" ON "Notification"("organizationId","recipientMembershipId","readAt","createdAt" DESC);
CREATE TABLE IF NOT EXISTS "NotificationPreference"("organizationId" UUID NOT NULL,"membershipId" UUID NOT NULL,"channels" JSONB NOT NULL DEFAULT '["IN_APP"]',"frequency" TEXT NOT NULL DEFAULT 'IMMEDIATE',"digestDay" INTEGER,"quietStart" TIME,"quietEnd" TIME,"timezone" TEXT NOT NULL DEFAULT 'UTC',"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("organizationId","membershipId"));
CREATE TABLE IF NOT EXISTS "NotificationDelivery"("id" UUID PRIMARY KEY,"notificationId" UUID NOT NULL,"channel" TEXT NOT NULL,"windowKey" TEXT NOT NULL,"status" TEXT NOT NULL,"attempts" INTEGER NOT NULL DEFAULT 0,"lastError" TEXT,"deliveredAt" TIMESTAMPTZ,UNIQUE("notificationId","channel","windowKey"));
CREATE TABLE IF NOT EXISTS "EscalationDelivery"("resourceType" TEXT NOT NULL,"resourceId" UUID NOT NULL,"stage" INTEGER NOT NULL,"recipientMembershipId" UUID NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("resourceType","resourceId","stage","recipientMembershipId"));
ALTER TABLE "Risk" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'OPEN';
ALTER TABLE "Policy" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'DRAFT',ADD COLUMN IF NOT EXISTS "nextReviewDate" DATE GENERATED ALWAYS AS ("reviewDate") STORED;
ALTER TABLE "Evidence" ADD COLUMN IF NOT EXISTS "expiresAt" DATE GENERATED ALWAYS AS ("validUntil") STORED;
ALTER TABLE "Risk" ADD COLUMN IF NOT EXISTS "searchDocument" TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple',COALESCE("reference",'')||' '||COALESCE("title",'')||' '||COALESCE("threat",''))) STORED;
CREATE INDEX IF NOT EXISTS "Risk_search" ON "Risk" USING GIN("searchDocument");
ALTER TABLE "Asset" ADD COLUMN IF NOT EXISTS "searchDocument" TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple',COALESCE("name",'')||' '||COALESCE("hostname",''))) STORED;
CREATE INDEX IF NOT EXISTS "Asset_search" ON "Asset" USING GIN("searchDocument");
