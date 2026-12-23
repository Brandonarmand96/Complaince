# Generic security-system ingest contract

The supported generic sources are `siem`, `edr`, `vulnerabilities`, `ticketing` and `awareness`. No vendor-specific behavior is implied. Send `POST /api/v1/ingest/{source}` with a tenant/source-scoped bearer token and JSON:

```json
{
  "messageId": "stable-source-message-id",
  "eventType": "security.event",
  "occurredAt": "2026-01-01T00:00:00.000Z",
  "source": { "id": "source-id", "name": "Local fixture", "reference": "fixture://event" },
  "severity": "HIGH",
  "controlReferences": ["control.key"],
  "checkReferences": ["check.key"],
  "data": { "status": "OPEN" }
}
```

Tokens are stored as digests, scoped to one organization and one source type, and may expire or be revoked. The `(organization, source type, messageId)` replay key is unique. Invalid schemas, wrong-source/tenant tokens and replayed messages are rejected. Normalized records retain the raw payload, source reference, event time, severity and control/check references. Request bodies are capped by the API's 16 KB JSON limit.
