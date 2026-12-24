# ComplyOS audit and fix plan

Audited 24 December 2026, branch `main` at `ad3a321`. No application code was changed during the audit.

> **Status, later on 24 December 2026:** the fixes and the new screens are built. The text below describes the app as it was before.
>
> Choices made where this plan asked for a decision:
> - **Roles**: `packages/runtime/src/roles.ts` and `apps/api/src/access.ts` hold the role table. Nobody approves their own work when a colleague could do it.
> - **Finish or hide**: notifications, email, workflow sign-offs, GitHub checks, imports and support access were finished. Single sign-on, SCIM, other providers and security ingest have no screen, because they were never proven against a real provider.
> - **Old prototype**: the Next.js and Supabase files in the root were left alone.

## Verdict

ComplyOS has a sound base: the build, type check and lint pass, all 41 migrations apply to an empty database, and one organization could not read another's records in the 14 places tried. It is not ready for real users yet, for four reasons:

1. **Many Save buttons cannot work.** The API tells browsers that `PUT` is not allowed, so settings, roles, risk scale, policy content, assessment answers and notification preferences never save. Most screens show no error.
2. **Evidence uploads fail above about 12 KB.**
3. **Roles do not restrict or enable the right people.** A Vendor User can read and export risks, findings, audits and evidence, while a Risk Manager cannot create a risk.
4. **Several advertised features are not connected:** notifications, email delivery, provider sync, scheduled checks and SSO.

Do phases 1 and 2 before anyone outside the team uses the app.

## How to read this

- **Ran**: reproduced on the real API, worker and web app with a temporary local database.
- **Read**: found in the code and not reproduced. Write the failing test first.
- **Size**: S = one small change, M = several files, L = needs design or many files.

Most source files hold whole functions on one line, so references name the file and function.

---

## Phase 1: Make the core workflows work

| # | Problem | Fix | Done when | Size |
|---|---|---|---|---|
| 1.1 | **Ran.** The CORS allow list omits `PUT` (`apps/api/src/app.ts:153`). Saving settings and notification preferences was blocked in the browser. All 20 `PUT` routes are affected. | Add `PUT`. | A browser test saves settings and reloads the new value. | S |
| 1.2 | **Ran.** The body limit is 16 KB for every route (`app.ts:158`). A 20 KB file and a 20 KB logo both returned 413. Imports, policy content and requirement packs share the limit. | Keep 16 KB as the default and set larger limits per route. Move file upload from base64 JSON to a streamed or multipart upload. | A 10 MB PDF uploads, and an oversized file gets a clear message. | M |
| 1.3 | **Ran.** The worker will not start with the documented settings. It needs `FILE_ENCRYPTION_SECRET`, which its example file omits, and this machine's `REDIS_URL` is empty. **Read:** when the worker exits, `npm start` and `npm run dev` stop the API and web app too. | Document the secret and require the same value in the API and worker. Report all missing settings together. | A fresh clone starts by following the README. | S |
| 1.4 | **Read.** The default upload folder is relative, so the API and worker look in different places. ClamAV is required before evidence can be saved, but the README prerequisites omit it. | Resolve one absolute folder from the repo root. Add ClamAV to the setup steps and the readiness check. | An uploaded file reaches `CLEAN` on a fresh setup. | M |
| 1.5 | **Ran.** In development, a page reload can sign you out. The app sends two refresh requests with one cookie, and the second is treated as token theft (`apps/web/src/lib/auth.tsx:29`, `StrictMode` in `main.tsx`). The production build survived one test of a single reload and of two tabs reloading together, but the same race exists there. | Share one refresh request per tab, lock across tabs, and allow a few seconds' grace for a just-rotated token on the server. | Ten reloads and two simultaneous tabs stay signed in. | M |
| 1.6 | **Read.** The access token lasts 15 minutes and the web app never renews it, so calls start failing until a reload. Active users also hit the 30-minute inactivity limit. | On a 401, refresh once and retry. Update last-seen on normal API calls, at most once a minute. | A test with a 60-second token keeps working. | M |
| 1.7 | **Ran.** Integrations, SSO settings and Automated checks always show "Authentication is required", because they call `apiFetch` without the token. | Use `authenticatedFetch`. | All three pages load for an owner. | S |
| 1.8 | **Ran.** An owner gets 403 creating an integration or opening platform health. The code checks `organization.manage`, but the permission is `organization:manage`. Files: `governance.ts`, `integrations-identity.ts`, `platform-foundation.ts`. `workflow.manage` and `platform:manage` are not defined permissions either. | Define permission keys once as a typed constant and use it everywhere. | A misspelled permission fails the type check. | S |
| 1.9 | **Ran.** Vendor classification returns 404: the web sends `POST`, the API expects `PUT` (`apps/web/src/lib/vendor-workflows.ts`). | Send `PUT`. | Classification saves in the browser. | S |

### Database statements that fail

| # | Problem | Fix | Size |
|---|---|---|---|
| 1.10 | **Ran.** Ticking a task checklist item returns 500. **Read:** cause is probably an ambiguous `"version"` column (`tasks.ts`, `toggleChecklist`). | Qualify the column. | S |
| 1.11 | **Ran.** Submitting an employee incident or risk report returns 500. It queries `Role."permissions"`, which does not exist (`workforce.ts`). | Join `RolePermission` and `Permission`. | S |
| 1.12 | **Ran.** Linking evidence to a framework requirement returns 500 (`evidence.ts`, `link`). | Check ownership through the framework version. | S |
| 1.13 | **Ran.** Vendor reminders fail on every worker run with a syntax error, because `window` is a reserved word (`vendor-workflows.ts`). The log hides the cause. | Quote the name. Run and log each scheduled job separately. | S |
| 1.14 | **Ran.** Control imports fail when no frequency is supplied (the default `ANNUAL` should be `ANNUALLY`). Framework template imports omit the creator. User imports stayed queued during the test. | Correct both inserts. Implement or remove user import. Show row errors after the job runs. | M |
| 1.15 | **Ran.** One file cannot support two evidence records; the second returns 500. | Allow reuse by dropping the unique file rule on `EvidenceVersion` in a new migration. | M |

---

## Phase 2: Security and access

| # | Problem | Fix | Done when | Size |
|---|---|---|---|---|
| 2.1 | **Ran.** Any active member, even with no role, can list and export risks and read findings and audits. A Vendor User also read evidence, added checklist items, and created an audit test and an evidence record. | Give every route a required permission. Limit vendors, external auditors and employees to assigned records. `enforceRecordScope` exists but is unused. | A role-by-route test table passes, and a route with no declared permission fails CI. | L |
| 2.2 | **Ran.** Only the Organization Owner can create risks, findings and audits. Risk Manager, Internal Auditor and Compliance Manager all get 403. | Check `risks:manage`, `audits:manage`, `compliance:manage` and `controls:manage` as intended. | Each role can complete its own workflow. | M |
| 2.3 | **Ran.** One organization's admin can lock a user out of every organization, because the status is stored on the global user. | Change the membership status instead. Protect the last owner and your own account. | A user suspended in A still works in B. | M |
| 2.4 | **Ran.** "Require MFA at sign-in" does nothing: sign-in succeeded without MFA. | Enforce it in tenant access and send the user to enrollment. | A member without MFA can only reach enrollment. | M |
| 2.5 | **Ran.** Starting MFA setup again switches off active MFA with no code or password. The next sign-in did not ask for MFA. | Require a current code or password, and keep the old secret until the new one is confirmed. | Active MFA stays on until replaced. | M |
| 2.6 | **Ran.** Members of a disabled organization can still read its data. | Check `disabledAt` when resolving tenant access. | All tenant routes refuse access. | S |
| 2.7 | **Ran.** The API requires a CSRF cookie that nothing issues, so any unrelated cookie on the same host blocks all writes. | Remove this check for bearer-token routes. Protect `/auth/refresh` and `/auth/logout` with an Origin check. | Writes work with unrelated cookies, and a foreign origin is refused. | S |
| 2.8 | **Ran.** The same person can create, submit and approve evidence. | Require a different reviewer, with an audited exception for single-person organizations. | Self-approval returns 403. | S |
| 2.9 | **Ran.** Permission denials return 500 on several routes, and so do some malformed or inaccessible IDs. | Map known errors to 400, 403, 404 or 409 in one shared handler. | No expected user error returns 500. | M |
| 2.10 | **Read.** Cached data is not cleared on sign-out or organization switch. | Clear the query cache on both. | A test switches organization and sees no old records. | S |
| 2.11 | **Read.** Other gaps: the last owner can be demoted; accepting an invitation reactivates a suspended member; support approval ignores the named approver and expiry; the breached-password list has three words; SMTP has no TLS or login; MFA attempts are limited only by IP address. | Fix each with its own test. | Each has a passing test. | M |

---

## Phase 3: Correct compliance results

These produce wrong answers instead of errors, which is serious in a compliance product.

| # | Problem | Fix | Size |
|---|---|---|---|
| 3.1 | **Ran.** Evidence that expired in June 2025 displays as `CURRENT`, while the Expired filter does find it. Dates also shift by a day (1 June became 31 May 23:00 UTC). | Return database dates as plain `YYYY-MM-DD` text everywhere. Calculate expiry in one place. | M |
| 3.2 | **Ran.** Completed tasks still count as overdue, because the code looks for `DONE` and the real status is `COMPLETED`. **Read:** they can also trigger escalations. | Use shared status constants. | S |
| 3.3 | **Ran.** An approved assessment answer can be resubmitted, which removes its approval. | Allow submission only from draft or rejected. | S |
| 3.4 | **Ran.** Creating an audit test with an implementation ID returns 201 but saves nothing. The screen only says "Control ID". | Return 404 when no row is saved, and use a control picker. | S |
| 3.5 | **Read.** Scores count control mappings that were never approved, and the dashboard treats "no score" as 0%. | Count approved mappings only, and show "Not scored". Record a new formula version. | M |
| 3.6 | **Read.** Closing an audit checks open findings across the whole organization. | Check that audit's findings only. | S |
| 3.7 | **Read.** Assessments read live template questions, so editing a draft template changes existing assessments. | Read from the saved snapshot and add a publish step. | M |
| 3.8 | **Read.** Control retest dates are never moved forward, so retesting happens once. | Advance the date when a retest completes. | S |
| 3.9 | **Read.** Accepting one tracked policy change replaces the whole document. | Apply only that change, or replace the feature with whole-version review. | M |
| 3.10 | **Read.** Evidence review, policy publishing, task collaborators and recurring tasks save in several unprotected steps. | Wrap each in a transaction. Stop hiding version-history errors. | M |
| 3.11 | **Read.** PDF reports contain raw HTML source, and Excel exports are missing a required namespace. | Use maintained PDF and XLSX libraries. Test by opening the files. | M |

---

## Phase 4: Finish or hide unconnected features

For each row, choose **finish** or **hide**. Until then, remove it from menus, the landing page and the README.

| # | Feature | Current state | Recommendation |
|---|---|---|---|
| 4.1 | In-app notifications | **Ran.** A full workflow run produced no events and no notifications. | Finish first; reminders depend on it. |
| 4.2 | Email, Slack, Teams, SMS and webhook delivery | **Read.** The choices are shown but nothing sends. Weekly digest keys also repeat every month. | Finish email. Hide the rest. |
| 4.3 | Provider integrations | **Read.** Saved as `CONNECTED` without testing the connection, and sync is never called. | Finish one provider, such as GitHub. Hide the rest. |
| 4.4 | Automated checks | **Read.** Nothing schedules them, and evidence they create has no stored file. | Follow 4.3. |
| 4.5 | SSO and SCIM | **Read.** Helper code only. The SSO page shows the Integrations page. | Hide. |
| 4.6 | Security event ingest | **Read.** Nothing can create the token it needs. | Hide. |
| 4.7 | Creating an assessment | **Read.** The API works, but no screen uses it. | Finish; this is a core workflow. |
| 4.8 | Vendor assessments, training assignment, auditor access, audit team, audit log, retention | **Read.** API only, or missing key screens. | Finish the audit log, training and auditor access first. |

---

## Phase 5: Screens and usability

I opened 54 screens at desktop and at phone width, using test data on the real API. None crashed.

| # | Problem | Fix | Size |
|---|---|---|---|
| 5.1 | **Read.** About 20 working pages have no link to them, including Audits in the sidebar, CAPAs, calendar, profile, sessions, MFA, invite user, imports, exports and My compliance. | Add a user menu and sidebar entries, shown by permission. Add an Invite button on Users. | M |
| 5.2 | **Ran.** Saving settings failed with no visible message. Many buttons behave this way. | Add one shared success and error message for all saves. Disable buttons while saving. | M |
| 5.3 | **Read.** Users must paste internal IDs for owners, controls, reviewers, files and linked records. | Build one searchable record picker and use it everywhere. | L |
| 5.4 | **Ran.** Role dashboards show raw JSON. **Read:** so do Audit workspace, External auditor, Import and Platform health. | Replace with tables and summaries. | L |
| 5.5 | **Read.** Some buttons submit invented content, such as "No recurrence" for a CAPA review or a fixed risk acceptance reason. | Replace with forms. This text becomes audit evidence. | M |
| 5.6 | **Ran.** Eight screens scroll sideways on a phone. The worst are Assessment templates, Role dashboards, Task detail and CAPA detail. | Stack the forms and wrap the button rows. | S |
| 5.7 | **Ran.** At least 16 screens have fields without labels. The Request evidence form shows four boxes with no visible names. | Use one labelled field component. Add an automated accessibility check. | M |
| 5.8 | **Read.** Policy PDF and Word links point at the web address and carry no sign-in token. | Download through the signed-in client, as Reports does. | S |
| 5.9 | **Read.** Risks has no empty or loading message, and one unexpected response replaces the whole app with an error page. | Use the shared loading, empty and error component. Add an error boundary per page. | M |
| 5.10 | **Read.** Search is hidden on narrower screens, and the sidebar bell does nothing. | Add a search button, and link or remove the bell. | S |

---

## Phase 6: Prevent it happening again

| # | Problem | Fix | Size |
|---|---|---|---|
| 6.1 | **Ran.** 10 of 28 browser tests fail (5 tests, each on desktop and mobile). They expect older screen text or use the wrong response shape. | Update the tests, and add the missing empty states where the test is right. | S |
| 6.2 | The browser tests use fake API responses, so they missed CORS, upload size and SQL failures. | Add an end-to-end suite with real Postgres, Redis, API and worker. Cover the main workflow of every module. | L |
| 6.3 | Integration tests have never run here, because `.env.test` is missing. | Run them in CI with disposable containers. | M |
| 6.4 | Most source files are dense one-line code, which makes review and diffs hard. | Format everything in one separate commit, then enforce it. | S |
| 6.5 | The web app ships as one 980 KB script. | Load pages on demand. | S |
| 6.6 | The old Next.js/Supabase prototype is still at the root, and `netlify.toml` still deploys it. | Archive it on a branch, remove it, and update the deployment. | M |
| 6.7 | The README and task ledger claim more than the app does. | Correct them after phase 4. | S |

---

## Suggested order

1. **Quick unblockers:** 1.1, 1.7, 1.8, 1.9, 1.10 to 1.13 and 3.2. Small changes that repair the most screens.
2. **Safety net:** 6.1, then a small real-stack test from 6.2. Run 6.4 now, before larger edits.
3. **Rest of phase 1:** setup, uploads and sessions.
4. **Phase 2**, starting with 2.1 and 2.2 together, because both need the same role table.
5. **Phase 3**, then phases 4 and 5 module by module.

## Decisions needed from you

1. **Role table.** What may each of the ten roles see and change? This blocks 2.1 and 2.2.
2. **Finish or hide** each feature in phase 4.
3. **Old prototype.** Is the Netlify site still in use? If so, 6.6 needs a cutover plan.

## What was not checked

- Your Neon database's data or schema. I only ran the read-only connection check.
- Real virus scanning, email delivery and outside providers.
- Load, performance and backup restore.
- Every one of the 295 API routes. About 110 calls covered the main paths of each module.
