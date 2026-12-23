# External-provider validation status

All automated provider checks currently use local deterministic fixtures. No fixture result is a claim of successful live-provider validation.

| Provider/system | Fixture coverage | Live status |
| --- | --- | --- |
| Entra ID, Google Workspace, Okta, Auth0 | SSO validation and negative identity cases | Unverified live |
| Entra ID, Google Workspace, Okta | Directory pages, permissions, MFA/account/group normalization | Unverified live |
| AWS, Azure, Google Cloud | Storage, encryption, logging, backups, network observations | Unverified live |
| GitHub, GitLab, Bitbucket, Jira, Azure DevOps | Repository/work-item/deployment evidence | Unverified live |
| Generic SIEM, EDR, vulnerability, ticketing, awareness ingest | Schema, scoped token, replay rejection, normalization | Local generic contract only |

Each integration runbook lists the exact provider permissions and a non-production validation procedure. Record tenant, date, operator, granted scopes, successful operations, negative cases, throttling/cursor behavior, credential rotation, and unresolved differences before changing a row to live-verified.
