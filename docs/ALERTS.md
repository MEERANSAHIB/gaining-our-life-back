# Monitoring, Logging & Free-Tier Alerts (L12)

## Telemetry Stack (\$0 Tier)
- **Backend Logs:** `structlog` JSON logs on Render stdout with automatic `X-Request-ID` propagation and secret/PII redaction (`redact_sensitive_fields`).
- **Error Tracking:** Sentry Developer Plan (`\$0`, 5,000 errors/mo hard stop, `send_default_pii=False`) tagged by `APP_ENV` (`development` | `preview` | `production`).

## Free-Tier Monitoring Rule (Important for Neon 100 CU-hrs/mo)
- Point lightweight availability checks to `GET /health` (process-only `200`, **0 DB queries**).
- Do **not** configure sub-5-minute synthetic uptime pings against `/ready`, because `/ready` queries Neon (`SELECT 1`) and would prevent Neon's 5-minute auto-suspend from saving compute hours.
- Run `/ready` during deployment smoke tests and incident triage.

## Alert Triggers to Configure
1. **Error Spike:** >5 unhandled `5xx` errors within 5 minutes in Sentry (includes `request_id` tag).
2. **LLM Fallback Rate:** Repeated `llm_primary_failed_switching_fallback` log events or `503` responses.
3. **Database Health:** `/ready` returns `503` (`database: unreachable`) during deploy or manual check.
4. **Backup Failure:** GitHub Actions `Nightly Encrypted Neon Backup` workflow fails.
