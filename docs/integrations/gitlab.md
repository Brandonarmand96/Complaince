# GitLab evidence collection

Use a group access token or application credential restricted to `read_api`, with access only to the configured group. The current adapter reads protected-branch state, merge-request reviews, vulnerabilities, security-labelled issues and deployment approvals; it does not modify projects.

Fixture CI covers the operations implemented through T0800 but is not live verification. In a test group validate revoked/expired tokens, missing `read_api`, inaccessible subgroups, HTTP 429 behavior, pagination, and deployment approval visibility. GitLab normalization, reconnect coverage and the final live runbook continue in T0801–T0803.
