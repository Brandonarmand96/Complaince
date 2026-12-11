-- T0405-T0406. Ordered assessment templates, sections and typed questions.
CREATE TABLE "AssessmentTemplate" (
 "id" UUID PRIMARY KEY,
 "organizationId" UUID NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
 "name" TEXT NOT NULL,
 "description" TEXT,
 "status" TEXT NOT NULL DEFAULT 'DRAFT' CHECK ("status" IN ('DRAFT','PUBLISHED','ARCHIVED')),
 "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
 "createdByMembershipId" UUID NOT NULL,
 "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 FOREIGN KEY ("createdByMembershipId","organizationId") REFERENCES "OrganizationMembership"("id","organizationId"),
 UNIQUE ("id","organizationId"),
 UNIQUE ("organizationId","name","version")
);

CREATE TABLE "AssessmentTemplateSection" (
 "id" UUID PRIMARY KEY,
 "organizationId" UUID NOT NULL,
 "templateId" UUID NOT NULL,
 "title" TEXT NOT NULL,
 "description" TEXT,
 "position" INTEGER NOT NULL CHECK ("position" >= 0),
 "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 FOREIGN KEY ("templateId","organizationId") REFERENCES "AssessmentTemplate"("id","organizationId") ON DELETE CASCADE,
 UNIQUE ("id","organizationId"),
 UNIQUE ("templateId","position")
);

CREATE TABLE "AssessmentQuestion" (
 "id" UUID PRIMARY KEY,
 "organizationId" UUID NOT NULL,
 "templateId" UUID NOT NULL,
 "sectionId" UUID NOT NULL,
 "text" TEXT NOT NULL,
 "description" TEXT,
 "required" BOOLEAN NOT NULL DEFAULT FALSE,
 "evidenceExpected" BOOLEAN NOT NULL DEFAULT FALSE,
 "responseType" TEXT NOT NULL CHECK ("responseType" IN (
   'YES_NO','MULTIPLE_CHOICE','FREE_TEXT','NUMERIC','DATE','FILE_UPLOAD',
   'RISK_RATING','MATURITY','COMPLIANCE_STATUS'
 )),
 "constraints" JSONB NOT NULL DEFAULT '{}',
 "position" INTEGER NOT NULL CHECK ("position" >= 0),
 "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
 "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 FOREIGN KEY ("templateId","organizationId") REFERENCES "AssessmentTemplate"("id","organizationId") ON DELETE CASCADE,
 FOREIGN KEY ("sectionId","organizationId") REFERENCES "AssessmentTemplateSection"("id","organizationId") ON DELETE CASCADE,
 UNIQUE ("id","organizationId"),
 UNIQUE ("sectionId","position")
);

CREATE INDEX "AssessmentTemplate_org_status_idx" ON "AssessmentTemplate"("organizationId","status");
CREATE INDEX "AssessmentTemplateSection_template_position_idx" ON "AssessmentTemplateSection"("templateId","position");
CREATE INDEX "AssessmentQuestion_template_section_position_idx" ON "AssessmentQuestion"("templateId","sectionId","position");
