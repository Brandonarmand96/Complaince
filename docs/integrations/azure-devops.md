# Azure DevOps evidence collection

Use a dedicated service principal or PAT limited to Code Read, Work Items Read, Build Read, Release Read and Environment Read for the configured project. The adapter collects branch policies, pull-request reviews, security work items and deployment approvals. Fixture CI is not live verification. Validate expired credentials, each missing scope, inaccessible repositories, continuation tokens, throttling, reconnect and deduplication in a non-production project.
