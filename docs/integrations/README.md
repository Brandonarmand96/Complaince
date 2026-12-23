# Identity and directory integrations

ComplyOS supports OIDC or SAML sign-in for Microsoft Entra ID, Google Workspace, Okta and Auth0, plus directory collection for Entra ID and Google Workspace. Provider secrets are encrypted with AES-256-GCM, tenant scoped, write-only in the UI/API, and removed when a connection is disconnected. Credential changes and disconnects produce audit records.

SSO configuration must use exact HTTPS issuer, audience/entity ID, redirect/recipient URLs and verified signing keys. OIDC validates signature (at the token-verifier boundary), issuer, audience, expiry, issued-at, nonce and one-time state. SAML validates the signed response/assertion, issuer, audience, recipient, validity window and assertion replay ID. Account linking is explicit: an email match alone must never attach an external identity to an existing user.

SCIM bearer tokens are stored only as SHA-256 digests, carry explicit `Users.read`, `Users.write`, `Groups.read` and/or `Groups.write` scopes, and may be revoked or expired. Group-to-role mappings are capped by the mapping's permission ceiling; an external group cannot grant a permission outside that ceiling. List responses use SCIM `startIndex`/`count` semantics and cap pages at 200 resources.

Live-provider verification remains an operator step because CI uses deterministic local fixtures. Before enabling production SSO, exercise successful login, wrong issuer, wrong audience, wrong recipient/redirect, expired assertion/token, replayed state/nonce/assertion and signing-key rotation in a non-production tenant.
