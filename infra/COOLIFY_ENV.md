# Coolify Environment Contract

All backend environment variables below are runtime-only configuration.
DO NOT enable "Available at Buildtime" / build arguments in Coolify for any secret or API key (especially `GEMINI_TTS_API_KEY`, `RESEND_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `DATABASE_URL`, `JWT_SECRET`, `API_KEY`).
BuildKit will emit SecretsUsedInArgOrEnv warnings if secrets are supplied as build arguments, and secrets would be persisted into image layers.

Set these in Coolify for production scanner deployment:

- `NODE_ENV=production`
- `PORT=3001`
- `DATABASE_URL=postgresql://...`
- `JWT_SECRET=<strong-random-secret>`
- `JWT_EXPIRES_IN=7d`
- `API_KEY=<strong-random-api-key>`
- `REPORT_UI_ORIGIN=https://<your-report-ui-domain>`
- `ALLOW_LOCALHOST=false`
- `ALLOWED_PORTS=80,443`
- `OUTPUT_DIR=./output`
- `AUDIT_LOG_DIR=./logs`

Optional:

- `OPENAI_ENABLED`, `OPENAI_API_KEY`, `OPENAI_MODEL`
- `GEMINI_ENABLED`, `GEMINI_API_KEY`
- `GEMINI_TTS_API_KEY`, `GEMINI_TTS_MODEL` (default `gemini-3.8-flash-lite-tts`), `GEMINI_TTS_VOICE` (default `Kore`), `GEMINI_TTS_TIMEOUT_MS` (server-side only for widget TTS)
- `AGENT_ENABLED`, `AGENT_PROBES_ENABLED`
- `RAAWI_AGENT_ENABLED` (`true` to expose Raawi agent mode in the UI, `false` to keep rollout limited to classic mode)
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (for user welcome and password-reset emails)
