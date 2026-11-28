# RAAWI X — VPS STAGING DEPLOYMENT READINESS GUIDE
## Controlled Staging Architecture, Infrastructure Specifications & Runbook

**Document Version:** 1.0.0  
**Target Environment:** Staging / Pre-Production Validation (`*.unifinitylab.com`)  
**Repository Branch:** `feature/semantic-core`  
**Current Baseline Commit:** `6ad18d6`  
**Security Classification:** INTERNAL USE ONLY — CONFIDENTIAL  

> [!CAUTION]
> **PRODUCTION DEPLOYMENT IS STRICTLY PROHIBITED.**  
> **LIVE VPS DEPLOYMENT IS NOT AUTHORIZED IN MISSION 04.**  
> This specification defines the hardware, networking, security, and operational criteria required before authorizing an official staging deployment. Do not apply these configurations directly to live production servers or trigger unauthorized deployments.

---

## 1. Executive Summary & Architecture Overview

Raawi X provides an enterprise-grade digital accessibility platform powered by a **Three-Layer Architecture**:
1. **Layer 1 — Deterministic DOM & WCAG Analysis:** Automated evaluation against WCAG 2.1 AA rules using `@raawi-x/rules`.
2. **Layer 2 — AI Vision Analysis:** Visual crop extraction and multimodal semantic understanding powered by Gemini 2.0 / OpenAI GPT-4o (`@raawi-x/scanner`).
3. **Layer 3 — Multi-Modal Interaction & Embedded Assistive Map:** Autonomous blind keyboard agent simulation, AssistiveMap generation, and delivery to the embedded browser widget (`@raawi-x/widget`).

The staging deployment aims to host an isolated, reproducible instance of the entire ecosystem for final verification, automated continuous testing, and manual screen reader qualification by human testers.

```mermaid
flowchart TD
    subgraph Internet ["Public Ingress (HTTPS:443)"]
        User["User / Screen Reader / Tester"]
        Admin["Accessibility Auditor"]
    end

    subgraph ReverseProxy ["Reverse Proxy & SSL Termination (Nginx / Caddy)"]
        Edge["test-*.unifinitylab.com"]
    end

    subgraph CoreServices ["Staging Application Services"]
        ScannerAPI["Scanner API & Job Queue (:3000)"]
        ReportUI["Accessibility Report UI (:3001)"]
        GoodDemo["Good DOM Demo Site (:8081)"]
        BadDemo["Bad DOM Demo Site (:8082)"]
        WidgetCDN["Static Widget Host (:8080)"]
    end

    subgraph DataStorage ["Data & Cache Layer"]
        Postgres[("PostgreSQL 15+ (:5432)")]
        RedisStore[("Redis 6+ (:6379)")]
    end

    subgraph ExternalAI ["Controlled Cloud AI Providers"]
        Gemini["Google Gemini 2.0 Flash"]
        OpenAI["OpenAI GPT-4o / Vision"]
    end

    User -->|Browser / AT Navigation| Edge
    Admin -->|Audits & Scan Tracing| Edge

    Edge -->|/api/*| ScannerAPI
    Edge -->|/report/*| ReportUI
    Edge -->|demo-good.*| GoodDemo
    Edge -->|demo-bad.*| BadDemo
    Edge -->|widget.iife.js| WidgetCDN

    ScannerAPI --> Postgres
    ScannerAPI --> RedisStore
    ScannerAPI -.->|Strict Budget & Rate Limit| Gemini
    ScannerAPI -.->|Strict Budget & Rate Limit| OpenAI
    GoodDemo -.->|Embeds| WidgetCDN
    BadDemo -.->|Embeds| WidgetCDN
    WidgetCDN -.->|GET /api/widget/page-package| ScannerAPI
```

---

## 2. Server Sizing & Hardware Specifications

The Scanner service launches headless Chromium via Playwright, processes DOM trees, and generates full-page and element screenshots. Resource requirements are determined by concurrency constraints.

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
> Headless Chromium instances typically consume 350 MB – 650 MB RAM per browser context. Setting `CONCURRENT_PAGE_LIMIT=3` on an 8 GB instance ensures memory headroom for PostgreSQL and Redis without out-of-memory (OOM) process termination.

---

## 3. Required Staging Services Matrix

| Service | Runtime / Engine | Default Port | Internal URL | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Scanner API** | Node.js 20+ (Express / TypeScript) | `3000` | `http://127.0.0.1:3000` | Scan execution, WCAG evaluation, AssistiveMap generation, widget package API |
| **PostgreSQL** | PostgreSQL 15.4+ Alpine | `5432` | `postgres://raawi_staging:...@127.0.0.1:5432/raawix_staging` | Persistence of scan runs, findings, page versions, and AssistiveMaps |
| **Redis** | Redis 6.2+ / 7.0+ Alpine | `6379` | `redis://127.0.0.1:6379/1` | Job queue coordination, BullMQ scan jobs, distributed lock management |
| **Report UI** | Node.js 20+ / Next.js / Static | `3001` | `http://127.0.0.1:3001` | Scan management dashboard, WCAG drilldown, Excel/PDF exports |
| **Widget CDN** | Nginx Static Server | `8080` | `http://127.0.0.1:8080` | High-performance delivery of `widget.iife.js` and CSS assets |
| **Good DOM Demo**| Nginx Static Server | `8081` | `http://127.0.0.1:8081` | Controlled baseline site representing accessible best practices |
| **Bad DOM Demo** | Nginx Static Server | `8082` | `http://127.0.0.1:8082` | Controlled lab site featuring 9 documented intentional WCAG defects |

---

## 4. Port Mappings & Network Topology

### Ingress & Firewall Configuration (UFW / Cloud Security Groups)

```
Public Traffic (Internet)
       │
       ▼ [TCP 80, 443]
┌─────────────────────────────────────────────────────────┐
│ Host Reverse Proxy (Nginx / Caddy)                      │
│ - TLS 1.3 Termination (Let's Encrypt / Certbot)         │
│ - Security Headers (HSTS, CSP, X-Frame-Options)         │
│ - Host Header Routing & Rate Limiting                   │
└────┬──────────────┬──────────────┬─────────────┬────────┘
     │ :3000        │ :3001        │ :8080       │ :8081 / :8082
     ▼              ▼              ▼             ▼
[Scanner API]  [Report UI]    [Widget CDN]   [Demo Sites]
     │
     ├─────────────► [PostgreSQL :5432] (LOOPBACK ONLY)
     │
     └─────────────► [Redis :6379]      (LOOPBACK ONLY)
```

- **Open to Public:** Ports `80` (HTTP redirect) and `443` (HTTPS).
- **SSH Management:** Port `22` (or custom e.g. `2222`), restricted to approved VPN/bastion IPs.
- **Strictly Blocked from Public:** Ports `3000`, `3001`, `5432`, `6379`, `8080`, `8081`, `8082`.
- **Database/Redis Bind Address:** Must bind strictly to `127.0.0.1` or internal Docker bridge `172.x.x.x`. Never listen on `0.0.0.0`.

---

## 5. Domain, Routing & SSL Configuration

| Subdomain | Target Upstream | SSL Protocol | Description |
| :--- | :--- | :--- | :--- |
| `test-api.unifinitylab.com` | `http://127.0.0.1:3000` | TLS 1.3 / Strict SNI | REST & SSE API for scans and widget page packages |
| `test-report.unifinitylab.com` | `http://127.0.0.1:3001` | TLS 1.3 / Strict SNI | Accessibility Auditor Report Interface |
| `demo-good.unifinitylab.com` | `http://127.0.0.1:8081` | TLS 1.3 / Strict SNI | Page A — Good DOM Accessible Baseline Demo |
| `demo-bad.unifinitylab.com` | `http://127.0.0.1:8082` | TLS 1.3 / Strict SNI | Page B — Bad DOM Documented Defects Lab |
| `widget.unifinitylab.com` | `http://127.0.0.1:8080` | TLS 1.3 / Strict SNI | Public CDN distributing `widget.iife.js` |

### Recommended Nginx Ingress Template

```nginx
# Security Rate Limiting
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=30r/s;
limit_req_zone $binary_remote_addr zone=widget_limit:10m rate=100r/s;

# Scanner API
server {
    listen 443 ssl http2;
    server_name test-api.unifinitylab.com;

    ssl_certificate /etc/letsencrypt/live/test-api.unifinitylab.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/test-api.unifinitylab.com/privkey.pem;

    # CORS Headers for Staging Widget Integration
    add_header 'Access-Control-Allow-Origin' '$http_origin' always;
    add_header 'Access-Control-Allow-Methods' 'GET, POST, OPTIONS' always;
    add_header 'Access-Control-Allow-Headers' 'DNT,User-Agent,X-Requested-With,If-Modified-Since,Cache-Control,Content-Type,Range,Authorization' always;
    add_header 'Access-Control-Allow-Credentials' 'true' always;

    location / {
        if ($request_method = 'OPTIONS') {
            return 204;
        }
        limit_req zone=api_limit burst=50 nodelay;
        proxy_pass http://127.0.0.1:3000;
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

## 6. Environment Variables Matrix (Staging Specification)

| Variable | Required | Staging Value | Purpose & Constraints |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | Yes | `staging` | Runtime environment mode |
| `PORT` | Yes | `3000` | Scanner API listening port |
| `DATABASE_URL` | Yes | `postgres://raawi_stg:...@127.0.0.1:5432/raawi_staging` | Isolated staging database connection string |
| `DATABASE_POOL_MIN` | No | `2` | Minimum connection pool size |
| `DATABASE_POOL_MAX` | No | `10` | Maximum connection pool size |
| `REDIS_URL` | Yes | `redis://127.0.0.1:6379/1` | Redis connection URL (DB index 1 for staging) |
| `AI_PROVIDER` | Yes | `openai` or `gemini` | **Explicit AI provider selection** (no silent fallback) |
| `OPENAI_API_KEY` | Conditional | `sk-proj-staging-...` | Required if `AI_PROVIDER=openai` (Staging budget cap) |
| `OPENAI_VISION_MODEL` | No | `gpt-4o` | Multimodal model identifier |
| `OPENAI_MAX_REQUESTS_PER_SCAN` | No | `15` | Circuit ceiling per scan to prevent runaway costs |
| `OPENAI_MAX_REQUESTS_PER_MINUTE` | No | `60` | Rolling 60s rate limit window |
| `GEMINI_API_KEY` | Conditional | `AIzaSyStaging...` | Required if `AI_PROVIDER=gemini` (Staging project key) |
| `GEMINI_MODEL` | No | `gemini-2.0-flash` | Multimodal model identifier |
| `GEMINI_MAX_REQUESTS_PER_SCAN` | No | `15` | Per-scan request ceiling |
| `DISABLE_LEGACY_SCAN_API` | Yes | `true` | Enforces modern Three-Layer pipeline only |
| `CORS_ORIGIN` | Yes | `https://demo-good.unifinitylab.com,https://demo-bad.unifinitylab.com` | Whitelist for widget cross-origin API calls |
| `WIDGET_PUBLIC_URL` | Yes | `https://widget.unifinitylab.com/widget.iife.js` | Authoritative bundle URL served to clients |
| `LOG_LEVEL` | No | `info` | Structured log level (`debug`, `info`, `warn`, `error`) |

> [!NOTE]
> All logs strictly filter and redact credentials using `[REDACTED_API_KEY]` and `[REDACTED_TOKEN]`. Base64 images are never emitted to log output.

---

## 7. Security & SSRF Protection Hardening

The crawler visits arbitrary web pages submitted by users. To prevent Server-Side Request Forgery (SSRF) and host infrastructure compromise, the following guardrails must be active:

1. **Private Subnet Egress Filtering:**
   Block the scanner Chromium crawler from connecting to internal network ranges:
   - `127.0.0.0/8` (Localhost loopback)
   - `10.0.0.0/8` (Private network class A)
   - `172.16.0.0/12` (Private network class B / Docker bridge)
   - `192.168.0.0/16` (Private network class C)
   - `169.254.169.254` (Cloud Instance Metadata Service / AWS / GCP)
   
2. **Container Isolation & Non-Root Execution:**
   - Execute the Playwright crawler process under an unprivileged user `node` (`uid: 1000`).
   - Run inside an isolated Docker container with `seccomp=unconfined` (only for Chromium sandbox flags) or proper kernel capabilities (`CAP_SYS_ADMIN` disabled).

3. **Storage Quotas & Cleanup Daemon:**
   - Playwright screenshots and temporary DOM files (`/tmp/scans/*`) must be purged after scan completion or after a 2-hour TTL via a cron cleanup job:
     ```bash
     0 * * * * find /tmp/scans -type f -mmin +120 -delete
     ```

---

## 8. Backup, Disaster Recovery & Zero-Downtime Rollback

### Staging Database Backup Strategy
- Automated nightly PostgreSQL logical backup using `pg_dump`:
  ```bash
  pg_dump -U raawi_stg -Fc raawi_staging > /var/backups/raawi_stg_$(date +%F).dump
  find /var/backups -name "raawi_stg_*.dump" -mtime +7 -delete
  ```

### Rollback Sequence (In Case of Bad Staging Deployment)
1. **Identify Rollback Target:** Identify the previous stable Git commit SHA (e.g. `6ad18d6`).
2. **Halt Job Queue:**
   ```bash
   systemctl stop raawix-scanner
   ```
3. **Checkout Stable Commit & Rebuild:**
   ```bash
   cd /opt/raawix
   git fetch origin
   git checkout <PREVIOUS_STABLE_SHA>
   pnpm install --frozen-lockfile
   pnpm build
   ```
4. **Re-sync Widget Bundles:**
   ```bash
   cp apps/widget/dist/widget.iife.js /var/www/widget/widget.iife.js
   cp apps/widget/dist/widget.iife.js /var/www/demo-good/widget.iife.js
   cp apps/widget/dist/widget.iife.js /var/www/demo-bad/widget.iife.js
   ```
5. **Restart Service & Verify Health:**
   ```bash
   systemctl start raawix-scanner
   curl -f http://127.0.0.1:3000/health || exit 1
   ```

---

## 9. Controlled Staging Acceptance Runbook (Checklist)

| Step | Action | Verification Command / URL | Expected Result | Status |
| :---: | :--- | :--- | :--- | :---: |
| **1** | System Resource Check | `free -m && df -h` | ≥ 6 GB free RAM, ≥ 40 GB free disk | [ ] |
| **2** | Service Status | `systemctl status postgresql redis-server` | Both services active and running | [ ] |
| **3** | Scanner API Health | `curl -i http://127.0.0.1:3000/health` | HTTP `200 OK`, `status: "healthy"` | [ ] |
| **4** | Legacy API Disabled | `curl -i http://127.0.0.1:3000/api/legacy-scan` | HTTP `404 Not Found` | [ ] |
| **5** | Good DOM Serving | `curl -i https://demo-good.unifinitylab.com` | HTTP `200 OK`, valid HTML5 markup | [ ] |
| **6** | Bad DOM Serving | `curl -i https://demo-bad.unifinitylab.com` | HTTP `200 OK`, 9 defects preserved | [ ] |
| **7** | Widget Bundle Delivery | `curl -i https://widget.unifinitylab.com/widget.iife.js` | HTTP `200 OK`, Content-Type `javascript` | [ ] |
| **8** | SHA-256 Bundle Match | `sha256sum /var/www/*/widget.iife.js` | Identical SHA-256 hash across all 3 locations | [ ] |
| **9** | Launch Controlled Scan | `POST /api/scans/start` (Bad DOM URL) | Scan completes in < 45s, generates AssistiveMap | [ ] |
| **10**| Page Package API Check | `GET /api/widget/page-package?url=...` | HTTP `200 OK`, matchConfidence: "high" | [ ] |
| **11**| Widget Live Remediation| Open `demo-bad` in Chrome, enable remediation | `#fix-hero-img` gets alt, revert restores original | [ ] |
| **12**| Reader Mode & Voice | Press `Ctrl + F10`, test navigation & speech | Hands-free continuous listening, no self-echo | [ ] |
