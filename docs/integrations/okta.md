# Okta SSO

Create an OIDC web application, use the exact HTTPS Okta authorization-server issuer, add the ComplyOS callback URL, and request `openid profile email`. Assign only intended users/groups. Enter the client secret once in the write-only field. In a non-production tenant validate assignment denial, wrong issuer/audience, expired tokens, state/nonce replay, key rotation and logout. These live behaviors are not asserted by fixture CI.

Directory evidence requires an API service token with read-only access to users, factors and groups. The adapter collects users, MFA enrollment, dormant/admin account signals and group membership. Live validation (not performed in fixture CI) must cover a revoked token, missing factor/group permissions, HTTP 429 handling, pagination, reconnect from a stored cursor and observation deduplication.
