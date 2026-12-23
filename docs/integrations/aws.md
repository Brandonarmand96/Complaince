# AWS evidence collection

Use a dedicated cross-account role and external ID. Grant read-only access for S3 public-access configuration, KMS and service encryption settings, CloudTrail/configuration logging, AWS Backup status, and EC2 security groups. Prefer managed audit/read-only policies narrowed with a customer policy to the accounts and regions in scope; no write action is required.

ComplyOS records storage exposure, encryption, logging, backups and security-group observations with the AWS ARN/raw source reference and collection time. Live validation is not performed by fixture CI. In a non-production account, test invalid external ID, expired STS credentials, each missing permission, throttling, region pagination, reconnect from the stored cursor and deduplication.
