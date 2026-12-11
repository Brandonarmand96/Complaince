-- T0410-T0434. Immutable assessment snapshots, assignments, typed responses and review lifecycle.
CREATE TABLE "Assessment" (
 "id" UUID PRIMARY KEY,"organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
 "programId" UUID NOT NULL REFERENCES "ComplianceProgram"("id") ON DELETE RESTRICT,"frameworkVersionId" UUID NOT NULL REFERENCES "FrameworkVersion"("id") ON DELETE RESTRICT,
 "templateId" UUID NOT NULL,"templateVersion" INTEGER NOT NULL,"templateSnapshot" JSONB NOT NULL,
 "name" TEXT NOT NULL,"type" TEXT NOT NULL CHECK("type" IN ('INTERNAL','EXTERNAL','SELF','CERTIFICATION','READINESS')),"scope" JSONB NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'DRAFT' CHECK("status" IN ('DRAFT','IN_PROGRESS','REVIEW','APPROVED')),
 "createdByMembershipId" UUID NOT NULL,"approvedByMembershipId" UUID,"approvedAt" TIMESTAMPTZ,
 "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 FOREIGN KEY("templateId","organizationId") REFERENCES "AssessmentTemplate"("id","organizationId"),
 FOREIGN KEY("createdByMembershipId","organizationId") REFERENCES "OrganizationMembership"("id","organizationId"),
 UNIQUE("id","organizationId")
);
CREATE TABLE "AssessmentQuestionAssignment" (
 "assessmentId" UUID NOT NULL,"questionId" UUID NOT NULL,"assigneeMembershipId" UUID NOT NULL,"dueDate" DATE,
 "assignedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("assessmentId","questionId"),
 FOREIGN KEY("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE,FOREIGN KEY("questionId") REFERENCES "AssessmentQuestion"("id") ON DELETE RESTRICT,
 FOREIGN KEY("assigneeMembershipId") REFERENCES "OrganizationMembership"("id") ON DELETE RESTRICT
);
CREATE TABLE "AssessmentResponse" (
 "id" UUID PRIMARY KEY,"assessmentId" UUID NOT NULL REFERENCES "Assessment"("id") ON DELETE CASCADE,"questionId" UUID NOT NULL REFERENCES "AssessmentQuestion"("id") ON DELETE RESTRICT,
 "questionRevision" INTEGER NOT NULL,"submitterMembershipId" UUID NOT NULL REFERENCES "OrganizationMembership"("id"),"value" JSONB,
 "status" TEXT NOT NULL DEFAULT 'DRAFT' CHECK("status" IN ('DRAFT','SUBMITTED','APPROVED','REJECTED')),
 "reviewerMembershipId" UUID REFERENCES "OrganizationMembership"("id"),"reviewComment" TEXT,"reviewedAt" TIMESTAMPTZ,
 "naStatus" TEXT NOT NULL DEFAULT 'NONE' CHECK("naStatus" IN ('NONE','REQUESTED','APPROVED','REJECTED')),"naJustification" TEXT,
 "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("assessmentId","questionId")
);
CREATE TABLE "AssessmentResponseAttachment"("responseId" UUID NOT NULL REFERENCES "AssessmentResponse"("id") ON DELETE CASCADE,"fileId" UUID NOT NULL REFERENCES "File"("id") ON DELETE RESTRICT,"fileVersion" INTEGER NOT NULL,PRIMARY KEY("responseId","fileId","fileVersion"));
CREATE TABLE "AssessmentResponseFinding"("responseId" UUID NOT NULL REFERENCES "AssessmentResponse"("id") ON DELETE CASCADE,"findingId" UUID NOT NULL REFERENCES "Finding"("id") ON DELETE CASCADE,PRIMARY KEY("responseId","findingId"));
CREATE INDEX "Assessment_org_status_idx" ON "Assessment"("organizationId","status");
CREATE INDEX "AssessmentResponse_assessment_status_idx" ON "AssessmentResponse"("assessmentId","status");
