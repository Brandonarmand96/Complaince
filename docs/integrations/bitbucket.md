# Bitbucket Cloud evidence collection

Use a workspace access token limited to repository, pull-request, issue and deployment read permissions. The adapter collects branch restrictions, pull-request reviews, issues and deployment evidence without write access. Fixture CI covers revoked credentials, missing permissions, throttling and cursor recovery but is not live verification. Validate workspace membership, paginated repositories and reconnect/deduplication in a non-production workspace.
