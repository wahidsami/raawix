# RAAWI-MISSION-13.1 — Dashboard Information Architecture & Controlled Functional Implementation Report

**Mission ID:** `RAAWI-MISSION-13.1`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Starting Baseline SHA:** `871fa671592601206a2e8e93d15ee5792ccae154`  
**Status:** `PASSED — DASHBOARD FOUNDATION FUNCTIONAL`  
**Deployment Authorization:** NOT GRANTED (zero production/Coolify/VPS operations)  
**Database Migration Authorization:** NOT GRANTED (zero Prisma schema edits or migrations)

---

## 1. Starting Git Baseline & Preflight

- Branch: `feature/semantic-core`
- Starting `HEAD` & `origin/feature/semantic-core`: `871fa671592601206a2e8e93d15ee5792ccae154`
- Baseline `@raawi-x/report-ui` build: passed (`5.86s`).
- Baseline Playwright/Axe suite (`pnpm test:report-ui:a11y`): `13/13` passed (`33.9s`).
- All pre-existing unrelated working tree files (`apps/scanner/src/templates/report-template.html`, `apps/scanner/src/utils/pdf-lib-fallback-report.ts`, `RAAWI_MISSION_12_3_OCCURRENCE_LEVEL_SCANNER_FORENSIC_REPORT.md`, `tests/demo-sites/*`) were preserved untouched.

---

## 2. Final Approved Information Architecture & Updated Sitemap

Following the Mission 13.1 working baseline and the strict rule against exposing nonfunctional menu items, fake archives, fake schedulers, or unverified cross-tenant switchers:

```text
RAAWI X
├── CORE
│   └── Overview (/) — Real API KPIs, charts, recent scans, top affected sites, fixed quick actions
├── WORKSPACE
│   ├── Websites (/sites, /sites/:siteId, /sites/:siteId/compare) — Website Portfolio + Website Detail Hub + Scan Comparison
│   └── Entities (/entities, /entities/:id) — Preserved existing entity/property/auth-profile management
├── SCANNING
│   ├── All Scans (/scans) — Status tabs (All/Running/Completed/Failed), filters, ?hostname= deep-link
│   └── New Scan (/scans/new) — Guided progressive scan launch workflow
├── ACCESSIBILITY MANAGEMENT
│   ├── Findings Workspace (/findings) — Occurrence-level diagnostics, ?level/?severity/?status/?scanId/?site/?q
│   └── Needs Review (/findings?status=needs_review) — Real filtered Needs Review queue
├── DELIVERABLES
│   └── Reports Center (/reports) — On-demand Executive PDF, Complete Technical PDF, Excel (EN/AR)
├── INSIGHTS & TOOLS
│   ├── Widget Analytics (/widget-analytics) — Real widget telemetry analytics
│   └── Assistive Maps (/assistive-maps) — Preserved assistive map viewer
└── ADMINISTRATION
    ├── Team & Permissions (/users) — Existing admin-only user management (adminOnly: true)
    └── Organization Settings (/settings) — Existing settings & account preferences
```

### Implemented vs. Deferred Section Matrix

| Section | Route / Status | Classification | Rationale / Gate |
|---|---|---|---|
| Overview | `/` | **Implemented (Upgraded)** | Uses real `/api/overview`, `/api/entities`, `/api/scans`; fixed broken quick-action links |
| Websites & Website Details | `/sites`, `/sites/:siteId` | **Implemented (New Detail Hub)** | Uses real `/api/sites`, `/api/scans`, `/api/findings`, `/api/assistive-maps`, exports |
| Entities | `/entities`, `/entities/:id` | **Preserved** | Full backwards compatibility for entity/property/auth-profile workflows |
| All Scans | `/scans` | **Implemented (Migrated)** | Migrated to shared `DataTable`, status tabs, real status filter values, `?hostname=` |
| New Scan | `/scans/new` | **Implemented (New)** | Guided progressive wizard using `POST /api/scans/start` |
| Scan Comparison | `/sites/:siteId/compare` | **Preserved** | Real scan-to-scan WCAG & occurrence diff |
| Findings Workspace & Needs Review | `/findings`, `/findings?status=needs_review` | **Implemented (Enhanced)** | Added `?level`/`?severity`/`?status`/`?q` deep-linking & severity filter; preserved 5-tab evidence |
| Reports Center | `/reports` | **Implemented (New)** | On-demand Executive PDF, Technical PDF, Excel (EN/AR) via real export APIs; no fake archive |
| Widget Analytics & Assistive Maps | `/widget-analytics`, `/assistive-maps` | **Aligned** | Wrapped in `PageContainer` + `PageHeader` with breadcrumbs |
| Team & Permissions | `/users` | **Admin-Only Retained / Customer RBAC Deferred** | P0 tenant isolation required before customer-facing RBAC |
| Projects | Deferred | **Architecture Proposal Only** | Requires new `Project` Prisma model & migration |
| Scheduled Scans | Deferred | **Backend Dependency** | No cron/scheduler service exists in `apps/scanner` |
| Remediation Lifecycle | Deferred | **Data Model Proposal Only** | `Finding` model lacks `workflowState`, `assigneeId`, audit trail |
| Agency Multi-Client Switcher | Deferred | **P0 Security Gate** | Requires server-side `entityId` tenant isolation across all APIs |
| Integrations / Security & Audit | Deferred | **Backend Dependency** | No webhooks/API-key/audit-log backend models exist |

---

## 3. Shared Application Shell (`Slice 1`)

- **Collapsible Sidebar (`apps/report-ui/src/components/layout/Sidebar.tsx`):**
  - Expanded (`w-64`): Raawi X logo, grouped sections, readable labels, active item highlight, collapse button.
  - Collapsed (`w-[72px]`): `RX` compact mark, icon-only items, hover/focus tooltips (`group-hover:opacity-100`) positioned on inline-end, expand button.
  - Persistence: stored client-side in `localStorage` under `raawix_sidebar_collapsed`.
  - Mobile drawer (`< 768px`): slide-over dialog (`role="dialog"`, `aria-modal="true"`), backdrop close, Escape key close, initial focus on close button, auto-close on link click.
  - RTL mirroring: `border-l` / `border-r`, `ms-auto` / `me-auto`, tooltip direction flipped via `isRTL`.
- **Global Header (`apps/report-ui/src/components/layout/Header.tsx`):**
  - Mobile drawer trigger button (`md:hidden`, `aria-expanded`), route title, workspace context pill (`Accessibility Workspace`), global search bar submitting to `/findings?q=...`, localized date, `ThemeToggle`, `LanguageSwitcher`, and user profile dropdown displaying email, role, Settings, and Logout.
  - No fake notifications bell and no fake multi-tenant organization switcher.
- **Main Content Layout (`apps/report-ui/src/components/layout/AdminLayout.tsx`):**
  - Skip-to-content link (`#main-content`), `overflow-x-hidden` shell, `max-w-[1600px] mx-auto w-full` content area.

---

## 4. Shared UI Component Inventory (`Slice 2`)

All new primitives live in `apps/report-ui/src/components/ui/`:

| Component | Purpose |
|---|---|
| `PageContainer.tsx` | Standardized max-width (`1600px`), spacing, `min-w-0` container |
| `Breadcrumbs.tsx` | Accessible `<nav aria-label="Breadcrumb">` with RTL/LTR chevrons |
| `PageHeader.tsx` | Standardized title, description, breadcrumbs, primary/secondary actions, tabs/filters |
| `SectionHeader.tsx` | Consistent card/subsection headings and action slots |
| `DataTable.tsx` | Typed columns, sorting (`aria-sort`), pagination, loading/empty/error states, RTL/LTR alignment, `.raawi-data-table` class |
| `TableToolbar.tsx` | Search input, filter slot, active filter badge + clear button, actions slot |
| `FilterBar.tsx` | `FilterBar`, `FilterSelect`, `FilterDateInput` accessible filter controls |
| `Tabs.tsx` | Accessible `role="tablist"` / `role="tab"` with count badges |
| `StatusBadge.tsx` | Localized status badges (`completed`, `running`, `queued`, `discovering`, `paused`, `failed`, `canceled`, `needs_review`, etc.) |
| `SeverityBadge.tsx` | Localized severity badges (`critical`, `serious`, `important`, `moderate`, `minor`, `low`, `info`) |
| `EmptyState.tsx` | Icon, title, description, and CTA action slot |
| `LoadingSkeleton.tsx` | `table`, `cards`, and `detail` skeleton variants (`aria-busy="true"`) |
| `AlertBanner.tsx` | `info`, `success`, `warning`, `error` banners with optional action & dismiss |
| `Modal.tsx` | Accessible `modal` and RTL-aware `drawer` foundation (`Escape`, backdrop close, `max-h-[90vh]`) |
| `Toast.tsx` | `ToastProvider` + `useToast` (`aria-live="polite"`) wired in `App.tsx` |

### Controlled Table Pilot Migrations
- **Migrated:** `SitesPage.tsx` (Website Portfolio) and `ScansPage.tsx` (All Scans), plus new `WebsiteDetailPage.tsx` and `ReportsCenterPage.tsx`.
- **Legacy tables preserved:** `EntitiesPage.tsx`, `EntityDetailPage.tsx`, `FindingsPage.tsx` (split-pane inspector preserved), `SiteComparePage.tsx`, `AssistiveMapsPage.tsx`, `UsersPage.tsx`. `index.css` `:last-child` `150px` rule was scoped to `table:not(.raawi-data-table)`.

---

## 5. Functional Sections Implemented (`Slices 3–5`)

1. **Overview (`OverviewPage.tsx`):** Upgraded with `PageHeader`, `LoadingSkeleton`, `AlertBanner`, real **Recent Scans** activity list (`GET /api/scans?limit=6`), and fixed quick-action links (`/scans/new`, `/findings?level=critical`, `/findings?status=needs_review`, `/entities`).
2. **Website Portfolio & Website Details (`SitesPage.tsx`, `WebsiteDetailPage.tsx`):** Added `/sites/:siteId` workspace with Overview, Scans, Findings, Reports (Executive PDF, Technical PDF, Excel), and Assistive Maps tabs backed by real APIs.
3. **Scanning Center & New Scan (`ScansPage.tsx`, `NewScanPage.tsx`):** Added status tabs (`All`, `Running`, `Completed`, `Failed`), fixed `?hostname=` query param sync, fixed real status filter values (`queued`, `discovering`, `running`, `paused`, `completed`, `failed`, `canceled`), replaced inline modal with shared `Modal`, and built guided `/scans/new` wizard (`POST /api/scans/start`).
4. **Findings Workspace (`FindingsPage.tsx`):** Added URL query sync for `?level=`, `?severity=`, `?status=`, `?site=`, `?wcagId=`, and `?q=`, added Severity filter dropdown and `occurrenceId` search, and preserved all occurrence-level diagnostics, `TechnicalEvidencePanel`, and screenshot overlay behavior.
5. **Reports Center (`ReportsCenterPage.tsx` at `/reports`):** Built scan-based report generation table (`GET /api/scans?status=completed` + client-side `status === 'completed'` guard) with EN/AR language selector and on-demand generation & download for **Executive PDF** (`profile: 'executive'`), **Complete Technical PDF** (`profile: 'technical'`), and **Excel** (`POST /api/scans/:id/export/excel`). Clearly labeled as on-demand generation (no fake server-side archive).

---

## 6. Deferred Architecture & Security Proposals (Backend / DB Gated)

### 6.1 Projects Data Model Proposal
- **Proposed Prisma Models:** `Project` (`id`, `entityId`, `nameEn`, `nameAr`, `description`, `status`, `targetWcagLevel`, `dueDate`, `createdBy`, `createdAt`, `updatedAt`), `ProjectSite` (join between `Project` and `Property`/`Site`), `ProjectMember` (`projectId`, `userId`, `role`).
- **APIs:** `GET/POST /api/projects`, `GET/PUT/DELETE /api/projects/:id`, `POST /api/projects/:id/sites`, `POST /api/projects/:id/members`.
- **Authorization:** Tenant-scoped to `entityId` + project membership.
- **Migration/Rollback:** Additive tables with nullable `Scan.projectId` foreign key; reversible by dropping join/project tables without touching existing `Entity`/`Property`/`Site` relations.

### 6.2 Agency Multi-Client Isolation & P0 Security Remediation Proposal
- **Identified Blockers:** `AdminUser` lacks `entityId` / `OrganizationMembership`; `requireAdmin` is only enforced on `/api/users*`; `/api/widget/issues` & `/api/widget/guidance` lack `resolveAndValidateTenant()`; scan/finding/report/artifact endpoints rely on JWT presence without verifying `entityId` ownership.
- **Required Remediation:** Add `OrganizationMembership` (`userId`, `entityId`, `role`), enforce `requireEntityAccess(req, entityId)` middleware on `/api/entities*`, `/api/scans*`, `/api/findings*`, `/api/reports/export`, `/api/scan/:id/artifact/*`, and `/api/widget/*`, and block cross-tenant reads/mutations server-side before enabling any agency client switcher.

### 6.3 Team & Permissions RBAC Plan
- **Recommended Roles:** `agency_admin` (internal), `org_admin`, `accessibility_manager`, `auditor`, `developer`, `viewer`.
- **Scope:** Organization-scoped invitations, website/project assignments, audit log (`AuditEvent` model), suspension/removal endpoints, and server-side RBAC middleware on all mutations (`POST`/`PUT`/`PATCH`/`DELETE`).

### 6.4 Remediation Lifecycle Data Model Proposal
- **Canonical States:** `open`, `in_progress`, `fixed_pending_verification`, `verified`, `accepted_risk`, `false_positive` (with `needs_review` kept as a separate validation gate).
- **Required Models:** `FindingWorkflow` or fields on `Finding` (`workflowState`, `assigneeId`, `dueDate`, `resolutionNote`) + `FindingAuditEvent` (`findingId`, `actorId`, `fromState`, `toState`, `comment`, `createdAt`).
- **Transition Rules:** Developers move `open -> in_progress -> fixed_pending_verification`; Auditors/Managers move `fixed_pending_verification -> verified` or reopen to `open`; `accepted_risk` / `false_positive` require justification note and Manager/Auditor role.

---

## 7. Build, Test, Responsive, Accessibility & Localization Verification

- **TypeScript Type-Check:** `pnpm --filter @raawi-x/report-ui type-check` — **PASSED** (0 errors).
- **Production Build:** `pnpm --filter @raawi-x/report-ui build` — **PASSED** (`4.26s`).
- **Localization 1:1 Key Parity:** `en.json` (`954` leaf keys) == `ar.json` (`954` leaf keys), `0` missing keys in either locale.
- **Playwright + Axe E2E Suite (`pnpm test:report-ui:a11y`):** **15/15 PASSED** (`report-ui-axe.spec.ts` 13/13 + `mission-13-1-dashboard.spec.ts` 2/2):
  - **Responsive (6 viewports):** Verified `1440px`, `1280px`, `1024px`, `768px`, `390px`, `375px` in EN (LTR) and `1440px`/`375px` in AR (RTL) with `0` horizontal overflow (`scrollWidth <= innerWidth`).
  - **Shell Workflow:** Verified sidebar collapse/expand persistence in `localStorage`, mobile drawer open/Escape close, EN/AR RTL switching.
  - **Core Functional Workflows:** Verified `/sites` -> `/sites/:siteId` tabs, `/scans` status tabs, `/scans/new`, `/findings?level=critical`, and `/reports` generating Executive PDF (`profile: 'executive'`), Technical PDF (`profile: 'technical'`), and Excel.
  - **Accessibility:** `0` critical Axe-core WCAG 2.1/2.2 AA violations across all audited pages including `/reports`.
- **Visual Inspection:** Inspected `mission-13-1-evidence/overview-en-1440.png`, `overview-ar-1440.png`, `reports-center-en-1440.png`, `reports-center-ar-1440.png`, and `mobile-drawer-390.png`.

---

## 8. Slice Commits & Repository State

- Slice 1 (Application Shell): `36cff3f`
- Slice 2 (Shared UI Primitives & Pilot Tables): `f5a9a4d`
- Slice 3 (Core Workspaces: Overview, WebsiteDetail, NewScan, Findings): `6cd0265`
- Slice 4 (Reports Center): `6801ac1`
- Slice 5 (Analytics/Maps alignment, Playwright verification, Mission 13.1 Report): committed and pushed to `origin/feature/semantic-core` (see final response for exact 40-char HEAD SHA).
