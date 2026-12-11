-- T0435-T0450. Finding remediation and task collaboration/dependency/recurrence workflow.
ALTER TABLE "Finding" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'OPEN' CHECK("status" IN ('OPEN','INVESTIGATING','CORRECTIVE_PLAN','REMEDIATION','VERIFICATION','CLOSED')),
 ADD COLUMN "rootCause" TEXT,ADD COLUMN "correctivePlan" TEXT,ADD COLUMN "verificationRequestedAt" TIMESTAMPTZ,
 ADD COLUMN "verifiedByMembershipId" UUID REFERENCES "OrganizationMembership"("id"),ADD COLUMN "verifiedAt" TIMESTAMPTZ;

ALTER TABLE "Task" ADD CONSTRAINT "Task_id_organization_unique" UNIQUE("id","organizationId");
ALTER TABLE "Task" ADD COLUMN "parentTaskId" UUID,ADD COLUMN "approvalRequired" BOOLEAN NOT NULL DEFAULT FALSE,
 ADD COLUMN "approvedAt" TIMESTAMPTZ,ADD CONSTRAINT "Task_parent_fk" FOREIGN KEY("parentTaskId") REFERENCES "Task"("id") ON DELETE SET NULL,
 ADD CONSTRAINT "Task_not_own_parent" CHECK("parentTaskId" IS NULL OR "parentTaskId"<>"id");
CREATE TABLE "FindingRemediationEvidence"("findingId" UUID NOT NULL REFERENCES "Finding"("id") ON DELETE CASCADE,"evidenceId" UUID NOT NULL REFERENCES "Evidence"("id") ON DELETE RESTRICT,"evidenceVersion" INTEGER NOT NULL,PRIMARY KEY("findingId","evidenceId","evidenceVersion"));
CREATE TABLE "TaskResourceLink"("taskId" UUID NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE,"resourceType" TEXT NOT NULL CHECK("resourceType" IN ('FINDING','CONTROL','EVIDENCE','ASSESSMENT','RISK','VENDOR','ASSET')),"resourceId" UUID NOT NULL,PRIMARY KEY("taskId","resourceType","resourceId"));
CREATE TABLE "TaskCollaborator"("taskId" UUID NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE,"membershipId" UUID NOT NULL REFERENCES "OrganizationMembership"("id") ON DELETE CASCADE,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("taskId","membershipId"));
CREATE TABLE "TaskChecklistItem"("id" UUID PRIMARY KEY,"taskId" UUID NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE,"text" TEXT NOT NULL,"completed" BOOLEAN NOT NULL DEFAULT FALSE,"version" INTEGER NOT NULL DEFAULT 1,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE "TaskAttachment"("taskId" UUID NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE,"fileId" UUID NOT NULL REFERENCES "File"("id") ON DELETE RESTRICT,"fileVersion" INTEGER NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("taskId","fileId","fileVersion"));
CREATE TABLE "TaskDependency"("taskId" UUID NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE,"blockedByTaskId" UUID NOT NULL REFERENCES "Task"("id") ON DELETE CASCADE,PRIMARY KEY("taskId","blockedByTaskId"),CHECK("taskId"<>"blockedByTaskId"));
CREATE TABLE "RecurringTaskSchedule"("id" UUID PRIMARY KEY,"organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,"sourceTaskId" UUID NOT NULL,"frequency" TEXT NOT NULL CHECK("frequency" IN ('DAILY','WEEKLY','MONTHLY')),"interval" INTEGER NOT NULL DEFAULT 1 CHECK("interval">0),"timezone" TEXT NOT NULL,"localTime" TIME NOT NULL,"nextOccurrenceAt" TIMESTAMPTZ NOT NULL,"lastOccurrenceAt" TIMESTAMPTZ,"active" BOOLEAN NOT NULL DEFAULT TRUE,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),FOREIGN KEY("sourceTaskId","organizationId") REFERENCES "Task"("id","organizationId"),UNIQUE("sourceTaskId"));
CREATE INDEX "TaskDependency_blocked_idx" ON "TaskDependency"("blockedByTaskId");
CREATE INDEX "RecurringTaskSchedule_due_idx" ON "RecurringTaskSchedule"("active","nextOccurrenceAt");
