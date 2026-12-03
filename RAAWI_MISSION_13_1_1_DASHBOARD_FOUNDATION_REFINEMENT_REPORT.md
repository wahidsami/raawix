# RAAWI-MISSION-13.1.1 — Dashboard Foundation Product Refinement & Visual Acceptance Report

**Mission ID:** `RAAWI-MISSION-13.1.1`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Starting Baseline SHA:** `7588ac93da9d39362b45560442d21b763ceb77ff`  
**Status:** `PASSED — DASHBOARD FOUNDATION VISUAL AND PRODUCT ACCEPTANCE`  
**Deployment / DB Migration Authorization:** NOT GRANTED

---

## 1. Entity vs. Website Customer Experience

- **Investigation:** Regular customers only need to manage **Websites** (`/sites`, `/sites/:siteId`) without understanding Raawi X's internal `Entity -> Property -> Site` hierarchy.
- **Refinement Implemented:**
  - In `apps/report-ui/src/components/layout/Sidebar.tsx`, `Workspace` now exposes **Websites** (`/sites`) only.
  - Internal **Entities** (`/entities`) was moved to `Administration` with `adminOnly: true` (`user?.role === 'admin'`), keeping it hidden from non-admin customer users while accessible to operators/admins.
  - In `apps/report-ui/src/pages/OverviewPage.tsx`, the 4th Quick Action was changed from `Manage Entities` (`/entities`) to `Websites` (`/sites`).
- **Preservation:** All existing routes (`/entities`, `/entities/:id`), backend APIs (`/api/entities*`), and Prisma models (`Entity`, `Property`, `Site`) remain 100% intact with zero breaking changes to deep links.

---

## 2. Website Details Overview (`WebsiteDetailPage.tsx`)

Enriched the `Overview` tab of `apps/report-ui/src/pages/WebsiteDetailPage.tsx` with real, API-backed sections (zero mock data, honest empty states when data is absent):

1. **Accessibility Health & Scan Coverage Summary:** 4 KPI cards backed by `GET /api/sites`, `GET /api/scans`, and `GET /api/assistive-maps` showing Total Scans + Completed Scans, Issue Summary (total, critical, important), Latest Scan date + pages + WCAG A/AA failures, and Assistive Maps count.
2. **Recent Scan Activity:** Top 5 scans for the website domain with `StatusBadge`, date, page count, click-through to `/scans/:scanId`, and `View all` switching to the `Scans` tab.
3. **Priority Findings:** Top 5 actionable findings (`fail` / `needs_review`) sorted by `compareFindingsSeverity`, showing `SeverityBadge`, WCAG criterion, message, `StatusBadge`, and `View all` switching to the `Findings` tab.
4. **Latest Scan Changes:** Calls `GET /api/scans/:base/compare/:target` (`apiClient.compareScans`) when `>= 2` completed scans exist to display real `+New`, `-Resolved`, and `Persistent` counts + link to `/sites/:siteId/compare`; displays a clear empty state (`At least two completed scans are required to compare scan changes.`) when `< 2` completed scans exist.
5. **Available Reports:** Quick on-demand export buttons (`Executive PDF`, `Technical PDF`, `Excel`) for the latest completed scan, or empty state when no completed scans exist.

---

## 3. Sidebar Visual Acceptance (EN & AR RTL)

All 6 requested views were generated via Playwright (`tests/report-ui-e2e/mission-13-1-dashboard.spec.ts`) and visually inspected:

| View | Screenshot | Verified Behavior |
|---|---|---|
| Desktop Expanded (EN LTR) | `mission-13-1-evidence/sidebar-desktop-expanded-en.png` | Left-docked `w-64`, `Websites` only in `Workspace`, `Entities` under `Administration` |
| Desktop Collapsed (EN LTR) | `mission-13-1-evidence/sidebar-desktop-collapsed-en.png` | Left-docked `w-[72px]`, compact `RX` mark, hover/focus tooltips, `localStorage` persistence |
| Desktop Expanded (AR RTL) | `mission-13-1-evidence/sidebar-desktop-expanded-ar.png` | Right-docked `w-64`, Cairo font, localized Arabic labels, mirrored layout |
| Desktop Collapsed (AR RTL) | `mission-13-1-evidence/sidebar-desktop-collapsed-ar.png` | Right-docked `w-[72px]`, compact `RX` mark, clean icon alignment |
| Mobile Drawer (EN LTR, 390px) | `mission-13-1-evidence/sidebar-mobile-drawer-en.png` | Opens from **left** (`x < 10`), Escape/backdrop close, `0` viewport overflow |
| Mobile Drawer (AR RTL, 390px) | `mission-13-1-evidence/sidebar-mobile-drawer-ar.png` | Fixed `ms-auto` -> `me-auto` RTL bug; verified drawer opens from **right** (`x > 50`, `x + width >= 385`) |

---

## 4. KPI Definition Verification (`GET /api/overview`)

Inspected `apps/scanner/src/api/dashboard.ts` (`GET /api/overview`, lines 523–650) and `apps/report-ui/src/pages/OverviewPage.tsx`:

| KPI Label | Backend Field | Exact Prisma Query (`dashboard.ts`) | Canonical Level |
|---|---|---|---|
| **Total Sites** | `kpis.totalSites` | `prisma.site.count()` | `Site` records (monitored domains) |
| **Total Scans** | `kpis.totalScans` | `prisma.scan.count()` | `Scan` records |
| **Pages Scanned** | `kpis.pagesScanned` | `prisma.page.count()` | `Page` records across all scans |
| **WCAG A Failures** | `kpis.wcagAFailures` | `prisma.finding.count({ where: { level: 'A', status: 'fail' } })` | Canonical `Finding` rows (rule/page-level evaluations; multi-element occurrences are stored in `evidenceJson`) |
| **WCAG AA Failures** | `kpis.wcagAAFailures` | `prisma.finding.count({ where: { level: 'AA', status: 'fail' } })` | Canonical `Finding` rows (`level: 'AA'`, `status: 'fail'`) |
| **Needs Review** | `kpis.needsReview` | `prisma.finding.count({ where: { status: 'needs_review' } })` | Canonical `Finding` rows (`status: 'needs_review'`) |
| **Vision Findings** | `kpis.visionFindings` | `prisma.visionFinding.count()` | `VisionFinding` records |

**Verification Note:** `GET /api/overview` aggregates global `Site`, `Scan`, `Page`, `Finding`, and `VisionFinding` counts. Note that `prisma.finding` represents rule/page-level evaluation records (which expand into individual occurrence rows in `GET /api/findings` and `UnifiedScanReport`). No scanner scoring or occurrence identity logic was modified.

---

## 5. Security and Navigation Guard Verification

Inspected `UsersPage.tsx`, `SettingsPage.tsx`, `apps/scanner/src/api/users.ts`, and `apps/scanner/src/api/settings.ts`:

- **Team & Permissions (`/users`):**
  - Sidebar item has `adminOnly: true` (`user?.role === 'admin'`).
  - Backend `/api/users` (`GET`, `POST`, `PUT`, `DELETE`) enforces `requireAuth, requireAdmin`.
  - **Scope:** Manages global `AdminUser` accounts (`admin | viewer`) without `entityId` scoping. Customer-facing organization RBAC remains **blocked/deferred** until tenant-scoped `OrganizationMembership` is implemented.
- **Organization Settings (`/settings`):**
  - Currently exposes UI language preference plus global scanner defaults (`maxPages`, `maxDepth`, `maxRuntimeMs`) via `GET/PUT /api/settings`.
  - **Security Observation:** `apps/scanner/src/api/settings.ts` uses `requireAuth` (not `requireAdmin`) and mutates the global `prisma.scannerSettings` row rather than a per-organization record. No new customer-facing RBAC or settings mutations were added; scoping `/api/settings` to `requireAdmin` or per-entity settings belongs to the upcoming tenant-isolation security mission.
- **Entities (`/entities`):**
  - Now gated behind `adminOnly: true` in the Sidebar (`Administration`), while preserving routes `/entities` and `/entities/:id`. Server-side `requireAdmin` / `entityId` enforcement on `/api/entities*`, `/api/scans*`, `/api/findings*`, and `/api/widget/*` remains part of the separate P0 tenant-isolation security mission.

---

## 6. Build, Test, and Git Delivery

- **Build (`pnpm --filter @raawi-x/report-ui build`):** **PASSED** (`4.52s`, runs `tsc -b && vite build`). *(Note: `pnpm --filter @raawi-x/report-ui type-check` fails with `TS6310` because `tsconfig.json` uses project references with `--noEmit`; `tsc -b` in `build` succeeded with 0 errors.)*
- **Localization 1:1 Parity:** `en.json` and `ar.json` verified 1:1 parity (`966` leaf keys each after adding 12 `websiteDetail.*` keys).
- **Playwright + Axe Suite (`pnpm test:report-ui:a11y`):** **15/15 PASSED** (`28.9s`) — 0 critical Axe violations, all 6 viewports pass with 0 horizontal overflow in EN/AR, and all 6 sidebar views + enriched `WebsiteDetailPage` visually verified.
- **Git & Remote Sync:** Committed and pushed to `origin/feature/semantic-core` (see final response for exact 40-char SHA).
