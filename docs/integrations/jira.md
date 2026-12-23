# Jira evidence collection

Use an API token for a dedicated account with browse-project access only to the configured project and issue-security levels. The generic adapter collects security-labelled issues and change tickets through bounded search pagination; it does not edit tickets. Fixture CI is not live verification. Validate revoked credentials, hidden issue-security records, missing project access, rate limits, cursor recovery and deduplication in a test project.
