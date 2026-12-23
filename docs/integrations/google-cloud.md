# Google Cloud evidence collection

Use a dedicated service account with least-privilege viewer roles for Cloud Asset Inventory, Storage, KMS/encryption metadata, Logging, backup resources and Compute firewall rules. Limit access to the configured project or folder and rotate the service-account credential outside ComplyOS before updating its write-only secret.

The adapter collects storage exposure, encryption, logging, backups and network rules with asset self-links and collection timestamps. Fixture CI does not perform live-provider validation. Test disabled credentials, wrong project, each missing IAM permission, quota responses, page tokens, reconnect and deduplication in a non-production project.
