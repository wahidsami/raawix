# syntax=docker/dockerfile:1
# NOTE: Secrets and API keys (OPENAI_API_KEY, GEMINI_API_KEY, DATABASE_URL, JWT_SECRET)
# must NEVER be supplied as build arguments (ARG). They are strictly runtime configuration.
FROM node:20-bookworm-slim AS build

# Cache apt metadata/packages between builds (BuildKit)
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates fonts-noto-core postgresql-client \
    && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages
COPY apps/agent-runtime ./apps/agent-runtime
COPY apps/scanner ./apps/scanner
COPY RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql RAAWI_DEMO_LAB_STAGING_PROVISION.sql RAAWI_DEMO_LAB_STAGING_VERIFY.sql ./apps/scanner/sql/

# Ensure devDependencies are installed for build (override Coolify build-time NODE_ENV=production)
ENV NODE_ENV=development

# Cache pnpm store between builds on the same host (BuildKit)
RUN --mount=type=cache,id=pnpm-raawix-scanner,target=/pnpm-store \
    pnpm config set store-dir /pnpm-store \
    && pnpm install --frozen-lockfile
RUN pnpm --filter @raawi-x/scanner db:generate
RUN pnpm --filter @raawi-x/semantic-engine build
RUN pnpm --filter @raawi-x/agent-runtime type-check
RUN pnpm --filter @raawi-x/agent-runtime build
RUN pnpm --filter @raawi-x/scanner... build

WORKDIR /app/apps/scanner

# Install Playwright dependencies and the Chromium browser
RUN npx playwright install --with-deps chromium

EXPOSE 3001

# Prefer IPv4 when both A and AAAA exist (common Docker/VPS IPv6 egress issues)
ENV NODE_OPTIONS=--dns-result-order=ipv4first

# Safety-ordered deployment sequence:
# 1. Environment & Database Identity Pre-Check Guard (if provisioning enabled, machine-checks DB name/host/preflight)
# 2. Corrupted migration resolution & Prisma migrations deployment
# 3. Controlled Atomic Provisioning & 12-point Anomaly Verification (if provisioning enabled)
# 4. Scanner API Server Start
CMD ["sh", "-c", "node scripts/staging-demo-lab-runner.mjs --pre-check && (npx prisma migrate resolve --applied 20250205000000_add_agent_finding_and_page_agent_path || true) && pnpm db:migrate:deploy && node scripts/staging-demo-lab-runner.mjs --provision && node dist/index.js"]
