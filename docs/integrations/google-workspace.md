# Google Workspace

Create a service account with domain-wide delegation. Configure customer ID, service-account email and delegated administrator email. Authorize Admin SDK scopes `admin.directory.user.readonly`, `admin.directory.group.readonly`, `admin.directory.group.member.readonly` and `admin.directory.user.security`. For OIDC sign-in use `openid profile email`, the exact authorized redirect URI and Google's published issuer/signing keys.

ComplyOS collects users, two-step-verification enrollment, suspended/admin signals and groups through bounded page tokens and a persisted checkpoint. Live validation (not performed by fixture CI): revoke delegation; omit one scope at a time; suspend the delegated admin; rotate the key; force quota responses; resume a multi-page run; and verify reconnect does not duplicate observations.
