# Microsoft Entra ID

Create a confidential application with redirect URI `https://<host>/auth/sso/entra/callback`. For OIDC request `openid profile email`; verify the tenant-specific issuer and application client ID. Directory collection uses application permissions `User.Read.All`, `UserAuthenticationMethod.Read.All`, `Group.Read.All` and `Directory.Read.All`; grant tenant admin consent. ComplyOS collects users, MFA registration, dormant/disabled/admin signals and group membership through paginated Microsoft Graph calls. Configure the tenant ID and client ID in the UI, then enter the client secret in the write-only credential field.

Live validation (not performed by fixture CI): sign in with assigned and unassigned accounts; revoke consent; remove each permission in turn; rotate the secret; force HTTP 429; resume a multi-page run from its stored cursor; and confirm duplicate observations are updated rather than inserted.
