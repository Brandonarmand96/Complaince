import 'reflect-metadata';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import type { HealthResponse, JobSummary, PageResult } from '@complyos/contracts';
import { createLogger } from '@complyos/runtime/logger';
import { IdempotencyConflict, type HealthInput, type JobPage } from '@complyos/runtime/jobs';
import { AccountUnavailable, EmailAlreadyRegistered, InvalidCredentials, InvalidInvitationToken, InvalidPasswordResetToken, InvalidRefreshToken, InvalidVerificationToken, InvitationForbidden, type AuthConfig, type AuthResult, type MfaRequiredResult } from '@complyos/runtime/auth';
import { SecurityPolicyError } from '@complyos/runtime/security';
import { TenantAccessDenied } from '@complyos/runtime/authorization';
import type { governanceApi } from '@complyos/runtime/governance-api';
import { ConcurrencyConflict } from '@complyos/runtime/governance';
import type { organizationStore } from '@complyos/runtime/organizations';
import type { businessUnitStore } from '@complyos/runtime/business-units';
import type { departmentStore } from '@complyos/runtime/departments';
import type { locationStore } from '@complyos/runtime/locations';
import type { frameworkStore } from '@complyos/runtime/frameworks';
import type { controlStore } from '@complyos/runtime/controls';
import { ProgramDomainConflict, type programStore } from '@complyos/runtime/programs';
import type { riskStore } from '@complyos/runtime/risks';
import type { assetStore } from '@complyos/runtime/assets';
import { VendorDomainConflict, type vendorStore } from '@complyos/runtime/vendors';
import type { findingStore } from '@complyos/runtime/findings';
import { TaskConflict, type taskStore } from '@complyos/runtime/tasks';
import { CapaConflict, type capaStore } from '@complyos/runtime/capa';
import { RiskWorkflowConflict, type riskWorkflowStore } from '@complyos/runtime/risk-workflows';
import { PolicyContentConflict, type policyContentStore } from '@complyos/runtime/policy-content';
import type { policyPublishingStore } from '@complyos/runtime/policy-publishing';
import { AssetWorkflowConflict, type assetWorkflowStore } from '@complyos/runtime/asset-workflows';
import { VendorWorkflowConflict, type vendorWorkflowStore } from '@complyos/runtime/vendor-workflows';
import type { workforceStore } from '@complyos/runtime/workforce';
import { AuditWorkspaceConflict, type auditWorkspaceStore } from '@complyos/runtime/audit-workspace';
import type { scoringDashboardStore } from '@complyos/runtime/scoring-dashboard';
import type { notificationSearchStore } from '@complyos/runtime/notifications-search';
import { ImportParseError, type reportImportStore } from '@complyos/runtime/reports-imports';
import type { exportImportHandlers } from '@complyos/runtime/exports-import-handlers';
import { PolicyDomainConflict, type policyStore } from '@complyos/runtime/policies';
import { AuditDomainConflict, type auditStore } from '@complyos/runtime/audits';
import { AdministrationConflict, type administrationStore } from '@complyos/runtime/administration';
import { FileSecurityError, type fileStore } from '@complyos/runtime/files';
import { EvidenceConflict, type evidenceStore } from '@complyos/runtime/evidence';
import { AssessmentConflict, type assessmentStore } from '@complyos/runtime/assessments';
import { DomainConflict, type controlWorkflowStore } from '@complyos/runtime/control-workflows';
import { RequirementPackError, type requirementPackStore } from '@complyos/runtime/requirement-packs';
import { ProviderError, type integrationStore } from '@complyos/runtime/integrations-identity';
import { IngestError, type IngestSourceType, type securityIngestStore } from '@complyos/runtime/security-ingest';
import type { automatedCheckStore } from '@complyos/runtime/automated-checks';
import { FoundationConflict, type VersionedEntity, type platformFoundationStore } from '@complyos/runtime/platform-foundation';
import { authenticateAccessToken, createRateLimiter, HttpError, errorHandler, parseJobQuery, requestLogging, validateBody } from './http.js';
import { BusinessUnitCreateDto, BusinessUnitPatchDto, DepartmentCreateDto, DepartmentPatchDto, LocationCreateDto, LocationPatchDto, FrameworkCreateDto, FrameworkPatchDto, CommentCreateDto, CommentEditDto, DisableOrganizationDto, EmailVerificationConsumeDto, EmailVerificationRequestDto, HealthJobDto, InvitationAcceptDto, InvitationAcceptNewDto, InvitationCreateDto, LoginDto, MfaChallengeDto, MfaCodeDto, MfaResetRequestDto, OrganizationCreateDto, OrganizationPatchDto, PasswordResetCompleteDto, PasswordResetRequestDto, ReactionDto, RefreshDto, RegisterDto, SubscriptionDto, SwitchOrganizationDto, UserStatusDto, WorkflowDefinitionDto, WorkflowTransitionDto } from './dto.js';
import { openapi } from './openapi.js';
import { UnifiedControlCreateDto, UnifiedControlPatchDto } from './dto.js';
import { PolicyPublishDto,PolicyTrackedChangeDto,PolicyChangeDecisionDto,PolicyCommentDto,PolicyAcknowledgeDto,AssetLifecycleDto,AssetRelationshipDto,VendorClassificationDto,VendorQuestionnaireTemplateDto,VendorAssessmentCreateDto,VendorResponseDto,VendorDocumentRequestDto,VendorDocumentDto,VendorReviewDto,VendorRemediationDto,TrainingAssignmentDto,TrainingCompletionDto,EmployeeReportDto } from './dto.js';
import { AuditAssignmentDto,AuditRequestDto,AuditInterviewDto,AuditTestCreateDto,AuditTestResultDto,AuditFindingDto,AuditResponseDto,AuditorGrantDto } from './dto.js';
import { NotificationPreferenceDto,ReportCreateDto,ImportPreviewDto } from './dto.js';
import { FrameworkVersionCreateDto, FrameworkRequirementDto, FrameworkPublishDto, MigrationPreviewDto, ControlOwnerDto, ImplementationNotesDto, ReviewDecisionDto, MappingSaveDto, MappingDecisionDto, RequirementPackImportDto, MigrationApplyDto, OperationalStateDto, ComplianceProgramCreateDto, ComplianceProgramPatchDto, RiskCreateDto, RiskPatchDto, AssetCreateDto, AssetPatchDto, VendorCreateDto, VendorPatchDto, FindingCreateDto, FindingPatchDto, TaskCreateDto, TaskPatchDto, PolicyCreateDto, PolicyPatchDto, AuditCreateDto, AuditPatchDto, RoleCreateDto, RolePermissionsDto, MembershipRoleDto, OrganizationSettingsDto, OrganizationLogoDto, SupportRequestDto, SupportDecisionDto, ProgramStageDto, FileUploadDto, FileGrantDto, EvidenceCreateDto, EvidencePatchDto, EvidenceLinkDto, EvidenceRefreshDto, EvidenceReviewDto, EvidenceRequestDto, EvidenceFulfillDto, AssessmentTemplateCreateDto, AssessmentSectionCreateDto, AssessmentQuestionCreateDto, AssessmentCreateDto, AssessmentAssignmentDto, AssessmentResponseSaveDto, AssessmentDecisionDto, AssessmentNaRequestDto, AssessmentFindingLinkDto, FindingAssignDto, FindingPlanDto, ResourceIdDto, TaskResourceDto, TaskCollaboratorsDto, TaskChecklistCreateDto, TaskChecklistToggleDto, TaskParentDto, TaskStatusDto, TaskScheduleDto, CapaCreateDto, CapaContainmentDto, CapaRootCauseDto, CapaActionDto, CapaEffectivenessDto, RiskScaleDto, RiskScoreDto, RiskLinkDto, RiskTreatmentDto, RiskTreatmentPatchDto, RiskTreatmentLinkDto, RiskAcceptanceDto, PolicyContentDto, PolicyTemplateDto, PolicyFromTemplateDto, PolicyContentLinkDto, RevisionRequestDto } from './dto.js';
export interface AppDependencies {
  checkDatabase: () => Promise<unknown>;
  checkRedis: () => Promise<unknown>;
  submitJob: (input: HealthInput, key: string) => Promise<JobSummary>;
  listJobs: (input: JobPage) => Promise<PageResult<JobSummary>>;
  webOrigin: string;
  nodeEnv: string;
  authConfig: AuthConfig;
  auth: {
    register: (input: RegisterDto, context?: { ipAddress?: string; userAgent?: string }) => Promise<AuthResult>;
    login: (input: LoginDto, context?: { ipAddress?: string; userAgent?: string }) => Promise<AuthResult | MfaRequiredResult>;
    refresh: (token: string) => Promise<AuthResult>;
    logout: (token: string) => Promise<void>;
    me: (userId: string, sessionId: string) => Promise<unknown>;
    sessions: (userId: string) => Promise<unknown[]>;
    revokeSession: (userId: string, sessionId: string) => Promise<boolean>;
    validateAccess: (userId: string, sessionId: string) => Promise<void>;
    requestEmailVerification: (email: string) => Promise<void>;
    consumeEmailVerification: (token: string) => Promise<{ verified: true }>;
    requestPasswordReset: (email: string) => Promise<void>;
    completePasswordReset: (token: string, password: string) => Promise<{ reset: true }>;
    assignableRoles: (userId: string, organizationId: string) => Promise<unknown[]>;
    createInvitation: (userId: string, input: InvitationCreateDto) => Promise<unknown>;
    resendInvitation: (userId: string, invitationId: string) => Promise<{ resent: true }>;
    acceptInvitation: (userId: string, token: string) => Promise<unknown>;
    invitationDetails: (token: string) => Promise<unknown>;
    acceptNewInvitation: (token: string, input: { displayName: string; password: string }, context?: { ipAddress?: string; userAgent?: string }) => Promise<AuthResult>;
    completeMfaChallenge: (challengeToken: string, code: string, context?: { ipAddress?: string; userAgent?: string }) => Promise<AuthResult>;
    switchOrganization: (userId: string, sessionId: string, organizationId: string) => Promise<{ accessToken: string; expiresIn: number; activeOrganizationId: string }>;
    updateProfile: (userId: string, input: { displayName: string }) => Promise<unknown>;
  };
  security: {
    transitionUserStatus: (actorUserId: string, organizationId: string, targetUserId: string, status: string) => Promise<unknown>;
    beginMfaEnrollment: (userId: string, email: string) => Promise<unknown>;
    confirmMfaEnrollment: (userId: string, code: string) => Promise<unknown>;
    requestMfaReset: (userId: string, organizationId: string) => Promise<unknown>;
    approveMfaReset: (userId: string, requestId: string) => Promise<unknown>;
  };
  governance?: ReturnType<typeof governanceApi>;
  organizations?: ReturnType<typeof organizationStore>;
  businessUnits?: ReturnType<typeof businessUnitStore>;
  departments?: ReturnType<typeof departmentStore>;
  locations?: ReturnType<typeof locationStore>;
  frameworks?: ReturnType<typeof frameworkStore>;
  controls?: ReturnType<typeof controlStore>;
  programs?: ReturnType<typeof programStore>;
  risks?: ReturnType<typeof riskStore>;
  assets?: ReturnType<typeof assetStore>;
  vendors?: ReturnType<typeof vendorStore>;
  findings?: ReturnType<typeof findingStore>;
  tasks?: ReturnType<typeof taskStore>;
  capas?: ReturnType<typeof capaStore>;
  riskWorkflows?: ReturnType<typeof riskWorkflowStore>;
  policies?: ReturnType<typeof policyStore>;
  policyContent?: ReturnType<typeof policyContentStore>;
  policyPublishing?: ReturnType<typeof policyPublishingStore>;
  assetWorkflows?: ReturnType<typeof assetWorkflowStore>;
  vendorWorkflows?: ReturnType<typeof vendorWorkflowStore>;
  workforce?: ReturnType<typeof workforceStore>;
  audits?: ReturnType<typeof auditStore>;
  auditWorkspace?: ReturnType<typeof auditWorkspaceStore>;
  scoringDashboard?: ReturnType<typeof scoringDashboardStore>;
  notificationSearch?: ReturnType<typeof notificationSearchStore>;
  reportsImports?: ReturnType<typeof reportImportStore>;
  exportImports?: ReturnType<typeof exportImportHandlers>;
  administration?: ReturnType<typeof administrationStore>;
  files?: ReturnType<typeof fileStore>;
  evidence?: ReturnType<typeof evidenceStore>;
  assessments?: ReturnType<typeof assessmentStore>;
  controlWorkflows?: ReturnType<typeof controlWorkflowStore>;
  requirementPacks?: ReturnType<typeof requirementPackStore>;
  integrations?: ReturnType<typeof integrationStore>;
  securityIngest?: ReturnType<typeof securityIngestStore>;
  automatedChecks?: ReturnType<typeof automatedCheckStore>;
  foundation?: ReturnType<typeof platformFoundationStore>;
  logger?: ReturnType<typeof createLogger>;
}
export function createApp(deps: AppDependencies) {
  const app = express();
  const logger = deps.logger ?? createLogger();
  app.disable('x-powered-by');
  app.use(requestLogging(logger));
  // Bind loopback at startup, reject DNS rebinding and foreign browser origins.
  app.use((request, response, next) => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(request.hostname)) return next(new HttpError(403, 'HOST_REJECTED', 'Use the local API address.'));
    const origin = request.get('Origin');
    if (origin && origin !== deps.webOrigin) return next(new HttpError(403, 'ORIGIN_REJECTED', 'Origin is not allowed.'));
    response.setHeader('Vary', 'Origin');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options','DENY');response.setHeader('Referrer-Policy','same-origin');response.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    response.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    response.setHeader('Cache-Control', 'no-store');
    if (origin) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Credentials', 'true');
      response.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, X-Trace-Id');
      response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Idempotency-Key, Authorization, X-CSRF-Token, X-Trace-Id');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (request.method === 'OPTIONS') { response.sendStatus(204); return; }
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.use((request,_response,next)=>{if(!['GET','HEAD','OPTIONS'].includes(request.method)&&request.headers.cookie&&request.path.startsWith('/api/')){const cookie=request.headers.cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith('complyos_csrf='))?.slice(15),header=request.get('X-CSRF-Token');if(!cookie||!header||cookie!==header)return next(new HttpError(403,'CSRF_REJECTED','Refresh the page and retry this action.'));}next()});
  app.get('/health/live', (_request, response) => {
    response.json({ status: 'ok', service: 'complyos-api' } satisfies HealthResponse);
  });
  app.get('/health/ready', async (_request, response) => {
    const results = await Promise.allSettled([deps.checkDatabase(), deps.checkRedis()]);
    const checks = { database: results[0].status === 'fulfilled' ? 'ok' : 'unavailable', redis: results[1].status === 'fulfilled' ? 'ok' : 'unavailable' } as const;
    const ready = checks.database === 'ok' && checks.redis === 'ok';
    response.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable', service: 'complyos-api', checks } satisfies HealthResponse);
  });
  app.get('/api/openapi.json', (_request, response) => response.json(openapi));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi, { swaggerOptions: { validatorUrl: null } }));
  const cookieName = 'complyos_refresh';
  const cookieOptions = { httpOnly: true, secure: deps.nodeEnv === 'production', sameSite: 'lax' as const, path: '/auth', maxAge: deps.authConfig.refreshTtlSeconds * 1000 };
  const refreshCookie = (request: express.Request) => request.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const sendAuth = (response: express.Response, result: AuthResult, status = 200) => {
    response.cookie(cookieName, result.refreshToken, cookieOptions);
    const { refreshToken: _secret, ...body } = result;
    response.status(status).json(body);
  };
  const requestContext = (request: express.Request) => ({ ipAddress: request.ip, userAgent: request.get('User-Agent') });
  const authLimit = createRateLimiter(10, 60_000);
  const strictAuthLimit = createRateLimiter(5, 60_000);
  const requireAuth = authenticateAccessToken(deps.authConfig, identity => deps.auth.validateAccess(identity.userId, identity.sessionId));
  const versionRoute=/^\/api\/v1\/(policies|controls|risks|assessments|frameworks|evidence|findings|vendor-assessments|reports)\/([0-9a-f-]{36})(?:\/|$)/i,versionTypes:Record<string,VersionedEntity>={policies:'Policy',controls:'Control',risks:'Risk',assessments:'Assessment',frameworks:'Framework',evidence:'Evidence',findings:'Finding','vendor-assessments':'VendorAssessment',reports:'Report'};
  app.use((request,response,next)=>{const match=request.path.match(versionRoute);if(!match||['GET','HEAD','OPTIONS'].includes(request.method)){next();return}response.on('finish',()=>{const a=response.locals.auth as {userId?:string;sessionId?:string}|undefined;if(response.statusCode<400&&a?.userId&&a.sessionId&&deps.foundation)void deps.foundation.capture(a.userId,a.sessionId,versionTypes[match[1].toLowerCase()],match[2],`${request.method} ${request.path}`).catch(()=>undefined)});next()});
  app.post('/auth/register', strictAuthLimit, validateBody(RegisterDto), async (request, response) => {
    try { sendAuth(response, await deps.auth.register(response.locals.body as RegisterDto, requestContext(request)), 201); }
    catch (error) {
      if (error instanceof EmailAlreadyRegistered) throw new HttpError(409, 'EMAIL_UNAVAILABLE', 'An account cannot be created with those details.');
      throw error;
    }
  });
  app.post('/auth/login', authLimit, validateBody(LoginDto), async (request, response) => {
    try { const result = await deps.auth.login(response.locals.body as LoginDto, requestContext(request)); if ('mfaRequired' in result) response.json(result); else sendAuth(response, result); }
    catch (error) {
      if (error instanceof InvalidCredentials || error instanceof AccountUnavailable) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      throw error;
    }
  });
  app.post('/auth/mfa/challenge', strictAuthLimit, validateBody(MfaChallengeDto), async (request, response) => { const body = response.locals.body as MfaChallengeDto; try { sendAuth(response, await deps.auth.completeMfaChallenge(body.challengeToken, body.code, requestContext(request))); } catch (error) { if (error instanceof InvalidCredentials) throw new HttpError(401, 'INVALID_MFA_CODE', 'The authentication code is invalid or expired.'); throw error; } });
  app.post('/auth/mfa/enroll', requireAuth, async (_request, response) => { const identity = response.locals.auth as { userId: string; sessionId: string }; const profile = await deps.auth.me(identity.userId, identity.sessionId); response.json(await deps.security.beginMfaEnrollment(identity.userId, (profile as { email: string }).email)); });
  app.post('/auth/mfa/confirm', requireAuth, validateBody(MfaCodeDto), async (_request, response) => { try { response.json(await deps.security.confirmMfaEnrollment((response.locals.auth as { userId: string }).userId, (response.locals.body as MfaCodeDto).code)); } catch (error) { if (error instanceof SecurityPolicyError) throw new HttpError(400, 'INVALID_MFA_CODE', error.message); throw error; } });
  app.post('/auth/mfa/reset-requests', requireAuth, validateBody(MfaResetRequestDto), async (_request, response) => { response.status(201).json(await deps.security.requestMfaReset((response.locals.auth as { userId: string }).userId, (response.locals.body as MfaResetRequestDto).organizationId)); });
  app.post('/auth/mfa/reset-requests/:id/approve', requireAuth, async (request, response) => { try { response.json(await deps.security.approveMfaReset((response.locals.auth as { userId: string }).userId, String(request.params.id))); } catch (error) { if (error instanceof TenantAccessDenied) throw new HttpError(403, 'FORBIDDEN', 'Only the designated approver can approve this request.'); throw error; } });
  app.post('/auth/switch-organization', requireAuth, validateBody(SwitchOrganizationDto), async (_request, response) => { const identity = response.locals.auth as { userId: string; sessionId: string }; try { response.json(await deps.auth.switchOrganization(identity.userId, identity.sessionId, (response.locals.body as SwitchOrganizationDto).organizationId)); } catch (error) { if (error instanceof InvitationForbidden) throw new HttpError(403, 'FORBIDDEN', 'An active membership is required.'); throw error; } });
  app.post('/auth/refresh', async (request, response) => {
    const token = refreshCookie(request) ?? (request.body as Partial<RefreshDto> | undefined)?.refreshToken;
    if (!token || typeof token !== 'string') throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'The refresh session is invalid or expired.');
    try { sendAuth(response, await deps.auth.refresh(token)); }
    catch (error) {
      if (error instanceof InvalidRefreshToken) throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'The refresh session is invalid or expired.');
      throw error;
    }
  });
  app.get('/auth/verify', requireAuth, (_request, response) => response.json({ authenticated: true, userId: (response.locals.auth as { userId: string }).userId }));
  app.post('/auth/logout', async (request, response) => {
    const token = refreshCookie(request);
    if (token) await deps.auth.logout(token);
    response.clearCookie(cookieName, { ...cookieOptions, maxAge: undefined });
    response.sendStatus(204);
  });
  app.get('/auth/me', requireAuth, async (_request, response) => {
    const identity = response.locals.auth as { userId: string; sessionId: string };
    response.json(await deps.auth.me(identity.userId, identity.sessionId));
  });
  app.patch('/auth/profile',requireAuth,async(request,response)=>{const a=identity(response),displayName=(request.body as{displayName?:unknown}).displayName;if(typeof displayName!=='string')throw new HttpError(400,'VALIDATION_ERROR','Display name is required.');response.json(await deps.auth.updateProfile(a.userId,{displayName}))});
  app.get('/auth/sessions', requireAuth, async (_request, response) => {
    const identity = response.locals.auth as { userId: string };
    response.json(await deps.auth.sessions(identity.userId));
  });
  app.delete('/auth/sessions/:id', requireAuth, async (request, response) => {
    const identity = response.locals.auth as { userId: string };
    const sessionId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) throw new HttpError(400, 'VALIDATION_ERROR', 'Session ID is invalid.');
    if (!(await deps.auth.revokeSession(identity.userId, sessionId))) throw new HttpError(404, 'SESSION_NOT_FOUND', 'Session not found.');
    response.sendStatus(204);
  });
  app.post('/auth/email-verification/request', strictAuthLimit, validateBody(EmailVerificationRequestDto), async (_request, response) => {
    await deps.auth.requestEmailVerification((response.locals.body as EmailVerificationRequestDto).email);
    response.status(202).json({ accepted: true });
  });
  app.post('/auth/email-verification/consume', strictAuthLimit, validateBody(EmailVerificationConsumeDto), async (_request, response) => {
    try { response.json(await deps.auth.consumeEmailVerification((response.locals.body as EmailVerificationConsumeDto).token)); }
    catch (error) { if (error instanceof InvalidVerificationToken) throw new HttpError(400, 'INVALID_VERIFICATION_TOKEN', 'This verification link is invalid or expired.'); throw error; }
  });
  app.post('/auth/password-reset/request', strictAuthLimit, validateBody(PasswordResetRequestDto), async (_request, response) => {
    await deps.auth.requestPasswordReset((response.locals.body as PasswordResetRequestDto).email);
    response.status(202).json({ accepted: true });
  });
  app.post('/auth/password-reset/complete', strictAuthLimit, validateBody(PasswordResetCompleteDto), async (_request, response) => {
    const body = response.locals.body as PasswordResetCompleteDto;
    try { response.json(await deps.auth.completePasswordReset(body.token, body.password)); }
    catch (error) { if (error instanceof InvalidPasswordResetToken) throw new HttpError(400, 'INVALID_PASSWORD_RESET_TOKEN', 'This reset link is invalid or expired.'); throw error; }
  });
  app.get('/invitations/roles', requireAuth, async (request, response) => {
    const organizationId = typeof request.query.organizationId === 'string' ? request.query.organizationId : '';
    if (!/^[0-9a-f-]{36}$/i.test(organizationId)) throw new HttpError(400, 'VALIDATION_ERROR', 'Organization ID is invalid.');
    try { response.json(await deps.auth.assignableRoles((response.locals.auth as { userId: string }).userId, organizationId)); }
    catch (error) { if (error instanceof InvitationForbidden) throw new HttpError(403, 'INVITATION_FORBIDDEN', 'You cannot invite users to this organization.'); throw error; }
  });
  app.post('/invitations', requireAuth, validateBody(InvitationCreateDto), async (_request, response) => {
    try { response.status(201).json(await deps.auth.createInvitation((response.locals.auth as { userId: string }).userId, response.locals.body as InvitationCreateDto)); }
    catch (error) { if (error instanceof InvitationForbidden) throw new HttpError(403, 'INVITATION_FORBIDDEN', 'One or more selected roles cannot be assigned.'); throw error; }
  });
  app.post('/invitations/:id/resend', requireAuth, async (request, response) => {
    const id = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'VALIDATION_ERROR', 'Invitation ID is invalid.');
    try { response.json(await deps.auth.resendInvitation((response.locals.auth as { userId: string }).userId, id)); }
    catch (error) { if (error instanceof InvitationForbidden) throw new HttpError(403, 'INVITATION_FORBIDDEN', 'You cannot resend this invitation.'); if (error instanceof InvalidInvitationToken) throw new HttpError(404, 'INVITATION_NOT_FOUND', 'Invitation not found.'); throw error; }
  });
  app.post('/invitations/accept', requireAuth, validateBody(InvitationAcceptDto), async (_request, response) => {
    try { response.json(await deps.auth.acceptInvitation((response.locals.auth as { userId: string }).userId, (response.locals.body as InvitationAcceptDto).token)); }
    catch (error) { if (error instanceof InvalidInvitationToken) throw new HttpError(400, 'INVALID_INVITATION_TOKEN', 'This invitation is invalid, expired, or intended for another account.'); throw error; }
  });
  app.post('/invitations/preview', strictAuthLimit, validateBody(InvitationAcceptDto), async (_request, response) => { try { response.json(await deps.auth.invitationDetails((response.locals.body as InvitationAcceptDto).token)); } catch (error) { if (error instanceof InvalidInvitationToken) throw new HttpError(400, 'INVALID_INVITATION_TOKEN', 'This invitation is invalid or expired.'); throw error; } });
  app.post('/invitations/accept-new', strictAuthLimit, validateBody(InvitationAcceptNewDto), async (request, response) => { const body = response.locals.body as InvitationAcceptNewDto; try { sendAuth(response, await deps.auth.acceptNewInvitation(body.token, body, requestContext(request)), 201); } catch (error) { if (error instanceof InvalidInvitationToken) throw new HttpError(400, 'INVALID_INVITATION_TOKEN', 'This invitation is invalid or expired.'); if (error instanceof EmailAlreadyRegistered) throw new HttpError(409, 'ACCOUNT_EXISTS', 'Sign in to accept this invitation.'); if (error instanceof SecurityPolicyError) throw new HttpError(400, 'PASSWORD_POLICY', error.message); throw error; } });
  app.post('/users/:id/status', requireAuth, validateBody(UserStatusDto), async (request, response) => { const body = response.locals.body as UserStatusDto; try { response.json(await deps.security.transitionUserStatus((response.locals.auth as { userId: string }).userId, body.organizationId, String(request.params.id), body.status)); } catch (error) { if (error instanceof TenantAccessDenied) throw new HttpError(403, 'FORBIDDEN', 'Permission is required.'); if (error instanceof SecurityPolicyError) throw new HttpError(409, 'INVALID_STATUS_TRANSITION', error.message); throw error; } });
  const governance = () => { if (!deps.governance) throw new HttpError(503, 'GOVERNANCE_UNAVAILABLE', 'Governance services are unavailable.'); return deps.governance; };
  const identity = (response: express.Response) => response.locals.auth as { userId: string; sessionId: string };
  app.post('/api/v1/platform/organizations/:id/disable', requireAuth, validateBody(DisableOrganizationDto), async (request, response) => { try { const auth = identity(response); response.json(await governance().disableOrganization(auth.userId, String(request.params.id), (response.locals.body as DisableOrganizationDto).reason)); } catch (error) { if (error instanceof TenantAccessDenied) throw new HttpError(403,'FORBIDDEN','Platform administrator authority is required.'); throw error; } });
  app.put('/api/v1/platform/organizations/:id/subscription', requireAuth, validateBody(SubscriptionDto), async (request, response) => { try { const auth = identity(response); response.json(await governance().updateSubscription(auth.userId, String(request.params.id), response.locals.body as SubscriptionDto)); } catch (error) { if (error instanceof TenantAccessDenied) throw new HttpError(403,'FORBIDDEN','Platform administrator authority is required.'); throw error; } });
  app.get('/api/v1/audit-logs', requireAuth, async (request, response) => { const auth = identity(response); try { response.json(await governance().listAudit(auth.userId, auth.sessionId, { action: typeof request.query.action==='string'?request.query.action:undefined, resourceType: typeof request.query.resourceType==='string'?request.query.resourceType:undefined, actorUserId: typeof request.query.actorUserId==='string'?request.query.actorUserId:undefined, limit: typeof request.query.limit==='string'?Number(request.query.limit):undefined, before: typeof request.query.before==='string'?new Date(request.query.before):undefined })); } catch (error) { if (error instanceof TenantAccessDenied) throw new HttpError(403,'FORBIDDEN','Audit permission is required.'); throw error; } });
  app.get('/api/v1/workflows', requireAuth, async (_request,response)=>{ const auth=identity(response); response.json(await governance().listWorkflows(auth.userId,auth.sessionId)); });
  app.post('/api/v1/workflows', requireAuth, validateBody(WorkflowDefinitionDto), async (_request,response)=>{ const auth=identity(response); try { response.status(201).json(await governance().saveWorkflow(auth.userId,auth.sessionId,response.locals.body as WorkflowDefinitionDto)); } catch(error) { if(error instanceof TenantAccessDenied) throw new HttpError(403,'FORBIDDEN','Organization management permission is required.'); throw error; } });
  app.get('/api/v1/approvals', requireAuth, async (_request,response)=>{ const auth=identity(response); response.json(await governance().approvals(auth.userId,auth.sessionId)); });
  app.post('/api/v1/approvals/:id/transition', requireAuth, validateBody(WorkflowTransitionDto), async (request,response)=>{ const auth=identity(response); try { response.json(await governance().transition(auth.userId,auth.sessionId,String(request.params.id),response.locals.body as WorkflowTransitionDto)); } catch(error) { if(error instanceof ConcurrencyConflict) throw new HttpError(409,'CONCURRENCY_CONFLICT',error.message); throw error; } });
  app.get('/api/v1/comments', requireAuth, async (request,response)=>{ const auth=identity(response); const resourceType=String(request.query.resourceType??''); const resourceId=String(request.query.resourceId??''); if(!resourceType || !/^[0-9a-f-]{36}$/i.test(resourceId)) throw new HttpError(400,'VALIDATION_ERROR','A valid resource type and ID are required.'); response.json(await governance().listComments(auth.userId,auth.sessionId,{resourceType,resourceId,external:request.query.external==='true'})); });
  app.post('/api/v1/comments', requireAuth, validateBody(CommentCreateDto), async (_request,response)=>{ const auth=identity(response); response.status(201).json(await governance().createComment(auth.userId,auth.sessionId,response.locals.body as CommentCreateDto)); });
  app.patch('/api/v1/comments/:id', requireAuth, validateBody(CommentEditDto), async (request,response)=>{ const auth=identity(response); await governance().editComment(auth.userId,auth.sessionId,String(request.params.id),(response.locals.body as CommentEditDto).body); response.sendStatus(204); });
  app.post('/api/v1/comments/:id/files',requireAuth,async(request,response)=>{const a=identity(response),fileId=(request.body as{fileId?:unknown}).fileId;if(typeof fileId!=='string'||!/^[0-9a-f-]{36}$/i.test(fileId))throw new HttpError(400,'VALIDATION_ERROR','A valid file ID is required.');response.status(201).json(await governance().attachCommentFile(a.userId,a.sessionId,String(request.params.id),fileId))});
  app.post('/api/v1/comments/:id/reactions', requireAuth, validateBody(ReactionDto), async (request,response)=>{ const auth=identity(response); response.json(await governance().toggleReaction(auth.userId,auth.sessionId,String(request.params.id),(response.locals.body as ReactionDto).emoji)); });
  const organizations=()=>{if(!deps.organizations)throw new HttpError(503,'ORGANIZATIONS_UNAVAILABLE','Organization services are unavailable.');return deps.organizations;};
  app.get('/api/v1/organizations',requireAuth,async(request,response)=>{const auth=identity(response);const page=Number(request.query.page??1);const limit=Number(request.query.limit??20);if(!Number.isInteger(page)||page<1||page>10000||!Number.isInteger(limit)||limit<1||limit>100)throw new HttpError(400,'VALIDATION_ERROR','Page or limit is outside the allowed range.');try{response.json(await organizations().list(auth.userId,auth.sessionId,{page,limit}));}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw error;}});
  app.post('/api/v1/organizations',requireAuth,validateBody(OrganizationCreateDto),async(_request,response)=>{const auth=identity(response);try{response.status(201).json(await organizations().create(auth.userId,auth.sessionId,response.locals.body as OrganizationCreateDto,response.locals.requestId));}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission is required.');throw error;}});
  app.get('/api/v1/organizations/:id',requireAuth,async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Organization ID is invalid.');const auth=identity(response);try{const record=await organizations().detail(auth.userId,auth.sessionId,id);if(!record)throw new HttpError(404,'ORGANIZATION_NOT_FOUND','Organization not found.');response.json(record);}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw error;}});
  app.patch('/api/v1/organizations/:id',requireAuth,validateBody(OrganizationPatchDto),async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Organization ID is invalid.');const auth=identity(response);try{response.json(await organizations().update(auth.userId,auth.sessionId,id,response.locals.body as OrganizationPatchDto,response.locals.requestId));}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission is required.');if(error instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',error.message);throw error;}});
  const businessUnits=()=>{if(!deps.businessUnits)throw new HttpError(503,'BUSINESS_UNITS_UNAVAILABLE','Business unit services are unavailable.');return deps.businessUnits;};
  app.get('/api/v1/business-units',requireAuth,async(request,response)=>{const auth=identity(response);const page=Number(request.query.page??1);const limit=Number(request.query.limit??20);if(!Number.isInteger(page)||page<1||page>10000||!Number.isInteger(limit)||limit<1||limit>100)throw new HttpError(400,'VALIDATION_ERROR','Page or limit is outside the allowed range.');try{response.json(await businessUnits().list(auth.userId,auth.sessionId,{page,limit}));}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw error;}});
  app.post('/api/v1/business-units',requireAuth,validateBody(BusinessUnitCreateDto),async(_request,response)=>{const auth=identity(response);try{response.status(201).json(await businessUnits().create(auth.userId,auth.sessionId,response.locals.body as BusinessUnitCreateDto,response.locals.requestId));}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission and valid tenant links are required.');throw error;}});
  app.get('/api/v1/business-units/:id',requireAuth,async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Business unit ID is invalid.');const auth=identity(response);try{const record=await businessUnits().detail(auth.userId,auth.sessionId,id);if(!record)throw new HttpError(404,'BUSINESS_UNIT_NOT_FOUND','Business unit not found.');response.json(record);}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw error;}});
  app.patch('/api/v1/business-units/:id',requireAuth,validateBody(BusinessUnitPatchDto),async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Business unit ID is invalid.');const auth=identity(response);try{response.json(await businessUnits().update(auth.userId,auth.sessionId,id,response.locals.body as BusinessUnitPatchDto,response.locals.requestId));}catch(error){if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission and valid tenant links are required.');if(error instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',error.message);throw error;}});
  const departments=()=>{if(!deps.departments)throw new HttpError(503,'DEPARTMENTS_UNAVAILABLE','Department services are unavailable.');return deps.departments;};
  const locations=()=>{if(!deps.locations)throw new HttpError(503,'LOCATIONS_UNAVAILABLE','Location services are unavailable.');return deps.locations;};
  const pageInput=(request:express.Request)=>{const page=Number(request.query.page??1),limit=Number(request.query.limit??20);if(!Number.isInteger(page)||page<1||page>10000||!Number.isInteger(limit)||limit<1||limit>100)throw new HttpError(400,'VALIDATION_ERROR','Page or limit is outside the allowed range.');return{page,limit};};
  app.get('/api/v1/departments',requireAuth,async(request,response)=>{const auth=identity(response);try{response.json(await departments().list(auth.userId,auth.sessionId,pageInput(request)));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw e;}});
  app.post('/api/v1/departments',requireAuth,validateBody(DepartmentCreateDto),async(_request,response)=>{const auth=identity(response);try{response.status(201).json(await departments().create(auth.userId,auth.sessionId,response.locals.body as DepartmentCreateDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission and valid tenant links are required.');throw e;}});
  app.get('/api/v1/departments/options',requireAuth,async(_request,response)=>{const auth=identity(response);try{response.json(await departments().options(auth.userId,auth.sessionId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw e;}});
  app.get('/api/v1/departments/:id',requireAuth,async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Department ID is invalid.');const auth=identity(response);const record=await departments().detail(auth.userId,auth.sessionId,id);if(!record)throw new HttpError(404,'DEPARTMENT_NOT_FOUND','Department not found.');response.json(record);});
  app.patch('/api/v1/departments/:id',requireAuth,validateBody(DepartmentPatchDto),async(request,response)=>{const id=String(request.params.id),auth=identity(response);try{response.json(await departments().update(auth.userId,auth.sessionId,id,response.locals.body as DepartmentPatchDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission and valid tenant links are required.');if(e instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',e.message);throw e;}});
  app.get('/api/v1/locations',requireAuth,async(request,response)=>{const auth=identity(response);try{response.json(await locations().list(auth.userId,auth.sessionId,pageInput(request)));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw e;}});
  app.post('/api/v1/locations',requireAuth,validateBody(LocationCreateDto),async(_request,response)=>{const auth=identity(response);try{response.status(201).json(await locations().create(auth.userId,auth.sessionId,response.locals.body as LocationCreateDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission is required.');throw e;}});
  app.get('/api/v1/locations/:id',requireAuth,async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Location ID is invalid.');const auth=identity(response);const record=await locations().detail(auth.userId,auth.sessionId,id);if(!record)throw new HttpError(404,'LOCATION_NOT_FOUND','Location not found.');response.json(record);});
  app.patch('/api/v1/locations/:id',requireAuth,validateBody(LocationPatchDto),async(request,response)=>{const id=String(request.params.id),auth=identity(response);try{response.json(await locations().update(auth.userId,auth.sessionId,id,response.locals.body as LocationPatchDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission is required.');if(e instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',e.message);throw e;}});
  const frameworks=()=>{if(!deps.frameworks)throw new HttpError(503,'FRAMEWORKS_UNAVAILABLE','Framework services are unavailable.');return deps.frameworks;};
  app.get('/api/v1/frameworks',requireAuth,async(request,response)=>{const auth=identity(response);try{response.json(await frameworks().list(auth.userId,auth.sessionId,pageInput(request)));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An active organization membership is required.');throw e;}});
  app.post('/api/v1/frameworks',requireAuth,validateBody(FrameworkCreateDto),async(_request,response)=>{const auth=identity(response);try{response.status(201).json(await frameworks().create(auth.userId,auth.sessionId,response.locals.body as FrameworkCreateDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Only custom frameworks can be created for the active organization.');throw e;}});
  app.get('/api/v1/frameworks/:id',requireAuth,async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Framework ID is invalid.');const auth=identity(response);const record=await frameworks().detail(auth.userId,auth.sessionId,id);if(!record)throw new HttpError(404,'FRAMEWORK_NOT_FOUND','Framework not found.');response.json(record);});
  app.patch('/api/v1/frameworks/:id',requireAuth,validateBody(FrameworkPatchDto),async(request,response)=>{const id=String(request.params.id),auth=identity(response);try{response.json(await frameworks().update(auth.userId,auth.sessionId,id,response.locals.body as FrameworkPatchDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Only custom frameworks in the active organization can be edited.');if(e instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',e.message);throw e;}});
  const controls=()=>{if(!deps.controls)throw new HttpError(503,'CONTROLS_UNAVAILABLE','Control services are unavailable.');return deps.controls;};
  app.get('/api/v1/controls',requireAuth,async(request,response)=>{const a=identity(response);response.json(await controls().list(a.userId,a.sessionId,pageInput(request)));});
  app.post('/api/v1/controls',requireAuth,validateBody(UnifiedControlCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await controls().create(a.userId,a.sessionId,response.locals.body as UnifiedControlCreateDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission is required.');throw e;}});
  app.get('/api/v1/controls/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await controls().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'CONTROL_NOT_FOUND','Control not found.');response.json(record);});
  app.patch('/api/v1/controls/:id',requireAuth,validateBody(UnifiedControlPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await controls().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as UnifiedControlPatchDto,response.locals.requestId));}catch(e){if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','Organization management permission is required.');if(e instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',e.message);throw e;}});
  const programs=()=>{if(!deps.programs)throw new HttpError(503,'PROGRAMS_UNAVAILABLE','Compliance program services are unavailable.');return deps.programs;};
  const programError=(e:unknown):never=>{if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','The active organization or linked record does not permit this action.');if(e instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',e.message);if(e instanceof ProgramDomainConflict)throw new HttpError(400,'VALIDATION_ERROR',e.message);throw e;};
  app.get('/api/v1/programs',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await programs().list(a.userId,a.sessionId,pageInput(request)))}catch(e){programError(e)}});
  app.post('/api/v1/programs',requireAuth,validateBody(ComplianceProgramCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await programs().create(a.userId,a.sessionId,response.locals.body as ComplianceProgramCreateDto,response.locals.requestId))}catch(e){programError(e)}});
  app.get('/api/v1/programs/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await programs().options(a.userId,a.sessionId))}catch(e){programError(e)}});
  app.get('/api/v1/programs/:id',requireAuth,async(request,response)=>{const id=String(request.params.id);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'VALIDATION_ERROR','Program ID is invalid.');const a=identity(response),record=await programs().detail(a.userId,a.sessionId,id);if(!record)throw new HttpError(404,'PROGRAM_NOT_FOUND','Compliance program not found.');response.json(record)});
  app.patch('/api/v1/programs/:id',requireAuth,validateBody(ComplianceProgramPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await programs().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as ComplianceProgramPatchDto,response.locals.requestId))}catch(e){programError(e)}});
  app.post('/api/v1/programs/activate',requireAuth,validateBody(ComplianceProgramCreateDto),async(request,response)=>{const a=identity(response),key=String(request.header('idempotency-key')??'');if(key.length<8||key.length>200)throw new HttpError(400,'VALIDATION_ERROR','A valid Idempotency-Key header is required.');try{response.status(201).json(await programs().activate(a.userId,a.sessionId,response.locals.body as ComplianceProgramCreateDto,key,response.locals.requestId))}catch(e){programError(e)}});
  app.post('/api/v1/programs/:id/stage',requireAuth,validateBody(ProgramStageDto),async(request,response)=>{const a=identity(response),body=response.locals.body as ProgramStageDto;try{response.json(await programs().transitionStage(a.userId,a.sessionId,String(request.params.id),body.stage,body.version,response.locals.requestId))}catch(e){programError(e)}});
  const risks=()=>{if(!deps.risks)throw new HttpError(503,'RISKS_UNAVAILABLE','Risk register services are unavailable.');return deps.risks;};
  const recordError=(e:unknown):never=>{if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','The active organization or linked record does not permit this action.');if(e instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',e.message);throw e;};
  app.get('/api/v1/risks',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await risks().list(a.userId,a.sessionId,pageInput(request)))}catch(e){recordError(e)}});
  app.post('/api/v1/risks',requireAuth,validateBody(RiskCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await risks().create(a.userId,a.sessionId,response.locals.body as RiskCreateDto,response.locals.requestId))}catch(e){recordError(e)}});
  app.get('/api/v1/risks/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await risks().options(a.userId,a.sessionId))}catch(e){recordError(e)}});
  app.get('/api/v1/risks/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await risks().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'RISK_NOT_FOUND','Risk not found.');response.json(record)});
  app.patch('/api/v1/risks/:id',requireAuth,validateBody(RiskPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await risks().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as RiskPatchDto,response.locals.requestId))}catch(e){recordError(e)}});
  const riskFlows=()=>{if(!deps.riskWorkflows)throw new HttpError(503,'RISK_WORKFLOWS_UNAVAILABLE','Risk workflow services are unavailable.');return deps.riskWorkflows;},riskFlowError=(e:unknown):never=>{if(e instanceof RiskWorkflowConflict)throw new HttpError(409,'RISK_WORKFLOW_CONFLICT',e.message);return recordError(e)};
  app.get('/api/v1/risk-scale',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await riskFlows().getScale(a.userId,a.sessionId))}catch(e){riskFlowError(e)}});
  app.put('/api/v1/risk-scale',requireAuth,validateBody(RiskScaleDto),async(_q,r)=>{const a=identity(r);try{r.json(await riskFlows().saveScale(a.userId,a.sessionId,r.locals.body as RiskScaleDto))}catch(e){riskFlowError(e)}});
  app.post('/api/v1/risks/:id/assessments',requireAuth,validateBody(RiskScoreDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await riskFlows().assess(a.userId,a.sessionId,String(q.params.id),r.locals.body as RiskScoreDto))}catch(e){riskFlowError(e)}});
  app.post('/api/v1/risks/:id/links',requireAuth,validateBody(RiskLinkDto),async(q,r)=>{const a=identity(r),b=r.locals.body as RiskLinkDto;try{r.status(201).json(await riskFlows().link(a.userId,a.sessionId,String(q.params.id),b.type,b.resourceId))}catch(e){riskFlowError(e)}});
  app.post('/api/v1/risks/:id/treatments',requireAuth,validateBody(RiskTreatmentDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await riskFlows().createTreatment(a.userId,a.sessionId,String(q.params.id),r.locals.body as RiskTreatmentDto))}catch(e){riskFlowError(e)}});
  app.patch('/api/v1/risk-treatments/:id',requireAuth,validateBody(RiskTreatmentPatchDto),async(q,r)=>{const a=identity(r);try{r.json(await riskFlows().updateTreatment(a.userId,a.sessionId,String(q.params.id),r.locals.body as never))}catch(e){riskFlowError(e)}});
  app.post('/api/v1/risk-treatments/:id/links',requireAuth,validateBody(RiskTreatmentLinkDto),async(q,r)=>{const a=identity(r),b=r.locals.body as RiskTreatmentLinkDto;try{r.status(201).json(await riskFlows().linkTreatment(a.userId,a.sessionId,String(q.params.id),b.type,b.resourceId))}catch(e){riskFlowError(e)}});
  app.post('/api/v1/risks/:id/acceptances',requireAuth,validateBody(RiskAcceptanceDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await riskFlows().requestAcceptance(a.userId,a.sessionId,String(q.params.id),r.locals.body as RiskAcceptanceDto))}catch(e){riskFlowError(e)}});
  app.get('/api/v1/risk-acceptances/:id',requireAuth,async(q,r)=>{const a=identity(r),x=await riskFlows().acceptance(a.userId,a.sessionId,String(q.params.id));if(!x)throw new HttpError(404,'ACCEPTANCE_NOT_FOUND','Risk acceptance not found.');r.json(x)});
  app.post('/api/v1/risk-acceptances/:id/decision',requireAuth,validateBody(AssessmentDecisionDto),async(q,r)=>{const a=identity(r);try{r.json(await riskFlows().decideAcceptance(a.userId,a.sessionId,String(q.params.id),r.locals.body as AssessmentDecisionDto))}catch(e){riskFlowError(e)}});
  const assets=()=>{if(!deps.assets)throw new HttpError(503,'ASSETS_UNAVAILABLE','Asset inventory services are unavailable.');return deps.assets;};
  app.get('/api/v1/assets',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await assets().list(a.userId,a.sessionId,pageInput(request)))}catch(e){recordError(e)}});
  app.post('/api/v1/assets',requireAuth,validateBody(AssetCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await assets().create(a.userId,a.sessionId,response.locals.body as AssetCreateDto,response.locals.requestId))}catch(e){recordError(e)}});
  app.get('/api/v1/assets/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await assets().options(a.userId,a.sessionId))}catch(e){recordError(e)}});
  app.get('/api/v1/assets/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await assets().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'ASSET_NOT_FOUND','Asset not found.');response.json(record)});
  app.patch('/api/v1/assets/:id',requireAuth,validateBody(AssetPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await assets().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as AssetPatchDto,response.locals.requestId))}catch(e){recordError(e)}});
  const assetFlows=()=>{if(!deps.assetWorkflows)throw new HttpError(503,'ASSET_WORKFLOWS_UNAVAILABLE','Asset workflow services are unavailable.');return deps.assetWorkflows;},assetFlowError=(e:unknown):never=>{if(e instanceof AssetWorkflowConflict)throw new HttpError(409,'ASSET_WORKFLOW_CONFLICT',e.message);return recordError(e)};
  app.post('/api/v1/assets/:id/lifecycle',requireAuth,validateBody(AssetLifecycleDto),async(q,r)=>{const a=identity(r);try{r.json(await assetFlows().transition(a.userId,a.sessionId,String(q.params.id),(r.locals.body as AssetLifecycleDto).status))}catch(e){assetFlowError(e)}});
  app.get('/api/v1/assets/:id/relationships',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await assetFlows().relations(a.userId,a.sessionId,String(q.params.id)))}catch(e){assetFlowError(e)}});
  app.post('/api/v1/assets/:id/relationships',requireAuth,validateBody(AssetRelationshipDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await assetFlows().relate(a.userId,a.sessionId,String(q.params.id),r.locals.body as AssetRelationshipDto))}catch(e){assetFlowError(e)}});
  const vendors=()=>{if(!deps.vendors)throw new HttpError(503,'VENDORS_UNAVAILABLE','Vendor register services are unavailable.');return deps.vendors;};
  const vendorError=(e:unknown):never=>{if(e instanceof VendorDomainConflict)throw new HttpError(400,'VALIDATION_ERROR',e.message);return recordError(e)};
  app.get('/api/v1/vendors',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await vendors().list(a.userId,a.sessionId,pageInput(request)))}catch(e){vendorError(e)}});
  app.post('/api/v1/vendors',requireAuth,validateBody(VendorCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await vendors().create(a.userId,a.sessionId,response.locals.body as VendorCreateDto,response.locals.requestId))}catch(e){vendorError(e)}});
  app.get('/api/v1/vendors/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await vendors().options(a.userId,a.sessionId))}catch(e){vendorError(e)}});
  app.get('/api/v1/vendors/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await vendors().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'VENDOR_NOT_FOUND','Vendor not found.');response.json(record)});
  app.patch('/api/v1/vendors/:id',requireAuth,validateBody(VendorPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await vendors().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as VendorPatchDto,response.locals.requestId))}catch(e){vendorError(e)}});
  const vendorFlows=()=>{if(!deps.vendorWorkflows)throw new HttpError(503,'VENDOR_WORKFLOWS_UNAVAILABLE','Vendor workflow services are unavailable.');return deps.vendorWorkflows;},vendorFlowError=(e:unknown):never=>{if(e instanceof VendorWorkflowConflict)throw new HttpError(409,'VENDOR_WORKFLOW_CONFLICT',e.message);return recordError(e)};
  app.put('/api/v1/vendors/:id/classification',requireAuth,validateBody(VendorClassificationDto),async(q,r)=>{const a=identity(r);try{r.json(await vendorFlows().classify(a.userId,a.sessionId,String(q.params.id),r.locals.body as VendorClassificationDto))}catch(e){vendorFlowError(e)}});
  app.put('/api/v1/vendor-questionnaire-templates',requireAuth,validateBody(VendorQuestionnaireTemplateDto),async(_q,r)=>{const a=identity(r);try{r.json(await vendorFlows().saveTemplate(a.userId,a.sessionId,r.locals.body as VendorQuestionnaireTemplateDto))}catch(e){vendorFlowError(e)}});
  app.get('/api/v1/vendor-questionnaire-templates/:id',requireAuth,async(q,r)=>{const a=identity(r),x=await vendorFlows().template(a.userId,a.sessionId,String(q.params.id));if(!x)throw new HttpError(404,'VENDOR_TEMPLATE_NOT_FOUND','Vendor template not found.');r.json(x)});
  app.post('/api/v1/vendor-assessments',requireAuth,validateBody(VendorAssessmentCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await vendorFlows().createAssessment(a.userId,a.sessionId,r.locals.body as VendorAssessmentCreateDto))}catch(e){vendorFlowError(e)}});
  app.get('/api/v1/vendor-portal/assessments',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await vendorFlows().portal(a.userId,a.sessionId))}catch(e){vendorFlowError(e)}});
  app.get('/api/v1/vendor-assessments/:id',requireAuth,async(q,r)=>{const a=identity(r),x=await vendorFlows().assessment(a.userId,a.sessionId,String(q.params.id));if(!x)throw new HttpError(404,'VENDOR_ASSESSMENT_NOT_FOUND','Vendor assessment not found.');r.json(x)});
  app.put('/api/v1/vendor-assessments/:id/responses',requireAuth,validateBody(VendorResponseDto),async(q,r)=>{const a=identity(r);try{r.json(await vendorFlows().saveResponse(a.userId,a.sessionId,String(q.params.id),r.locals.body as VendorResponseDto))}catch(e){vendorFlowError(e)}});
  app.post('/api/v1/vendor-document-requests',requireAuth,validateBody(VendorDocumentRequestDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await vendorFlows().requestDocument(a.userId,a.sessionId,r.locals.body as VendorDocumentRequestDto))}catch(e){vendorFlowError(e)}});
  app.post('/api/v1/vendor-documents',requireAuth,validateBody(VendorDocumentDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await vendorFlows().linkDocument(a.userId,a.sessionId,r.locals.body as VendorDocumentDto))}catch(e){vendorFlowError(e)}});
  app.get('/api/v1/vendors/:id/documents',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await vendorFlows().documents(a.userId,a.sessionId,String(q.params.id)))}catch(e){vendorFlowError(e)}});
  app.post('/api/v1/vendor-assessments/:id/review',requireAuth,validateBody(VendorReviewDto),async(q,r)=>{const a=identity(r);try{r.json(await vendorFlows().review(a.userId,a.sessionId,String(q.params.id),r.locals.body as VendorReviewDto))}catch(e){vendorFlowError(e)}});
  app.post('/api/v1/vendor-assessments/:id/remediation',requireAuth,validateBody(VendorRemediationDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await vendorFlows().remediate(a.userId,a.sessionId,String(q.params.id),r.locals.body as VendorRemediationDto))}catch(e){vendorFlowError(e)}});
  const workforce=()=>{if(!deps.workforce)throw new HttpError(503,'WORKFORCE_UNAVAILABLE','Employee compliance services are unavailable.');return deps.workforce;};
  app.post('/api/v1/training-assignments',requireAuth,validateBody(TrainingAssignmentDto),async(_q,r)=>{const a=identity(r);r.status(201).json(await workforce().assignTraining(a.userId,a.sessionId,r.locals.body as TrainingAssignmentDto))});
  app.get('/api/v1/my/training',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await workforce().training(a.userId,a.sessionId))});
  app.post('/api/v1/training-assignments/:id/complete',requireAuth,validateBody(TrainingCompletionDto),async(q,r)=>{const a=identity(r);r.json(await workforce().completeTraining(a.userId,a.sessionId,String(q.params.id),(r.locals.body as TrainingCompletionDto).evidenceId))});
  app.get('/api/v1/my/questionnaires',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await workforce().questionnaires(a.userId,a.sessionId))});
  app.post('/api/v1/employee-reports',requireAuth,validateBody(EmployeeReportDto),async(_q,r)=>{const a=identity(r);r.status(201).json(await workforce().report(a.userId,a.sessionId,r.locals.body as EmployeeReportDto))});
  const findings=()=>{if(!deps.findings)throw new HttpError(503,'FINDINGS_UNAVAILABLE','Finding services are unavailable.');return deps.findings;};
  app.get('/api/v1/findings',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await findings().list(a.userId,a.sessionId,pageInput(request)))}catch(e){recordError(e)}});
  app.post('/api/v1/findings',requireAuth,validateBody(FindingCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await findings().create(a.userId,a.sessionId,response.locals.body as FindingCreateDto,response.locals.requestId))}catch(e){recordError(e)}});
  app.get('/api/v1/findings/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await findings().options(a.userId,a.sessionId))}catch(e){recordError(e)}});
  app.get('/api/v1/findings/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await findings().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'FINDING_NOT_FOUND','Finding not found.');response.json(record)});
  app.patch('/api/v1/findings/:id',requireAuth,validateBody(FindingPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await findings().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as FindingPatchDto,response.locals.requestId))}catch(e){recordError(e)}});
  app.put('/api/v1/findings/:id/assignee',requireAuth,validateBody(FindingAssignDto),async(q,r)=>{const a=identity(r);try{r.json(await findings().assign(a.userId,a.sessionId,String(q.params.id),(r.locals.body as FindingAssignDto).membershipId,r.locals.requestId))}catch(e){recordError(e)}});
  app.post('/api/v1/findings/:id/investigate',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await findings().investigate(a.userId,a.sessionId,String(q.params.id)))}catch(e){recordError(e)}});
  app.post('/api/v1/findings/:id/corrective-plan',requireAuth,validateBody(FindingPlanDto),async(q,r)=>{const a=identity(r);try{r.json(await findings().submitPlan(a.userId,a.sessionId,String(q.params.id),r.locals.body as FindingPlanDto))}catch(e){recordError(e)}});
  app.post('/api/v1/findings/:id/verification-request',requireAuth,validateBody(ResourceIdDto),async(q,r)=>{const a=identity(r);try{r.json(await findings().requestVerification(a.userId,a.sessionId,String(q.params.id),(r.locals.body as ResourceIdDto).resourceId))}catch(e){recordError(e)}});
  app.post('/api/v1/findings/:id/verify-close',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await findings().verifyClose(a.userId,a.sessionId,String(q.params.id)))}catch(e){recordError(e)}});
  const tasks=()=>{if(!deps.tasks)throw new HttpError(503,'TASKS_UNAVAILABLE','Task services are unavailable.');return deps.tasks;},taskError=(e:unknown):never=>{if(e instanceof TaskConflict)throw new HttpError(409,'TASK_CONFLICT',e.message);return recordError(e)};
  app.get('/api/v1/tasks',requireAuth,async(request,response)=>{const a=identity(response),scope=['MY','DEPARTMENT','OVERDUE'].includes(String(request.query.scope))?String(request.query.scope) as 'MY'|'DEPARTMENT'|'OVERDUE':undefined;try{response.json(await tasks().list(a.userId,a.sessionId,{...pageInput(request),scope}))}catch(e){recordError(e)}});
  app.post('/api/v1/tasks',requireAuth,validateBody(TaskCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await tasks().create(a.userId,a.sessionId,response.locals.body as TaskCreateDto,response.locals.requestId))}catch(e){recordError(e)}});
  app.get('/api/v1/tasks/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await tasks().options(a.userId,a.sessionId))}catch(e){recordError(e)}});
  app.get('/api/v1/tasks/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await tasks().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'TASK_NOT_FOUND','Task not found.');response.json(record)});
  app.patch('/api/v1/tasks/:id',requireAuth,validateBody(TaskPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await tasks().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as TaskPatchDto,response.locals.requestId))}catch(e){recordError(e)}});
  app.post('/api/v1/tasks/:id/resources',requireAuth,validateBody(TaskResourceDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await tasks().linkResource(a.userId,a.sessionId,String(q.params.id),r.locals.body as TaskResourceDto))}catch(e){taskError(e)}});
  app.put('/api/v1/tasks/:id/collaborators',requireAuth,validateBody(TaskCollaboratorsDto),async(q,r)=>{const a=identity(r);try{r.json(await tasks().collaborators(a.userId,a.sessionId,String(q.params.id),(r.locals.body as TaskCollaboratorsDto).membershipIds))}catch(e){taskError(e)}});
  app.post('/api/v1/tasks/:id/checklist',requireAuth,validateBody(TaskChecklistCreateDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await tasks().addChecklist(a.userId,a.sessionId,String(q.params.id),(r.locals.body as TaskChecklistCreateDto).text))}catch(e){taskError(e)}});
  app.put('/api/v1/tasks/:id/checklist/:itemId',requireAuth,validateBody(TaskChecklistToggleDto),async(q,r)=>{const a=identity(r),b=r.locals.body as TaskChecklistToggleDto;try{r.json(await tasks().toggleChecklist(a.userId,a.sessionId,String(q.params.id),String(q.params.itemId),b.completed,b.version))}catch(e){taskError(e)}});
  app.post('/api/v1/tasks/:id/attachments',requireAuth,validateBody(ResourceIdDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await tasks().attach(a.userId,a.sessionId,String(q.params.id),(r.locals.body as ResourceIdDto).resourceId))}catch(e){taskError(e)}});
  app.put('/api/v1/tasks/:id/parent',requireAuth,validateBody(TaskParentDto),async(q,r)=>{const a=identity(r);try{r.json(await tasks().setParent(a.userId,a.sessionId,String(q.params.id),(r.locals.body as TaskParentDto).parentTaskId??null))}catch(e){taskError(e)}});
  app.post('/api/v1/tasks/:id/dependencies',requireAuth,validateBody(ResourceIdDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await tasks().blockBy(a.userId,a.sessionId,String(q.params.id),(r.locals.body as ResourceIdDto).resourceId))}catch(e){taskError(e)}});
  app.post('/api/v1/tasks/:id/transition',requireAuth,validateBody(TaskStatusDto),async(q,r)=>{const a=identity(r);try{r.json(await tasks().transition(a.userId,a.sessionId,String(q.params.id),(r.locals.body as TaskStatusDto).status))}catch(e){taskError(e)}});
  app.put('/api/v1/tasks/:id/schedule',requireAuth,validateBody(TaskScheduleDto),async(q,r)=>{const a=identity(r);try{r.json(await tasks().schedule(a.userId,a.sessionId,String(q.params.id),r.locals.body as TaskScheduleDto))}catch(e){taskError(e)}});
  const capas=()=>{if(!deps.capas)throw new HttpError(503,'CAPA_UNAVAILABLE','CAPA services are unavailable.');return deps.capas;},capaError=(e:unknown):never=>{if(e instanceof CapaConflict)throw new HttpError(409,'CAPA_CONFLICT',e.message);return recordError(e)};
  app.get('/api/v1/capas',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await capas().list(a.userId,a.sessionId,{...pageInput(q),owner:q.query.owner?String(q.query.owner):undefined,status:q.query.status?String(q.query.status):undefined,due:q.query.due?String(q.query.due):undefined}))}catch(e){capaError(e)}});
  app.post('/api/v1/capas',requireAuth,validateBody(CapaCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await capas().create(a.userId,a.sessionId,r.locals.body as CapaCreateDto))}catch(e){capaError(e)}});
  app.get('/api/v1/capas/:id',requireAuth,async(q,r)=>{const a=identity(r),x=await capas().detail(a.userId,a.sessionId,String(q.params.id));if(!x)throw new HttpError(404,'CAPA_NOT_FOUND','CAPA not found.');r.json(x)});
  app.put('/api/v1/capas/:id/containment',requireAuth,validateBody(CapaContainmentDto),async(q,r)=>{const a=identity(r),b=r.locals.body as CapaContainmentDto;try{r.json(await capas().containment(a.userId,a.sessionId,String(q.params.id),b.containment,b.version))}catch(e){capaError(e)}});
  app.put('/api/v1/capas/:id/root-cause',requireAuth,validateBody(CapaRootCauseDto),async(q,r)=>{const a=identity(r),b=r.locals.body as CapaRootCauseDto;try{r.json(await capas().rootCause(a.userId,a.sessionId,String(q.params.id),b.method,b.data))}catch(e){capaError(e)}});
  app.post('/api/v1/capas/:id/actions',requireAuth,validateBody(CapaActionDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await capas().addAction(a.userId,a.sessionId,String(q.params.id),r.locals.body as CapaActionDto))}catch(e){capaError(e)}});
  app.post('/api/v1/capas/:id/approve',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await capas().approve(a.userId,a.sessionId,String(q.params.id)))}catch(e){capaError(e)}});
  app.post('/api/v1/capa-actions/:id/complete',requireAuth,validateBody(ResourceIdDto),async(q,r)=>{const a=identity(r);try{r.json(await capas().completeAction(a.userId,a.sessionId,String(q.params.id),(r.locals.body as ResourceIdDto).resourceId))}catch(e){capaError(e)}});
  app.post('/api/v1/capas/:id/effectiveness',requireAuth,validateBody(CapaEffectivenessDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await capas().effectiveness(a.userId,a.sessionId,String(q.params.id),r.locals.body as CapaEffectivenessDto))}catch(e){capaError(e)}});
  app.post('/api/v1/capas/:id/close',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await capas().close(a.userId,a.sessionId,String(q.params.id)))}catch(e){capaError(e)}});
  const policies=()=>{if(!deps.policies)throw new HttpError(503,'POLICIES_UNAVAILABLE','Policy services are unavailable.');return deps.policies;},policyError=(e:unknown):never=>{if(e instanceof PolicyDomainConflict)throw new HttpError(400,'VALIDATION_ERROR',e.message);return recordError(e)};
  app.get('/api/v1/policies',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await policies().list(a.userId,a.sessionId,pageInput(request)))}catch(e){policyError(e)}});
  app.post('/api/v1/policies',requireAuth,validateBody(PolicyCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await policies().create(a.userId,a.sessionId,response.locals.body as PolicyCreateDto,response.locals.requestId))}catch(e){policyError(e)}});
  app.get('/api/v1/policies/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await policies().options(a.userId,a.sessionId))}catch(e){policyError(e)}});
  app.get('/api/v1/policies/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await policies().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'POLICY_NOT_FOUND','Policy not found.');response.json(record)});
  app.patch('/api/v1/policies/:id',requireAuth,validateBody(PolicyPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await policies().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as PolicyPatchDto,response.locals.requestId))}catch(e){policyError(e)}});
  const policyContents=()=>{if(!deps.policyContent)throw new HttpError(503,'POLICY_CONTENT_UNAVAILABLE','Policy content services are unavailable.');return deps.policyContent;},policyContentError=(e:unknown):never=>{if(e instanceof PolicyContentConflict)throw new HttpError(409,'POLICY_CONTENT_CONFLICT',e.message);return recordError(e)};
  app.get('/api/v1/policies/:id/content',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await policyContents().current(a.userId,a.sessionId,String(q.params.id)))}catch(e){policyContentError(e)}});
  app.put('/api/v1/policies/:id/content',requireAuth,validateBody(PolicyContentDto),async(q,r)=>{const a=identity(r);try{r.json(await policyContents().save(a.userId,a.sessionId,String(q.params.id),r.locals.body as PolicyContentDto))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-templates',requireAuth,validateBody(PolicyTemplateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await policyContents().createTemplate(a.userId,a.sessionId,r.locals.body as PolicyTemplateDto))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-templates/:id/create-policy',requireAuth,validateBody(PolicyFromTemplateDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await policyContents().fromTemplate(a.userId,a.sessionId,String(q.params.id),r.locals.body as PolicyFromTemplateDto))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policies/:id/content-links',requireAuth,validateBody(PolicyContentLinkDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await policyContents().link(a.userId,a.sessionId,String(q.params.id),r.locals.body as PolicyContentLinkDto))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policies/:id/submit-review',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await policyContents().submit(a.userId,a.sessionId,String(q.params.id)))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-versions/:id/request-revision',requireAuth,validateBody(RevisionRequestDto),async(q,r)=>{const a=identity(r);try{r.json(await policyContents().requestRevision(a.userId,a.sessionId,String(q.params.id),(r.locals.body as RevisionRequestDto).comment))}catch(e){policyContentError(e)}});
  const policyPublish=()=>{if(!deps.policyPublishing)throw new HttpError(503,'POLICY_PUBLISHING_UNAVAILABLE','Policy publishing services are unavailable.');return deps.policyPublishing;};
  app.post('/api/v1/policy-versions/:id/approve',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await policyPublish().approve(a.userId,a.sessionId,String(q.params.id)))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-versions/:id/publish',requireAuth,validateBody(PolicyPublishDto),async(q,r)=>{const a=identity(r);try{r.json(await policyPublish().publish(a.userId,a.sessionId,String(q.params.id),r.locals.body as PolicyPublishDto))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-versions/:id/supersede',requireAuth,async(q,r)=>{const a=identity(r);try{r.status(201).json(await policyPublish().supersede(a.userId,a.sessionId,String(q.params.id)))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-versions/:id/archive',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await policyPublish().archive(a.userId,a.sessionId,String(q.params.id)))}catch(e){policyContentError(e)}});
  app.get('/api/v1/policy-versions/compare',requireAuth,async(q,r)=>{const a=identity(r),b={leftId:String(q.query.leftId??''),rightId:String(q.query.rightId??'')};try{r.json(await policyPublish().compare(a.userId,a.sessionId,b.leftId,b.rightId))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-versions/:id/changes',requireAuth,validateBody(PolicyTrackedChangeDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await policyPublish().proposeChange(a.userId,a.sessionId,String(q.params.id),r.locals.body as PolicyTrackedChangeDto))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-changes/:id/decision',requireAuth,validateBody(PolicyChangeDecisionDto),async(q,r)=>{const a=identity(r);try{r.json(await policyPublish().decideChange(a.userId,a.sessionId,String(q.params.id),(r.locals.body as PolicyChangeDecisionDto).decision))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-versions/:id/comments',requireAuth,validateBody(PolicyCommentDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await policyPublish().comment(a.userId,a.sessionId,String(q.params.id),r.locals.body as PolicyCommentDto))}catch(e){policyContentError(e)}});
  app.get('/api/v1/policy-versions/:id/read',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await policyPublish().read(a.userId,a.sessionId,String(q.params.id)))}catch(e){policyContentError(e)}});
  app.post('/api/v1/policy-versions/:id/acknowledge',requireAuth,validateBody(PolicyAcknowledgeDto),async(q,r)=>{const a=identity(r),b=r.locals.body as PolicyAcknowledgeDto;try{r.json(await policyPublish().acknowledge(a.userId,a.sessionId,String(q.params.id),{...b,ipAddress:q.ip,device:b.device??q.get('User-Agent')}))}catch(e){policyContentError(e)}});
  app.get('/api/v1/policy-versions/:id/acknowledgment-progress',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await policyPublish().progress(a.userId,a.sessionId,String(q.params.id)))}catch(e){policyContentError(e)}});
  app.get('/api/v1/policy-versions/:id/export/:format',requireAuth,async(q,r)=>{const a=identity(r),format=String(q.params.format).toUpperCase();if(!['PDF','WORD'].includes(format))throw new HttpError(400,'INVALID_FORMAT','Use PDF or Word.');try{const x=await policyPublish().export(a.userId,a.sessionId,String(q.params.id),format as 'PDF'|'WORD');r.type(x.mimeType).setHeader('content-disposition',`attachment; filename="${x.filename}"`);r.send(x.data)}catch(e){policyContentError(e)}});
  const audits=()=>{if(!deps.audits)throw new HttpError(503,'AUDITS_UNAVAILABLE','Audit plan services are unavailable.');return deps.audits;},auditError=(e:unknown):never=>{if(e instanceof AuditDomainConflict)throw new HttpError(400,'VALIDATION_ERROR',e.message);return recordError(e)};
  app.get('/api/v1/audits',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await audits().list(a.userId,a.sessionId,pageInput(request)))}catch(e){auditError(e)}});
  app.post('/api/v1/audits',requireAuth,validateBody(AuditCreateDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await audits().create(a.userId,a.sessionId,response.locals.body as AuditCreateDto,response.locals.requestId))}catch(e){auditError(e)}});
  app.get('/api/v1/audits/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await audits().options(a.userId,a.sessionId))}catch(e){auditError(e)}});
  app.get('/api/v1/audits/:id',requireAuth,async(request,response)=>{const a=identity(response),record=await audits().detail(a.userId,a.sessionId,String(request.params.id));if(!record)throw new HttpError(404,'AUDIT_NOT_FOUND','Audit plan not found.');response.json(record)});
  app.patch('/api/v1/audits/:id',requireAuth,validateBody(AuditPatchDto),async(request,response)=>{const a=identity(response);try{response.json(await audits().update(a.userId,a.sessionId,String(request.params.id),response.locals.body as AuditPatchDto,response.locals.requestId))}catch(e){auditError(e)}});
  const auditWork=()=>{if(!deps.auditWorkspace)throw new HttpError(503,'AUDIT_WORKSPACE_UNAVAILABLE','Audit workspace unavailable.');return deps.auditWorkspace},scoreDash=()=>{if(!deps.scoringDashboard)throw new HttpError(503,'SCORING_UNAVAILABLE','Scoring unavailable.');return deps.scoringDashboard},awError=(e:unknown):never=>{if(e instanceof AuditWorkspaceConflict)throw new HttpError(409,'AUDIT_WORKFLOW_CONFLICT',e.message);return recordError(e)};
  app.post('/api/v1/audits/:id/team',requireAuth,validateBody(AuditAssignmentDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await auditWork().assign(a.userId,a.sessionId,String(q.params.id),r.locals.body as AuditAssignmentDto))}catch(e){awError(e)}});
  app.post('/api/v1/audits/:id/scope-approval',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await auditWork().approveScope(a.userId,a.sessionId,String(q.params.id)))}catch(e){awError(e)}});
  app.post('/api/v1/audit-requests',requireAuth,validateBody(AuditRequestDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await auditWork().request(a.userId,a.sessionId,r.locals.body as AuditRequestDto))}catch(e){awError(e)}});
  app.get('/api/v1/audits/:id/requests',requireAuth,async(q,r)=>{const a=identity(r);r.json(await auditWork().requests(a.userId,a.sessionId,String(q.params.id)))});
  app.post('/api/v1/audit-requests/:id/evidence/:evidenceId',requireAuth,async(q,r)=>{const a=identity(r);r.json(await auditWork().linkEvidence(a.userId,a.sessionId,String(q.params.id),String(q.params.evidenceId)))});
  app.post('/api/v1/audit-interviews',requireAuth,validateBody(AuditInterviewDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await auditWork().interview(a.userId,a.sessionId,r.locals.body as AuditInterviewDto))}catch(e){awError(e)}});
  app.post('/api/v1/audit-tests',requireAuth,validateBody(AuditTestCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await auditWork().createTest(a.userId,a.sessionId,r.locals.body as AuditTestCreateDto))}catch(e){awError(e)}});
  app.patch('/api/v1/audit-tests/:id/result',requireAuth,validateBody(AuditTestResultDto),async(q,r)=>{const a=identity(r);try{r.json(await auditWork().updateTest(a.userId,a.sessionId,String(q.params.id),r.locals.body as AuditTestResultDto))}catch(e){awError(e)}});
  app.post('/api/v1/audit-tests/:id/findings',requireAuth,validateBody(AuditFindingDto),async(q,r)=>{const a=identity(r);r.status(201).json(await auditWork().finding(a.userId,a.sessionId,String(q.params.id),r.locals.body as AuditFindingDto))});
  app.post('/api/v1/audit-management-responses',requireAuth,validateBody(AuditResponseDto),async(_q,r)=>{const a=identity(r);r.status(201).json(await auditWork().respond(a.userId,a.sessionId,r.locals.body as AuditResponseDto))});
  app.post('/api/v1/audits/:id/report-approval',requireAuth,async(q,r)=>{const a=identity(r);r.json(await auditWork().approveReport(a.userId,a.sessionId,String(q.params.id)))});app.post('/api/v1/audits/:id/close',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await auditWork().close(a.userId,a.sessionId,String(q.params.id)))}catch(e){awError(e)}});
  app.post('/api/v1/auditor-access-grants',requireAuth,validateBody(AuditorGrantDto),async(_q,r)=>{const a=identity(r);r.status(201).json(await auditWork().grant(a.userId,a.sessionId,r.locals.body as AuditorGrantDto))});app.get('/api/v1/external-auditor/workspace',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await auditWork().externalWorkspace(a.userId,a.sessionId))});
  app.get('/api/v1/programs/:id/score-explanation',requireAuth,async(q,r)=>{const a=identity(r);r.json(await scoreDash().explain(a.userId,a.sessionId,String(q.params.id)))});app.post('/api/v1/programs/:id/score-snapshot',requireAuth,async(q,r)=>{const a=identity(r);r.status(201).json(await scoreDash().snapshot(a.userId,a.sessionId,String(q.params.id)))});app.get('/api/v1/dashboard/aggregates',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await scoreDash().aggregates(a.userId,a.sessionId))});app.get('/api/v1/dashboard/control-owner',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await scoreDash().owner(a.userId,a.sessionId))});app.get('/api/v1/dashboard/auditor',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await scoreDash().auditor(a.userId,a.sessionId))});app.get('/api/v1/calendar/events',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await scoreDash().calendar(a.userId,a.sessionId))});
  const notices=()=>{if(!deps.notificationSearch)throw new HttpError(503,'NOTIFICATIONS_UNAVAILABLE','Notifications unavailable.');return deps.notificationSearch},reporting=()=>{if(!deps.reportsImports)throw new HttpError(503,'REPORTS_UNAVAILABLE','Reports unavailable.');return deps.reportsImports},importError=(e:unknown):never=>{if(e instanceof ImportParseError)throw new HttpError(400,'IMPORT_ERROR',e.message);return recordError(e)};
  app.get('/api/v1/notifications',requireAuth,async(q,r)=>{const a=identity(r);r.json(await notices().list(a.userId,a.sessionId,Number(q.query.page)||1))});app.post('/api/v1/notifications/:id/read',requireAuth,async(q,r)=>{const a=identity(r);r.json(await notices().read(a.userId,a.sessionId,String(q.params.id)))});app.get('/api/v1/notification-preferences',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await notices().getPreference(a.userId,a.sessionId))});app.put('/api/v1/notification-preferences',requireAuth,validateBody(NotificationPreferenceDto),async(_q,r)=>{const a=identity(r);r.json(await notices().preference(a.userId,a.sessionId,r.locals.body as NotificationPreferenceDto))});
  app.get('/api/v1/search',requireAuth,async(q,r)=>{const a=identity(r);r.json(await notices().search(a.userId,a.sessionId,{q:String(q.query.q??''),type:typeof q.query.type==='string'?q.query.type:undefined,status:typeof q.query.status==='string'?q.query.status:undefined,owner:typeof q.query.owner==='string'?q.query.owner:undefined,dateFrom:typeof q.query.dateFrom==='string'?q.query.dateFrom:undefined,dateTo:typeof q.query.dateTo==='string'?q.query.dateTo:undefined,page:Number(q.query.page)||1}))});
  app.post('/api/v1/reports',requireAuth,validateBody(ReportCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(202).json(await reporting().createReport(a.userId,a.sessionId,r.locals.body as ReportCreateDto))}catch(e){importError(e)}});app.get('/api/v1/reports',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await reporting().reports(a.userId,a.sessionId))});app.get('/api/v1/reports/:id/download',requireAuth,async(q,r)=>{const a=identity(r),x=await reporting().download(a.userId,a.sessionId,String(q.params.id));r.setHeader('content-type',x.contentType);r.setHeader('content-disposition',`attachment; filename="${x.filename}"`);r.send(x.artifact)});
  app.post('/api/v1/imports/preview',requireAuth,validateBody(ImportPreviewDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await reporting().preview(a.userId,a.sessionId,r.locals.body as ImportPreviewDto))}catch(e){importError(e)}});app.post('/api/v1/imports/:id/confirm',requireAuth,async(q,r)=>{const a=identity(r);try{r.status(202).json(await reporting().confirm(a.userId,a.sessionId,String(q.params.id)))}catch(e){importError(e)}});app.get('/api/v1/imports/:id',requireAuth,async(q,r)=>{const a=identity(r);r.json(await reporting().importResult(a.userId,a.sessionId,String(q.params.id)))});
  app.get('/api/v1/exports/:type/:format',requireAuth,async(q,r)=>{if(!deps.exportImports)throw new HttpError(503,'EXPORTS_UNAVAILABLE','Exports unavailable.');const a=identity(r),x=await deps.exportImports.exportRecords(a.userId,a.sessionId,String(q.params.type),String(q.params.format));r.setHeader('content-type',x.contentType);r.setHeader('content-disposition',`attachment; filename="${x.filename}"`);r.send(x.body)});
  const admin=()=>{if(!deps.administration)throw new HttpError(503,'ADMINISTRATION_UNAVAILABLE','Administration services are unavailable.');return deps.administration;},adminError=(e:unknown):never=>{if(e instanceof AdministrationConflict)throw new HttpError(409,'INVALID_STATE',e.message);return recordError(e)};
  app.get('/api/v1/admin/roles',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await admin().roles(a.userId,a.sessionId))}catch(e){adminError(e)}});
  app.post('/api/v1/admin/roles',requireAuth,validateBody(RoleCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await admin().createRole(a.userId,a.sessionId,r.locals.body as RoleCreateDto,r.locals.requestId))}catch(e){adminError(e)}});
  app.put('/api/v1/admin/roles/:id/permissions',requireAuth,validateBody(RolePermissionsDto),async(q,r)=>{const a=identity(r);try{r.json(await admin().updateRole(a.userId,a.sessionId,String(q.params.id),(r.locals.body as RolePermissionsDto).permissions,r.locals.requestId))}catch(e){adminError(e)}});
  app.get('/api/v1/admin/users',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await admin().users(a.userId,a.sessionId))}catch(e){adminError(e)}});
  app.put('/api/v1/admin/memberships/:id/role',requireAuth,validateBody(MembershipRoleDto),async(q,r)=>{const a=identity(r);try{r.json(await admin().assignRole(a.userId,a.sessionId,String(q.params.id),(r.locals.body as MembershipRoleDto).roleId,r.locals.requestId))}catch(e){adminError(e)}});
  app.get('/api/v1/admin/settings',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await admin().settings(a.userId,a.sessionId))}catch(e){adminError(e)}});
  app.put('/api/v1/admin/settings',requireAuth,validateBody(OrganizationSettingsDto),async(_q,r)=>{const a=identity(r);try{r.json(await admin().updateSettings(a.userId,a.sessionId,r.locals.body as OrganizationSettingsDto,r.locals.requestId))}catch(e){adminError(e)}});
  app.post('/api/v1/admin/settings/logo',requireAuth,validateBody(OrganizationLogoDto),async(_q,r)=>{const a=identity(r);try{r.json(await admin().logo(a.userId,a.sessionId,(r.locals.body as OrganizationLogoDto).logoDataUrl,r.locals.requestId))}catch(e){adminError(e)}});
  app.get('/api/v1/platform/organizations',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await admin().platformOrganizations(a.userId))}catch(e){adminError(e)}});
  app.post('/api/v1/platform/support-access',requireAuth,validateBody(SupportRequestDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await admin().createSupport(a.userId,r.locals.body as SupportRequestDto))}catch(e){adminError(e)}});
  app.get('/api/v1/admin/support-access',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await admin().supportRequests(a.userId,a.sessionId))}catch(e){adminError(e)}});
  app.post('/api/v1/admin/support-access/:id/decision',requireAuth,validateBody(SupportDecisionDto),async(q,r)=>{const a=identity(r);try{r.json(await admin().resolveSupport(a.userId,a.sessionId,String(q.params.id),(r.locals.body as SupportDecisionDto).status,r.locals.requestId))}catch(e){adminError(e)}});
  const files=()=>{if(!deps.files)throw new HttpError(503,'FILES_UNAVAILABLE','Secure file services are unavailable.');return deps.files;},fileError=(e:unknown):never=>{if(e instanceof FileSecurityError)throw new HttpError(400,'FILE_REJECTED',e.message);return recordError(e)};
  app.post('/files/upload',requireAuth,validateBody(FileUploadDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await files().upload(a.userId,a.sessionId,r.locals.body as FileUploadDto,r.locals.requestId))}catch(e){fileError(e)}});
  app.post('/files/grants',requireAuth,validateBody(FileGrantDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await files().grant(a.userId,a.sessionId,(r.locals.body as FileGrantDto).fileId))}catch(e){fileError(e)}});
  app.get('/files/:id/status',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await files().status(a.userId,a.sessionId,String(q.params.id)))}catch(e){fileError(e)}});
  app.get('/files/download',requireAuth,async(q,r)=>{const a=identity(r);try{const x=await files().download(a.userId,a.sessionId,String(q.query.token??''),r.locals.requestId);r.setHeader('content-type',x.mimeType);r.setHeader('content-disposition',`attachment; filename*=UTF-8''${encodeURIComponent(x.filename)}`);r.send(x.data)}catch(e){fileError(e)}});
  app.get('/files/:id/preview',requireAuth,async(q,r)=>{const a=identity(r);try{const x=await files().preview(a.userId,a.sessionId,String(q.params.id));r.type(x.mimeType).send(x.data)}catch(e){fileError(e)}});
  app.get('/files/retention/eligible',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await files().retentionEligible(a.userId,a.sessionId))}catch(e){fileError(e)}});
  app.post('/files/retention/purge',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await files().purge(a.userId,a.sessionId,r.locals.requestId))}catch(e){fileError(e)}});
  const evidence=()=>{if(!deps.evidence)throw new HttpError(503,'EVIDENCE_UNAVAILABLE','Evidence services are unavailable.');return deps.evidence;},evidenceError=(e:unknown):never=>{if(e instanceof EvidenceConflict)throw new HttpError(409,'EVIDENCE_CONFLICT',e.message);return recordError(e)};
  app.get('/api/v1/evidence',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await evidence().list(a.userId,a.sessionId,{...pageInput(q),owner:q.query.owner?String(q.query.owner):undefined,type:q.query.type?String(q.query.type):undefined,status:q.query.status?String(q.query.status):undefined,expiration:q.query.expiration?String(q.query.expiration):undefined}))}catch(e){evidenceError(e)}});
  app.post('/api/v1/evidence',requireAuth,validateBody(EvidenceCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await evidence().create(a.userId,a.sessionId,r.locals.body as never,r.locals.requestId))}catch(e){evidenceError(e)}});
  app.get('/api/v1/evidence/:id',requireAuth,async(q,r)=>{const a=identity(r),x=await evidence().detail(a.userId,a.sessionId,String(q.params.id));if(!x)throw new HttpError(404,'EVIDENCE_NOT_FOUND','Evidence not found.');r.json(x)});
  app.patch('/api/v1/evidence/:id',requireAuth,validateBody(EvidencePatchDto),async(q,r)=>{const a=identity(r);try{r.json(await evidence().update(a.userId,a.sessionId,String(q.params.id),r.locals.body as never,r.locals.requestId))}catch(e){evidenceError(e)}});
  app.post('/api/v1/evidence/:id/refresh',requireAuth,validateBody(EvidenceRefreshDto),async(q,r)=>{const a=identity(r);try{r.json(await evidence().refresh(a.userId,a.sessionId,String(q.params.id),(r.locals.body as EvidenceRefreshDto).fileId,r.locals.requestId))}catch(e){evidenceError(e)}});
  app.post('/api/v1/evidence/:id/links',requireAuth,validateBody(EvidenceLinkDto),async(q,r)=>{const a=identity(r);try{r.json(await evidence().link(a.userId,a.sessionId,String(q.params.id),r.locals.body as EvidenceLinkDto))}catch(e){evidenceError(e)}});
  app.delete('/api/v1/evidence/:id/links',requireAuth,validateBody(EvidenceLinkDto),async(q,r)=>{const a=identity(r);try{r.json(await evidence().unlink(a.userId,a.sessionId,String(q.params.id),r.locals.body as EvidenceLinkDto))}catch(e){evidenceError(e)}});
  app.post('/api/v1/evidence/:id/submit',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await evidence().submit(a.userId,a.sessionId,String(q.params.id),r.locals.requestId))}catch(e){evidenceError(e)}});
  app.post('/api/v1/evidence/:id/review',requireAuth,validateBody(EvidenceReviewDto),async(q,r)=>{const a=identity(r);try{r.json(await evidence().review(a.userId,a.sessionId,String(q.params.id),r.locals.body as EvidenceReviewDto,r.locals.requestId))}catch(e){evidenceError(e)}});
  app.post('/api/v1/evidence-requests',requireAuth,validateBody(EvidenceRequestDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await evidence().createRequest(a.userId,a.sessionId,r.locals.body as EvidenceRequestDto))}catch(e){evidenceError(e)}});
  app.post('/api/v1/evidence-requests/:id/fulfill',requireAuth,validateBody(EvidenceFulfillDto),async(q,r)=>{const a=identity(r);try{r.json(await evidence().fulfillRequest(a.userId,a.sessionId,String(q.params.id),(r.locals.body as EvidenceFulfillDto).evidenceId))}catch(e){evidenceError(e)}});
  const assessments=()=>{if(!deps.assessments)throw new HttpError(503,'ASSESSMENTS_UNAVAILABLE','Assessment services are unavailable.');return deps.assessments;},assessmentError=(e:unknown):never=>{if(e instanceof AssessmentConflict)throw new HttpError(409,'ASSESSMENT_CONFLICT',e.message);return recordError(e)};
  app.post('/api/v1/assessment-templates',requireAuth,validateBody(AssessmentTemplateCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await assessments().createTemplate(a.userId,a.sessionId,r.locals.body as AssessmentTemplateCreateDto,r.locals.requestId))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-templates/:id/sections',requireAuth,validateBody(AssessmentSectionCreateDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await assessments().createSection(a.userId,a.sessionId,String(q.params.id),r.locals.body as AssessmentSectionCreateDto))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-templates/:id/questions',requireAuth,validateBody(AssessmentQuestionCreateDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await assessments().createQuestion(a.userId,a.sessionId,String(q.params.id),r.locals.body as AssessmentQuestionCreateDto))}catch(e){assessmentError(e)}});
  app.get('/api/v1/assessment-templates',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await assessments().templates(a.userId,a.sessionId))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessments',requireAuth,validateBody(AssessmentCreateDto),async(_q,r)=>{const a=identity(r);try{r.status(201).json(await assessments().createAssessment(a.userId,a.sessionId,r.locals.body as AssessmentCreateDto,r.locals.requestId))}catch(e){assessmentError(e)}});
  app.get('/api/v1/assessments',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await assessments().list(a.userId,a.sessionId,pageInput(q)))}catch(e){assessmentError(e)}});
  app.get('/api/v1/assessments/:id',requireAuth,async(q,r)=>{const a=identity(r),x=await assessments().detail(a.userId,a.sessionId,String(q.params.id));if(!x)throw new HttpError(404,'ASSESSMENT_NOT_FOUND','Assessment not found.');r.json(x)});
  app.put('/api/v1/assessments/:id/assignments',requireAuth,validateBody(AssessmentAssignmentDto),async(q,r)=>{const a=identity(r);try{r.json(await assessments().assign(a.userId,a.sessionId,String(q.params.id),r.locals.body as AssessmentAssignmentDto))}catch(e){assessmentError(e)}});
  app.put('/api/v1/assessments/:id/responses',requireAuth,validateBody(AssessmentResponseSaveDto),async(q,r)=>{const a=identity(r);try{r.json(await assessments().saveResponse(a.userId,a.sessionId,String(q.params.id),r.locals.body as AssessmentResponseSaveDto))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-responses/:id/submit',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await assessments().submitResponse(a.userId,a.sessionId,String(q.params.id)))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-responses/:id/decision',requireAuth,validateBody(AssessmentDecisionDto),async(q,r)=>{const a=identity(r);try{r.json(await assessments().decideResponse(a.userId,a.sessionId,String(q.params.id),r.locals.body as AssessmentDecisionDto))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-responses/:id/na-request',requireAuth,validateBody(AssessmentNaRequestDto),async(q,r)=>{const a=identity(r);try{r.json(await assessments().requestNa(a.userId,a.sessionId,String(q.params.id),(r.locals.body as AssessmentNaRequestDto).justification))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-responses/:id/na-decision',requireAuth,validateBody(AssessmentDecisionDto),async(q,r)=>{const a=identity(r);try{r.json(await assessments().decideNa(a.userId,a.sessionId,String(q.params.id),(r.locals.body as AssessmentDecisionDto).decision))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessments/:id/approve',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await assessments().approveResults(a.userId,a.sessionId,String(q.params.id)))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-responses/:id/findings',requireAuth,validateBody(AssessmentFindingLinkDto),async(q,r)=>{const a=identity(r);try{r.status(201).json(await assessments().linkFinding(a.userId,a.sessionId,String(q.params.id),(r.locals.body as AssessmentFindingLinkDto).findingId))}catch(e){assessmentError(e)}});
  app.post('/api/v1/assessment-responses/:id/raise-finding',requireAuth,validateBody(FindingCreateDto),async(q,r)=>{const a=identity(r),b=r.locals.body as FindingCreateDto;try{r.status(201).json(await assessments().raiseFinding(a.userId,a.sessionId,String(q.params.id),{title:b.title,description:b.description,severity:b.severity,ownerMembershipId:b.ownerMembershipId}))}catch(e){assessmentError(e)}});
  const workflows=()=>{if(!deps.controlWorkflows)throw new HttpError(503,'CONTROL_WORKFLOWS_UNAVAILABLE','Control workflow services are unavailable.');return deps.controlWorkflows;};
  const workflowError=(e:unknown):never=>{if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','The active organization or required role does not permit this action.');if(e instanceof ConcurrencyConflict)throw new HttpError(409,'CONCURRENCY_CONFLICT',e.message);if(e instanceof DomainConflict)throw new HttpError(409,'INVALID_STATE',e.message);throw e;};
  app.get('/api/v1/frameworks/:id/versions',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await workflows().versions(a.userId,a.sessionId,String(request.params.id)))}catch(e){workflowError(e)}});
  app.post('/api/v1/frameworks/:id/versions',requireAuth,validateBody(FrameworkVersionCreateDto),async(request,response)=>{const a=identity(response);try{response.status(201).json(await workflows().createVersion(a.userId,a.sessionId,String(request.params.id),response.locals.body as FrameworkVersionCreateDto,response.locals.requestId))}catch(e){workflowError(e)}});
  app.get('/api/v1/framework-versions/:id/requirements',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await workflows().requirements(a.userId,a.sessionId,String(request.params.id)))}catch(e){workflowError(e)}});
  app.post('/api/v1/framework-versions/:id/requirements',requireAuth,validateBody(FrameworkRequirementDto),async(request,response)=>{const a=identity(response);try{response.status(201).json(await workflows().saveRequirement(a.userId,a.sessionId,String(request.params.id),response.locals.body as FrameworkRequirementDto))}catch(e){workflowError(e)}});
  app.patch('/api/v1/framework-versions/:id/requirements/:requirementId',requireAuth,validateBody(FrameworkRequirementDto),async(request,response)=>{const a=identity(response),b=response.locals.body as FrameworkRequirementDto;try{response.json(await workflows().saveRequirement(a.userId,a.sessionId,String(request.params.id),{...b,id:String(request.params.requirementId)}))}catch(e){workflowError(e)}});
  app.post('/api/v1/framework-versions/:id/publish',requireAuth,validateBody(FrameworkPublishDto),async(request,response)=>{const a=identity(response);try{response.json(await workflows().publish(a.userId,a.sessionId,String(request.params.id),(response.locals.body as FrameworkPublishDto).expectedRequirementCount,response.locals.requestId))}catch(e){workflowError(e)}});
  app.post('/api/v1/frameworks/:id/requirement-pack',requireAuth,validateBody(RequirementPackImportDto),async(request,response)=>{const a=identity(response);if(!deps.requirementPacks)throw new HttpError(503,'IMPORT_UNAVAILABLE','Requirement-pack import is unavailable.');try{response.status(201).json(await deps.requirementPacks.import(a.userId,a.sessionId,String(request.params.id),(response.locals.body as RequirementPackImportDto).pack))}catch(e){if(e instanceof RequirementPackError)throw new HttpError(400,'INVALID_REQUIREMENT_PACK',e.message,e.fields);workflowError(e)}});
  app.post('/api/v1/framework-migrations/preview',requireAuth,validateBody(MigrationPreviewDto),async(_request,response)=>{const a=identity(response),b=response.locals.body as MigrationPreviewDto;try{response.json(await workflows().previewMigration(a.userId,a.sessionId,b.sourceVersionId,b.targetVersionId))}catch(e){workflowError(e)}});
  app.get('/api/v1/framework-migrations/options',requireAuth,async(_request,response)=>{const a=identity(response);try{response.json(await workflows().migrationOptions(a.userId,a.sessionId))}catch(e){workflowError(e)}});
  app.post('/api/v1/framework-migrations/apply',requireAuth,validateBody(MigrationApplyDto),async(_request,response)=>{const a=identity(response);try{response.json(await workflows().applyMigration(a.userId,a.sessionId,response.locals.body as MigrationApplyDto))}catch(e){workflowError(e)}});
  app.post('/api/v1/control-implementations/:id/owners',requireAuth,validateBody(ControlOwnerDto),async(request,response)=>{const a=identity(response);try{response.status(201).json(await workflows().assignOwner(a.userId,a.sessionId,String(request.params.id),response.locals.body as ControlOwnerDto))}catch(e){workflowError(e)}});
  app.get('/api/v1/control-implementations/:id/review',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await workflows().mappingReview(a.userId,a.sessionId,String(request.params.id)))}catch(e){workflowError(e)}});
  app.patch('/api/v1/control-implementations/:id/notes',requireAuth,validateBody(ImplementationNotesDto),async(request,response)=>{const a=identity(response);try{response.json(await workflows().saveNotes(a.userId,a.sessionId,String(request.params.id),response.locals.body as ImplementationNotesDto))}catch(e){workflowError(e)}});
  app.post('/api/v1/control-implementations/:id/submit',requireAuth,async(request,response)=>{const a=identity(response);try{response.json(await workflows().submit(a.userId,a.sessionId,String(request.params.id)))}catch(e){workflowError(e)}});
  app.post('/api/v1/control-implementations/:id/review',requireAuth,validateBody(ReviewDecisionDto),async(request,response)=>{const a=identity(response);try{response.json(await workflows().review(a.userId,a.sessionId,String(request.params.id),response.locals.body as ReviewDecisionDto))}catch(e){workflowError(e)}});
  app.post('/api/v1/control-implementations/:id/operational-state',requireAuth,validateBody(OperationalStateDto),async(request,response)=>{const a=identity(response);try{response.json(await workflows().transitionOperationalState(a.userId,a.sessionId,String(request.params.id),(response.locals.body as OperationalStateDto).status))}catch(e){workflowError(e)}});
  app.post('/api/v1/control-mappings',requireAuth,validateBody(MappingSaveDto),async(_request,response)=>{const a=identity(response);try{response.status(201).json(await workflows().map(a.userId,a.sessionId,response.locals.body as MappingSaveDto))}catch(e){workflowError(e)}});
  app.patch('/api/v1/control-mappings/:id',requireAuth,validateBody(MappingSaveDto),async(request,response)=>{const a=identity(response),b=response.locals.body as MappingSaveDto;try{response.json(await workflows().map(a.userId,a.sessionId,{...b,id:String(request.params.id)}))}catch(e){workflowError(e)}});
  app.post('/api/v1/control-mappings/:id/decision',requireAuth,validateBody(MappingDecisionDto),async(request,response)=>{const a=identity(response);try{response.json(await workflows().approveMapping(a.userId,a.sessionId,String(request.params.id),response.locals.body as MappingDecisionDto))}catch(e){workflowError(e)}});
  const integrations=()=>{if(!deps.integrations)throw new HttpError(503,'INTEGRATIONS_UNAVAILABLE','Integration services are unavailable.');return deps.integrations};
  const integrationFailure=(error:unknown):never=>{if(error instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','An organization administrator permission is required.');if(error instanceof ProviderError)throw new HttpError(error.status,error.status===404?'INTEGRATION_NOT_FOUND':'PROVIDER_ERROR',error.message);throw error};
  app.get('/api/v1/integrations',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await integrations().list(a.userId,a.sessionId))}catch(e){integrationFailure(e)}});
  app.post('/api/v1/integrations',requireAuth,async(q,r)=>{const a=identity(r),b=q.body as Record<string,unknown>;if(!['ENTRA','GOOGLE_WORKSPACE','OKTA','AUTH0','AWS','AZURE','GOOGLE_CLOUD','GITHUB','GITLAB','BITBUCKET','JIRA','AZURE_DEVOPS'].includes(String(b.provider))||typeof b.name!=='string'||!b.name.trim()||typeof b.credential!=='string'||!b.credential||!b.configuration||typeof b.configuration!=='object')throw new HttpError(400,'VALIDATION_ERROR','Provider, name, configuration and credential are required.');try{r.status(201).json(await integrations().create(a.userId,a.sessionId,b as never,r.locals.requestId))}catch(e){integrationFailure(e)}});
  app.put('/api/v1/integrations/:id/credential',requireAuth,async(q,r)=>{const a=identity(r),value=(q.body as {credential?:unknown}).credential;if(typeof value!=='string'||!value)throw new HttpError(400,'VALIDATION_ERROR','A credential is required.');try{r.json(await integrations().credential(a.userId,a.sessionId,String(q.params.id),value,r.locals.requestId))}catch(e){integrationFailure(e)}});
  app.delete('/api/v1/integrations/:id',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await integrations().disconnect(a.userId,a.sessionId,String(q.params.id),r.locals.requestId))}catch(e){integrationFailure(e)}});
  const ingestTypes:Record<string,IngestSourceType>={siem:'SIEM',edr:'EDR',vulnerabilities:'VULNERABILITY_SCANNER',ticketing:'TICKETING',awareness:'SECURITY_AWARENESS'};
  app.post('/api/v1/ingest/:source',async(q,r)=>{const type=ingestTypes[String(q.params.source)];if(!type)throw new HttpError(404,'INGEST_SOURCE_NOT_FOUND','Unsupported ingest source.');if(!deps.securityIngest)throw new HttpError(503,'INGEST_UNAVAILABLE','Security ingest is unavailable.');const authorization=q.get('authorization')??'',token=authorization.startsWith('Bearer ')?authorization.slice(7):'';try{r.status(202).json(await deps.securityIngest.ingest(type,token,q.body))}catch(e){if(e instanceof IngestError)throw new HttpError(e.status,e.status===409?'INGEST_REPLAY':'INGEST_REJECTED',e.message);throw e}});
  const checks=()=>{if(!deps.automatedChecks)throw new HttpError(503,'CHECKS_UNAVAILABLE','Automated checks are unavailable.');return deps.automatedChecks};
  app.get('/api/v1/automated-checks/results',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await checks().list(a.userId,a.sessionId))});
  app.post('/api/v1/automated-checks/results/:id/evidence',requireAuth,async(q,r)=>{const a=identity(r);r.status(201).json(await checks().createEvidence(a.userId,a.sessionId,String(q.params.id)))});
  const foundation=()=>{if(!deps.foundation)throw new HttpError(503,'FOUNDATION_UNAVAILABLE','Platform foundation services are unavailable.');return deps.foundation},entityTypes=['Policy','Control','Risk','Assessment','Framework','Evidence','Finding','VendorAssessment','Report'];
  const entityType=(value:string)=>{if(!entityTypes.includes(value))throw new HttpError(400,'VALIDATION_ERROR','Unsupported versioned entity type.');return value as VersionedEntity},foundationError=(e:unknown):never=>{if(e instanceof FoundationConflict)throw new HttpError(409,'FOUNDATION_CONFLICT',e.message);if(e instanceof TenantAccessDenied)throw new HttpError(403,'FORBIDDEN','This action is unavailable.');throw e};
  app.get('/api/v1/versions/:type/:id',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await foundation().versions(a.userId,a.sessionId,entityType(String(q.params.type)),String(q.params.id)))}catch(e){foundationError(e)}});
  app.get('/api/v1/versions/:type/:id/compare',requireAuth,async(q,r)=>{const a=identity(r);try{r.json(await foundation().compare(a.userId,a.sessionId,entityType(String(q.params.type)),String(q.params.id),Number(q.query.left),Number(q.query.right)))}catch(e){foundationError(e)}});
  app.post('/api/v1/versions/:type/:id/capture',requireAuth,async(q,r)=>{const a=identity(r),reason=(q.body as{reason?:unknown}).reason;if(typeof reason!=='string'||reason.trim().length<2)throw new HttpError(400,'VALIDATION_ERROR','A change reason is required.');try{r.status(201).json(await foundation().capture(a.userId,a.sessionId,entityType(String(q.params.type)),String(q.params.id),reason))}catch(e){foundationError(e)}});
  app.post('/api/v1/versions/:type/:id/restore',requireAuth,async(q,r)=>{const a=identity(r),b=q.body as{version?:unknown;reason?:unknown};if(!Number.isInteger(b.version)||typeof b.reason!=='string'||b.reason.trim().length<2)throw new HttpError(400,'VALIDATION_ERROR','Version and restore reason are required.');try{r.status(201).json(await foundation().restore(a.userId,a.sessionId,entityType(String(q.params.type)),String(q.params.id),Number(b.version),b.reason))}catch(e){foundationError(e)}});
  app.get('/api/v1/tags',requireAuth,async(_q,r)=>{const a=identity(r);r.json(await foundation().tags(a.userId,a.sessionId))});
  app.post('/api/v1/tags/attach',requireAuth,async(q,r)=>{const a=identity(r),b=q.body as Record<string,unknown>;if(typeof b.name!=='string'||typeof b.color!=='string'||typeof b.resourceType!=='string'||typeof b.resourceId!=='string')throw new HttpError(400,'VALIDATION_ERROR','Name, color and resource are required.');r.status(201).json(await foundation().tag(a.userId,a.sessionId,b as never))});
  app.post('/api/v1/idempotency/check',requireAuth,async(q,r)=>{const a=identity(r),key=q.get('Idempotency-Key');if(!key||key.length<8)throw new HttpError(400,'VALIDATION_ERROR','A valid Idempotency-Key is required.');try{r.json(await foundation().idempotency(a.userId,a.sessionId,key,q.body))}catch(e){foundationError(e)}});
  app.get('/api/v1/platform/health',requireAuth,async(_q,r)=>{const a=identity(r);try{r.json(await foundation().health(a.userId,a.sessionId))}catch(e){foundationError(e)}});
  // Development plumbing only, never an unauthenticated production job interface.
  if (deps.nodeEnv !== 'production') {
    app.get('/api/v1/setup/jobs', async (request, response) => {
      const query = parseJobQuery(request.query);
      try { response.json(await deps.listJobs(query)); }
      catch { throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'Cannot load jobs. Check PostgreSQL and apply the migration.'); }
    });
    app.post('/api/v1/setup/jobs', validateBody(HealthJobDto), async (request, response) => {
      const key = request.get('Idempotency-Key');
      if (!key || !/^[a-zA-Z0-9_-]{8,100}$/.test(key)) throw new HttpError(400, 'VALIDATION_ERROR', 'Send an Idempotency-Key header containing 8–100 letters, digits, hyphens or underscores.');
      try {
        const { id, label, status, attempts, lastError } = await deps.submitJob(response.locals.body as HealthJobDto, key);
        response.status(202).json({ id, label, status, attempts, lastError } satisfies JobSummary);
      } catch (error) {
        if (error instanceof IdempotencyConflict) throw new HttpError(409, 'IDEMPOTENCY_CONFLICT', error.message);
        throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'Cannot save this job. Check PostgreSQL and apply the migration.');
      }
    });
  }
  app.use((_request, _response, next) => next(new HttpError(404, 'NOT_FOUND', 'Endpoint not found.')));
  app.use(errorHandler(logger));
  return app;
}
