-- External auditors work from their grants only, never from the whole workspace.
INSERT INTO "Permission" ("id", "key") VALUES (gen_random_uuid(), 'auditor_portal:access') ON CONFLICT ("key") DO NOTHING;
DELETE FROM "RolePermission" rp USING "Role" r, "Permission" p
  WHERE rp."roleId" = r."id" AND rp."permissionId" = p."id" AND r."isSystem" AND r."name" = 'External Auditor' AND p."key" IN ('reports:read', 'workspace:read');
INSERT INTO "RolePermission" ("roleId", "permissionId")
  SELECT r."id", p."id" FROM "Role" r CROSS JOIN "Permission" p
  WHERE r."isSystem" AND r."name" IN ('External Auditor', 'Organization Owner') AND p."key" = 'auditor_portal:access' ON CONFLICT DO NOTHING;

-- Setting up two-step sign-in again must not switch off the working enrollment.
ALTER TABLE "MfaEnrollment" ADD COLUMN "pendingSecret" TEXT;
ALTER TABLE "MfaChallenge" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;

-- The same file may prove more than one thing.
ALTER TABLE "EvidenceVersion" DROP CONSTRAINT "EvidenceVersion_fileId_fileVersion_key";
CREATE INDEX "EvidenceVersion_file_idx" ON "EvidenceVersion" ("fileId", "fileVersion");

-- Scores are recorded by the application with formula version 2. The trigger wrote one row per control.
DROP TRIGGER "ProgramScoreSnapshot_event" ON "ProgramControlApplicability";
DROP FUNCTION "captureProgramScoreSnapshot"();

-- An integration is connected only after a successful test.
ALTER TABLE "Integration" DROP CONSTRAINT "Integration_status_check";
ALTER TABLE "Integration" ADD CONSTRAINT "Integration_status_check" CHECK ("status" IN ('UNTESTED', 'CONNECTED', 'DEGRADED', 'DISCONNECTED'));
ALTER TABLE "Integration" ALTER COLUMN "status" SET DEFAULT 'UNTESTED';
ALTER TABLE "Integration" ADD COLUMN "lastTestedAt" TIMESTAMPTZ, ADD COLUMN "lastSyncedAt" TIMESTAMPTZ, ADD COLUMN "lastError" TEXT;
UPDATE "Integration" SET "status" = 'UNTESTED' WHERE "status" = 'CONNECTED';

-- Who decided a review matters: one person may only review their own work when nobody else can, and that is recorded.
ALTER TABLE "ControlImplementation" ADD COLUMN "submittedByMembershipId" UUID REFERENCES "OrganizationMembership"("id");
ALTER TABLE "ControlRequirementMapping" ADD COLUMN "createdByMembershipId" UUID REFERENCES "OrganizationMembership"("id");
ALTER TABLE "Evidence" ADD COLUMN "submittedByMembershipId" UUID REFERENCES "OrganizationMembership"("id");
ALTER TABLE "Capa" ADD COLUMN "submittedByMembershipId" UUID REFERENCES "OrganizationMembership"("id");
ALTER TABLE "ControlReviewRequest" ADD COLUMN "completedAt" TIMESTAMPTZ, ADD COLUMN "completedByMembershipId" UUID REFERENCES "OrganizationMembership"("id");

ALTER TABLE "Notification" ADD COLUMN "emailedAt" TIMESTAMPTZ;
ALTER TABLE "VendorAssessment" ADD COLUMN "submittedAt" TIMESTAMPTZ;
ALTER TABLE "AssessmentTemplate" ADD COLUMN "publishedAt" TIMESTAMPTZ;
CREATE INDEX "Notification_unread_idx" ON "Notification" ("recipientMembershipId", "createdAt" DESC) WHERE "readAt" IS NULL;

-- Two people may upload the same document, for example a vendor and the control owner.
ALTER TABLE "File" DROP CONSTRAINT "File_organizationId_sha256_key";
CREATE INDEX "File_organization_sha256_idx" ON "File" ("organizationId", "sha256");
