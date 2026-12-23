# Microsoft Azure evidence collection

Register a tenant application and grant Reader plus the narrow monitoring/security read permissions needed for Storage Accounts, encryption configuration, diagnostic settings, Recovery Services/Backup and network security groups. Scope the service principal to the configured subscription or smaller resource groups.

The adapter collects storage exposure, encryption, logging, backups and network rules through Azure Resource Manager pagination. Fixture CI does not constitute live verification. Validate an expired secret, wrong tenant/subscription, each missing role action, HTTP 429, continuation links, reconnect and deduplication in a non-production subscription.
