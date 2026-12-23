# ComplyOS module architecture

The browser calls the loopback Express API; it never accesses PostgreSQL, Redis, provider APIs, or private storage directly. The API resolves a session to an active organization membership and permissions before calling runtime stores. Runtime stores parameterize SQL and enforce organization predicates. BullMQ workers consume durable jobs and outbox events using the same database and queue prefix.

The compliance spine is:

`FrameworkVersion → FrameworkRequirement → ControlMapping → UnifiedControl/ControlImplementation → EvidenceVersion → Assessment/Audit result → Finding/Risk → Task/CAPA`

A published framework edition is immutable. Programs and assessments remain pinned to editions. One control implementation can map to requirements from several editions, and evidence versions link to that implementation rather than being cloned per framework. Reviews and mapping decisions are explicit states; draft data never implies approval.

Evidence keeps file hash/version, classification, owner, dates, source, and review history. Automated checks persist their provider observation, collection time, raw evidence, control link, result status, and next run; promotion creates an immutable evidence version. Security ingest retains raw and normalized forms plus source, event time, severity, and control/check references.

Risks and findings feed owned remediation tasks. CAPA adds containment, root-cause analysis, corrective/preventive actions, independent effectiveness review, and closure. Reports use captured source snapshots so a later record edit cannot silently change an issued artifact.

The generic entity-version service supports policies, controls, risks, assessments, frameworks, evidence metadata, findings, vendor assessments, and reports. It stores actor, reason, snapshot, revision, and restore lineage. Restore creates a new draft snapshot; it never rewrites or erases an approved historical revision.

Security boundaries include a single origin allowlist, loopback host validation, bearer authentication, tenant predicates, CSRF checks for cookie-authenticated API mutations, restrictive browser headers, redacted structured logs, request/trace identifiers, encrypted provider secrets, scoped ingest tokens, file scan-state enforcement, and bounded pagination.
