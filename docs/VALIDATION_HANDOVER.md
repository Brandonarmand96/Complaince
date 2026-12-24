# Validation and handover record

## 24 December 2026: new screens and fixes

Run on an empty local PostgreSQL and Redis, never on the configured database.

- `npm run test:e2e`: the whole product as ten people with different roles, through the API and worker.
- `npm run test:browser`: public pages on desktop and phone, and real work in a new workspace on desktop.
- Every screen was opened as each role at 1360 and 390 pixels wide, looking for crashes, failed requests, sideways scrolling and fields without a label.
- Email and virus scanning were tested against small stand-in servers. A real mail server, a real ClamAV and a real GitHub account were not used.

## Local automated checks

- TypeScript, ESLint, API fixtures, web tests and production builds are run from the root validation commands.
- Provider tests are deterministic local fixtures. They cover credentials, missing permissions, pagination, throttling, cursor recovery, normalization, and negative identity assertions.
- Large-list APIs cap page size at 100 or 200 as documented. Lookup indexes cover tenant/type/time, resource tags, entity versions, security ingest, and idempotency expiry.
- Browser data access uses the protected API. No application source imports the Supabase browser client.
- Dashboard counts and scores come from runtime aggregate endpoints; disabled or planned actions are not presented as completed behavior.

## Accessibility and responsive review

- The mobile sidebar is a labelled dialog, focuses its close control on entry, traps Tab/Shift+Tab, closes on Escape, and returns focus to the menu trigger.
- Route changes focus the primary heading. Forms use persistent labels and live status/error regions.
- Wide history tables use horizontal overflow so actions remain reachable at narrow widths.
- Public pages and authenticated pages use separate layouts, so public routes cannot render tenant navigation or identity.

## External-state checks

Database migration, isolated backup restore, realistic seeded-volume query plans, and real provider connections require configured disposable/live resources. Their absence is reported as **not executed**, never converted into fixture success. Use `npm.cmd run db:migrate`, the procedure in `BACKUP_RESTORE.md`, and provider-specific runbooks when those resources are supplied.

On 2026-12-19, `npm.cmd run db:check` reached the PostgreSQL client boundary but the configured endpoint did not pass the read-only connection check; no migration, backup restore, or seeded-volume plan was attempted. `npm.cmd audit --audit-level=high` could not reach the registry in the sandbox, and the approved network retry did not return before it was terminated after two minutes. These remain explicit environmental blockers, not green checks. Source lint, type checking, fixture tests, and production builds are independent of those external results.

## Reconciliation

The atomic ledger was reconciled through T0924 against implemented routes, stores, migrations, tests, and documentation. Demonstration tasks T0925 onward remain separate and unclaimed. Any provider behavior not exercised against an actual tenant remains listed in `LIVE_PROVIDER_VALIDATION.md`.
