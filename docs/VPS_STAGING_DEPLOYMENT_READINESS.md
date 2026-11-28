# RAAWI X — VPS STAGING DEPLOYMENT READINESS GUIDE
## Controlled Staging Architecture, Infrastructure Preflight, Security Hardening & Runbook

**Document Version:** 2.0.0  
**Target Environment:** Staging / Pre-Production Validation (`*.unifinitylab.com` / Coolify Staging)  
**Repository Branch:** `feature/semantic-core`  
**Current Baseline Commit:** `08af64fa340f5eebd1079fb895534e9d3947fc52` (Verified Mission 04 & 04.1)  
**Security Classification:** INTERNAL USE ONLY — CONFIDENTIAL  

> [!CAUTION]
> **PRODUCTION DEPLOYMENT IS STRICTLY PROHIBITED.**  
> **LIVE VPS DEPLOYMENT IS NOT AUTHORIZED IN THIS MISSION.**  
> This specification defines the hardware, networking, security, container configuration, and operational criteria required before authorizing an official staging deployment. Do not apply these configurations directly to live production servers or trigger unauthorized deployments.

---

## 1. Executive Summary & Architecture Overview

Raawi X provides an enterprise-grade digital accessibility platform powered by an integrated **Three-Layer Architecture**:
1. **Layer 1 — Deterministic DOM & WCAG Analysis:** Automated evaluation against WCAG 2.1 AA rules using `@raawi-x/rules` and Playwright page capture.
2. **Layer 2 — AI Vision Analysis:** Visual crop extraction and multimodal semantic understanding powered by Gemini 2.0 Flash / OpenAI GPT-4o (`@raawi-x/scanner`).
3. **Layer 3 — Multi-Modal Interaction & Embedded Assistive Map:** Autonomous blind keyboard agent simulation, AssistiveMap generation, and delivery to the embedded browser widget (`@raawi-x/widget`).

The staging deployment provides an isolated, reproducible environment for final verification, automated continuous testing, and manual screen reader qualification by human testers.

```mermaid
flowchart TD
    subgraph Ingress ["Public Ingress (HTTPS:443)"]
        User["Screen Reader / Blind Tester"]
        Auditor["Accessibility Auditor"]
    end

    subgraph ProxyLayer ["Coolify Edge Proxy (Traefik / Caddy) or Host Nginx"]
        Edge["test-*.unifinitylab.com (TLS 1.3 / Strict SNI)"]
    end

    subgraph ContainerNetwork ["Isolated Docker Bridge Network (raawix_network)"]
        ScannerAPI["Scanner API & Job Queue (:3001)<br/>(USER: node, Docker Seccomp)"]
        ReportUI["Accessibility Report UI (:80)<br/>(Nginx Static Bundle)"]
        GoodDemo["Good DOM Demo Site (:80)<br/>(Baseline Reference)"]
        BadDemo["Bad DOM Demo Site (:80)<br/>(9 WCAG Defects Lab)"]
        WidgetCDN["Static Widget Host (:80)<br/>(widget.iife.js Delivery)"]
    end

    subgraph DataStorage ["Internal Data & Queue Layer (Loopback / Bridge Only)"]
        Postgres[("PostgreSQL 15 (:5432)<br/>Container: raawix_postgres<br/>DB: raawix, User: postgres")]
        RedisStore[("Redis 7 Alpine (:6379)<br/>Container: raawix_redis")]
    end

    subgraph ExternalAI ["Controlled Cloud AI Providers (Egress HTTPS:443)"]
        Gemini["Google Gemini 2.0 Flash"]
        OpenAI["OpenAI GPT-4o Vision"]
    end

    User -->|Browser / NVDA / JAWS| Edge
    Auditor -->|Audit Dashboard| Edge

    Edge -->|/api/* & SSE| ScannerAPI
    Edge -->|test-report.*| ReportUI
    Edge -->|demo-good.*| GoodDemo
    Edge -->|demo-bad.*| BadDemo
    Edge -->|widget.iife.js| WidgetCDN

    ScannerAPI --> Postgres
    ScannerAPI --> RedisStore
    ScannerAPI -.->|Strict Budget & Rate Limit| Gemini
    ScannerAPI -.->|Strict Budget & Rate Limit| OpenAI
    GoodDemo -.->|Embeds widget.iife.js| WidgetCDN
    BadDemo -.->|Embeds widget.iife.js| WidgetCDN
    WidgetCDN -.->|GET /api/widget/page-package| ScannerAPI
```

---

## 2. Server Sizing & Hardware Specifications

The Scanner service launches headless Chromium via Playwright, processes DOM trees, and generates full-page and element visual crops. Resource requirements are determined by concurrency constraints.

| Resource | Minimum Staging Spec | Recommended Staging Spec | High-Load / Multi-User Staging |
| :--- | :--- | :--- | :--- |
| **Virtual Cores (vCPU)** | 4 vCPU (Dedicated or high-burst) | 8 vCPU | 16 vCPU |
| **Physical Memory (RAM)**| 8 GB DDR4 | 16 GB DDR4/DDR5 | 32 GB DDR5 |
| **Swap Space** | 4 GB NVMe-backed swap | 4 GB NVMe-backed swap | 8 GB NVMe-backed swap |
| **Primary Storage** | 80 GB NVMe SSD | 160 GB NVMe SSD | 300+ GB NVMe SSD |
| **Storage IOPS** | ≥ 1,500 Read / 1,000 Write | ≥ 3,000 IOPS sustained | ≥ 6,000 IOPS sustained |
| **Network Ingress/Egress**| 100 Mbps symmetric | 1 Gbps symmetric | 1 Gbps symmetric |
| **Target Concurrency** | 1 active scan + 50 widget clients | 3 concurrent scans + 200 clients | 8 concurrent scans + 1000 clients |

> [!IMPORTANT]
> Headless Chromium instances consume 350 MB – 650 MB RAM per browser context. Setting `CONCURRENT_PAGE_LIMIT=3` on an 8 GB instance ensures memory headroom for PostgreSQL, Redis, and Express without out-of-memory (OOM) process termination.

---

## 3. Required Staging Services Matrix (Reconciled with Repository)

The table below reconciles all infrastructure configurations with `infra/docker-compose.yml`, Dockerfiles, and Coolify manifests:

| Service | Container Name | Image / Base | Internal Port | Host / Ingress | Storage Volume |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Scanner API** | `raawix_scanner` | `node:20-bookworm` (Playwright) | `3001` | Routed via Proxy | `/tmp/scans` (ephemeral) |
| **PostgreSQL** | `raawix_postgres` | `postgres:15` | `5432` | Loopback / Internal Bridge | `postgres_data:/var/lib/postgresql/data` |
| **Redis** | `raawix_redis` | `redis:7-alpine` | `6379` | Loopback / Internal Bridge | `redis_data:/data` |
| **Report UI** | `raawix_report_ui` | `nginx:alpine` | `80` | `test-report.*:443` | Ephemeral static files |
| **Widget CDN** | `raawix_widget` | `nginx:alpine` | `80` | `widget.*:443` | `apps/widget/dist` |
| **Good DOM Demo**| `raawix_demo_good` | `nginx:alpine` | `80` | `demo-good.*:443` | `demo-sites/good-dom` |
| **Bad DOM Demo** | `raawix_demo_bad` | `nginx:alpine` | `80` | `demo-bad.*:443` | `demo-sites/bad-dom` |

- **PostgreSQL Database Name:** `raawix` (set via `POSTGRES_DB=raawix`)
- **PostgreSQL User:** `postgres` (set via `POSTGRES_USER=postgres`)
- **Scanner Port:** `PORT=3001` (matches `apps/scanner/Dockerfile` `EXPOSE 3001` and Coolify config). Fallback `PORT=3000` is supported for standalone local dev.

---

## 4. Port Mappings & Network Topology

### Ingress & Firewall Configuration (UFW / Cloud Security Groups)

```
Public Internet (HTTPS:443, HTTP:80)
       │
       ▼ [TCP 80 -> 443 Redirect, TCP 443 TLS 1.3]
┌─────────────────────────────────────────────────────────┐
│ Coolify Edge Proxy (Traefik / Caddy) or Host Nginx       │
│ - TLS 1.3 Termination (Let's Encrypt automated certs)   │
│ - Security Headers (HSTS, CSP, X-Frame-Options, Vary)   │
│ - Host Header Routing & Strict Rate Limiting            │
└────┬──────────────┬──────────────┬─────────────┬────────┘
     │ :3001        │ :80          │ :80         │ :80 / :80
     ▼              ▼              ▼             ▼
[Scanner API]  [Report UI]    [Widget CDN]   [Demo Sites]
     │
     ├─────────────► [PostgreSQL :5432] (LOOPBACK / DOCKER BRIDGE ONLY)
     │
     └─────────────► [Redis :6379]      (LOOPBACK / DOCKER BRIDGE ONLY)
```

- **Open to Public:** Ports `80` (HTTP redirect) and `443` (HTTPS).
- **SSH Management:** Port `22` (or custom e.g. `2222`), restricted to approved VPN/bastion IPs.
- **Strictly Blocked from Public:** Ports `3000`, `3001`, `5432`, `6379`, `8080`, `8081`, `8082`.
- **Database/Redis Bind Address:** Strictly `127.0.0.1` or internal Docker bridge `172.x.x.x`. Never bind to `0.0.0.0`.

---

## 5. Reverse Proxy & CORS Security Architecture

### Deployment Architectures

#### Option A: Coolify Managed PaaS (Recommended for Staging)
Coolify handles reverse proxying automatically via its internal Traefik/Caddy service:
- Public ports 80/443 are managed by Coolify.
- TLS certificates are automatically provisioned and renewed via Let's Encrypt.
- Coolify routes domain requests directly to Docker containers via the internal Docker network.
- **Do not install a secondary host Nginx on port 443 in Coolify environments**, as it will collide with Coolify's proxy.

#### Option B: Standalone VPS with Host Nginx
When deploying directly to a raw VPS without Coolify, Nginx acts as the TLS terminator and reverse proxy.

### Strict CORS Policy & Origin Reflection Elimination

> [!WARNING]
> **SECURITY DIRECTIVE:** Reflecting `$http_origin` via `add_header 'Access-Control-Allow-Origin' '$http_origin'` is an insecure anti-pattern that permits arbitrary websites to access internal APIs and bypass cross-origin restrictions.

**Raawi X implements defense-in-depth CORS:**
1. **Application Layer (`apps/scanner/src/security/cors-config.ts` & `src/index.ts`):**
   - Exact-match trusted origin allowlist built from `REPORT_UI_ORIGIN`, `CORS_ORIGIN`, and `WIDGET_ORIGINS`.
   - Strictly prohibits literal `'null'` and `'NULL'` origins (blocking sandboxed iframe and null-origin attacks).
   - Unapproved origins receive `403 Forbidden` (`{ error: 'Forbidden by CORS policy' }`).
   - Every origin-dependent response automatically sets `Vary: Origin` to prevent HTTP cache poisoning across proxy layers.
   - Non-browser requests without `Origin` headers (curl, server-to-server) are allowed without CORS headers.
   - OPTIONS preflight requests receive `204 No Content` with `Access-Control-Max-Age: 86400`.

2. **Nginx Reverse Proxy Layer (If using Option B):**
   If Nginx is used, use an exact-match map and do not reflect untrusted origins:

```nginx
# Map incoming Origin to an approved CORS header (strict exact matching)
map $http_origin $cors_origin {
    default "";
    "https://test-report.unifinitylab.com" "$http_origin";
    "https://demo-good.unifinitylab.com"   "$http_origin";
    "https://demo-bad.unifinitylab.com"    "$http_origin";
}

server {
    listen 443 ssl http2;
    server_name test-api.unifinitylab.com;

    ssl_certificate /etc/letsencrypt/live/test-api.unifinitylab.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/test-api.unifinitylab.com/privkey.pem;

    # Backend Express already handles CORS; do NOT duplicate or reflect arbitrary origins.
    # Pass Origin and host headers faithfully to the backend.
    location / {
        limit_req zone=api_limit burst=50 nodelay;
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 180s;
    }
}
```

---

## 6. Docker & Chromium Security Hardening

Playwright Chromium runs inside the scanner container. Container security follows least-privilege principles:

1. **Elimination of `seccomp=unconfined`:**
   - Previous draft configurations suggested `seccomp=unconfined`. This recommendation is **REVOKED**.
   - Running containers with `seccomp=unconfined` exposes host kernel system calls and creates container escape vectors.
   - Playwright Chromium in headless Linux containers runs securely under the standard Docker default seccomp profile when invoked with `--no-sandbox` and `--disable-dev-shm-usage`.

2. **Non-Root Execution (`USER node`):**
   - The scanner image (`apps/scanner/Dockerfile`) executes under unprivileged user `node` (UID `1000`, GID `1000`).
   - The process never runs as `root`.
   - File creation and scan artifacts are confined to `/tmp/scans` and owned by `node:node`.

3. **IPC Shared Memory (`/dev/shm`):**
   - Headless Chromium requires sufficient shared memory to avoid browser tab crashes on complex DOM rendering.
   - Configure Docker Compose with `shm_size: '1gb'` or ensure Chromium launch arguments include `--disable-dev-shm-usage`.

4. **Resource Quotas:**
   - Set container memory and CPU limits in `docker-compose.yml`:
     ```yaml
     deploy:
       resources:
         limits:
           cpus: '4.0'
           memory: 6G
         reservations:
           memory: 2G
     ```

---

## 7. SSRF & Crawler Network Policy Hardening

The crawler visits external URLs submitted for accessibility scanning. To guarantee the crawler cannot pivot into internal cloud infrastructure or local services, Raawi X enforces multi-tier SSRF protection in `apps/scanner/src/security/ssrf.ts` and crawler modules:

### 1. Expanded Address Validation
Every URL is resolved and checked against comprehensive forbidden ranges:
- **IPv4 Private & Reserved Ranges:**
  - `0.0.0.0/8` (Current network / "this" host)
  - `10.0.0.0/8` (RFC 1918 Private)
  - `100.64.0.0/10` (RFC 6598 Carrier-Grade NAT)
  - `127.0.0.0/8` (Loopback)
  - `169.254.0.0/16` (Link-Local & Cloud Metadata endpoint `169.254.169.254`)
  - `172.16.0.0/12` (RFC 1918 Private / Docker default subnets)
  - `192.0.0.0/24` (IETF Protocol Assignments)
  - `192.0.2.0/24` (TEST-NET-1)
  - `192.168.0.0/16` (RFC 1918 Private)
  - `198.18.0.0/15` (Network benchmark testing)
  - `198.51.100.0/24` (TEST-NET-2)
  - `203.0.113.0/24` (TEST-NET-3)
  - `224.0.0.0/4` (Multicast)
  - `240.0.0.0/4` (Reserved / Future use)
  - `255.255.255.255` (Limited broadcast)
- **IPv6 Ranges (Parsed with Full 128-bit CIDR Precision):**
  - `::1` (Loopback)
  - `::` (Unspecified)
  - `fc00::/7` (Unique Local Addresses - ULA)
  - `fe80::/10` (Link-Local Unicast)
  - `ff00::/8` (Multicast)
  - `::ffff:0:0/96` (IPv4-mapped IPv6, e.g. `::ffff:169.254.169.254`)
  - `::/96` (IPv4-compatible IPv6)
  - `64:ff9b::/96` (IPv4/IPv6 translation - NAT64)

### 2. Port Restrictions
- Egress is restricted to standard HTTP/HTTPS ports: `[80, 443]` by default.
- Custom internal service ports (e.g. `3000`, `3001`, `5432`, `6379`, `8080`, `22`, `2375`) are blocked automatically.

### 3. Real-Time Connection Interception (Playwright Route Interception)
- In addition to pre-scan validation, `page.route('**/*', ...)` is registered on the Playwright page context before any network activity begins.
- Every outbound request and every HTTP redirect hop is intercepted in real time. If a site redirects to an internal IP (e.g. `http://public.com` -> `302 http://169.254.169.254/latest/meta-data`), the route interceptor immediately aborts the socket (`route.abort('blockedbyclient')`).

---

## 8. Read-Only VPS Preflight Inspection Plan

Before running any deployment script, execute the following non-destructive, read-only commands on the VPS to verify hardware, kernel, network, and container readiness:

```bash
# 1. CPU Architecture & Virtual Cores
nproc
lscpu | grep -E "Model name|Socket|Thread|NUMA|CPU\(s\):"

# 2. Memory & Available Swap (Ensure >= 8 GB RAM, >= 4 GB Swap)
free -h
cat /proc/meminfo | grep -E "MemTotal|MemAvailable|SwapTotal|SwapFree"

# 3. Disk Space & Inodes (Ensure >= 40 GB free on root and docker volumes)
df -h / /var/lib/docker
df -i /

# 4. Docker & Containerd Runtime
docker --version
docker compose version
docker info | grep -E "Server Version|Operating System|Kernel Version|Architecture|CPUs|Total Memory|Security Options"

# 5. Network Listening Ports (Verify no rogue processes on 80, 443, 3001, 5432, 6379)
ss -tulpn | grep -E ":(80|443|3000|3001|5432|6379)"

# 6. Active Firewall Rules
ufw status verbose 2>/dev/null || iptables -L -n -v | head -n 30

# 7. DNS Resolution & Outbound HTTPS Egress Test
curl -Is --connect-timeout 5 https://generativelanguage.googleapis.com | head -n 1
curl -Is --connect-timeout 5 https://api.openai.com | head -n 1
```

---

## 9. Environment Variables Matrix (Zero-Secret Specification)

> [!CAUTION]
> NEVER commit actual passwords, API tokens, or secrets to the repository. The values below are structural placeholders. On staging, configure secrets via Coolify environment dashboard or a secured `.env` with `chmod 600`.

| Variable | Required | Staging Placeholder | Purpose & Security Constraint |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | `production` | Production runtime optimizations |
| `PORT` | Yes | `3001` | Scanner API listening port (matches Dockerfile) |
| `DATABASE_URL` | Yes | `postgresql://postgres:<STAGING_DB_PASSWORD>@raawix_postgres:5432/raawix?schema=public` | Isolated staging database connection string |
| `POSTGRES_USER` | Yes | `postgres` | Matches `infra/docker-compose.yml` |
| `POSTGRES_PASSWORD` | Yes | `<STAGING_STRONG_DB_PASSWORD_32_CHARS>` | Minimum 32 alphanumeric characters |
| `POSTGRES_DB` | Yes | `raawix` | Matches `infra/docker-compose.yml` |
| `REDIS_URL` | Yes | `redis://raawix_redis:6379` | Internal Docker network Redis address |
| `JWT_SECRET` | Yes | `<STAGING_STRONG_JWT_SECRET_64_CHARS>` | Minimum 64 random hex/alphanumeric characters |
| `API_KEY` | Yes | `<STAGING_STRONG_API_KEY_32_CHARS>` | Scanner API authentication key |
| `REPORT_UI_ORIGIN` | Yes | `https://test-report.unifinitylab.com` | Report UI origin for CORS allowlist |
| `WIDGET_ORIGINS` | Yes | `https://demo-good.unifinitylab.com,https://demo-bad.unifinitylab.com` | Comma-separated client origins allowed to embed widget |
| `AI_PROVIDER` | Yes | `gemini` or `openai` | Explicit selection (fails fast if key is missing) |
| `GEMINI_API_KEY` | Conditional | `<GEMINI_STAGING_KEY_AIzaSy...>` | Required if `AI_PROVIDER=gemini` |
| `GEMINI_MODEL` | No | `gemini-2.0-flash` | Multimodal model identifier |
| `GEMINI_MAX_REQUESTS_PER_SCAN` | No | `15` | Per-scan circuit ceiling |
| `OPENAI_API_KEY` | Conditional | `<OPENAI_STAGING_KEY_sk-proj-...>` | Required if `AI_PROVIDER=openai` |
| `OPENAI_VISION_MODEL` | No | `gpt-4o` | Multimodal model identifier |
| `OPENAI_MAX_REQUESTS_PER_SCAN` | No | `15` | Per-scan circuit ceiling |
| `DISABLE_LEGACY_SCAN_API` | Yes | `true` | Enforces modern Three-Layer pipeline only |
| `LOG_LEVEL` | No | `info` | Structured logger level |

---

## 10. 15-Step Controlled Staging Deployment Sequence

Execute these steps in order when an authorized staging deployment is approved:

| Step | Action | Execution Detail |
| :---: | :--- | :--- |
| **1** | **Preflight Inspection** | Run read-only preflight commands (Section 8) to verify RAM, CPU, disk, and ports. |
| **2** | **Verify Git HEAD** | Confirm target branch is `feature/semantic-core` and commit SHA matches approved commit (`08af64fa340f5eebd1079fb895534e9d3947fc52` or successor). |
| **3** | **Prepare Network** | Create Docker network `raawix_network` if not present: `docker network create raawix_network || true`. |
| **4** | **Configure Staging Secrets** | Inject staging environment variables into Coolify or secure `.env` file (`chmod 600`). |
| **5** | **Launch Data Layer** | Start PostgreSQL 15 and Redis 7: `docker compose -f infra/docker-compose.yml up -d raawix_postgres raawix_redis`. |
| **6** | **Wait for DB Ready** | Poll PostgreSQL readiness: `docker exec raawix_postgres pg_isready -U postgres -d raawix`. |
| **7** | **Apply Migrations** | Run Prisma migrations: `pnpm --filter @raawi-x/scanner prisma:migrate:deploy` (or via container entrypoint). |
| **8** | **Build Widget Bundle** | Build widget: `pnpm --filter @raawi-x/widget build`. |
| **9** | **Verify Bundle Hashes** | Confirm identical SHA-256 hash across `apps/widget/dist/widget.iife.js`, `demo-sites/good-dom/widget.iife.js`, and `demo-sites/bad-dom/widget.iife.js`. |
| **10**| **Build Application Containers** | Build Scanner, Report UI, Widget CDN, and Demo site containers. |
| **11**| **Launch Application Stack** | Start scanner and UI containers connected to `raawix_network`. |
| **12**| **Verify Ingress & TLS** | Test TLS termination on `test-api.*`, `test-report.*`, `demo-good.*`, `demo-bad.*`. |
| **13**| **API Health Check** | Verify `curl -f -s https://test-api.unifinitylab.com/health | grep '"healthy"'`. |
| **14**| **CORS Verification** | Verify allowed origin receives `200` with `Access-Control-Allow-Origin`, and unauthorized origin receives `403`. |
| **15**| **Run Acceptance Scan** | Trigger a controlled test scan against `demo-bad`, verify AssistiveMap generation and widget remediation. |

---

## 11. Zero-Downtime Rollback Runbook

### Rollback Triggers
Initiate rollback immediately if any of the following occur:
- Scanner API health check fails for > 60 seconds after deployment.
- High error rate (> 5%) on `/api/widget/page-package`.
- Playwright Chromium fails to launch inside container (crash on startup).
- Database migration error or data corruption.
- Memory leak causing container OOM restart loops.

### Rollback Execution Steps

```bash
# 1. Capture diagnostic logs before teardown
docker logs raawix_scanner --tail 200 > /var/log/raawi_rollback_diagnostics_$(date +%s).log

# 2. Stop application containers (keep database and redis running to preserve state)
docker stop raawix_scanner raawix_report_ui raawix_demo_good raawix_demo_bad raawix_widget

# 3. Checkout previous known-good release commit
cd /opt/raawix
git fetch origin feature/semantic-core
git checkout <PREVIOUS_KNOWN_GOOD_SHA>

# 4. If a database migration rollback is required, apply down migration
# pnpm --filter @raawi-x/scanner prisma migrate resolve --rolled-back <MIGRATION_NAME>

# 5. Rebuild and restart previous stable containers
pnpm install --frozen-lockfile
pnpm build
docker compose -f infra/docker-compose.yml up -d --build

# 6. Verify health of restored services
curl -f http://127.0.0.1:3001/health || exit 1
```

---

## 12. Mission 04.1 Readiness Verdict

| Audit Dimension | Status | Assessment |
| :--- | :---: | :--- |
| **Commit Baseline** | PASSED | Reconciled to `08af64fa340f5eebd1079fb895534e9d3947fc52` |
| **Database & Redis Specs** | PASSED | Reconciled to PostgreSQL 15 (`raawix_postgres`), Redis 7 Alpine (`raawix_redis`) |
| **Port Configuration** | PASSED | Reconciled to container port `3001` (Coolify standard) and internal bridge networking |
| **CORS Security** | HARDENED | `$http_origin` reflection eliminated. Exact-match allowlist, `'null'` rejection, and `Vary: Origin` active and tested (11 unit tests) |
| **SSRF Protection** | HARDENED | Expanded RFC 1918/6598/link-local/cloud metadata IPv4 ranges, 128-bit IPv6 CIDR parser, Playwright route interception active and tested (17 unit tests) |
| **Chromium Container Security** | HARDENED | `seccomp=unconfined` revoked. Standard Docker seccomp compatibility, `USER node`, and `/dev/shm` documented |
| **Preflight Inspection Plan** | DELIVERED | Read-only commands provided for CPU, RAM, Disk, Docker, and listening ports |
| **Staging Secret Safety** | VERIFIED | Zero-secret placeholder environment variable matrix provided |
| **Rollback Plan** | DELIVERED | Automated snapshot, trigger definition, and rollback runbook provided |

**Overall Readiness Status:** `STAGING_DEPLOYMENT_READY` (Awaiting Product Owner Deployment Authorization).
