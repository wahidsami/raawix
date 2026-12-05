# BASIR-ON-THE-FLY-SCANS-TABLE-UX-REPAIR-01
## On-the-fly Scans Table Layout, Hierarchy & RTL Polish

**Project:** Basir (formerly Raawi X)  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `c98b826f98093c261a48584a9fe0aea8342bd949`  
**Date:** 2026-12-05

---

## 1. Root Causes Resolved

In [ScansPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScansPage.tsx), table columns previously omitted `widthClass` constraints and `whitespace-nowrap` guards on WCAG failure indicators, causing Arabic RTL layouts to squeeze the Pages/WCAG column into multi-line character/word wrapping, compress actions, and let URLs/timestamps compete visually.

## 2. Implemented Improvements ([ScansPage.tsx](file:///d:/Waheed/RaawiX/apps/report-ui/src/pages/ScansPage.tsx))

1. **Deliberate Column Sizing & Hierarchy:**
   - `status`: `w-[125px] min-w-[125px] whitespace-nowrap`
   - `scanId` (Scan Name + ID): `min-w-[220px] max-w-[280px]` — primary bold truncated scan name with full-text `title` tooltip, muted LTR monospace `scanId` badge below, and accessible Copy ID button (`Copy`/`Check` + toast).
   - `url`: `min-w-[200px] max-w-[260px]` — single-line LTR (`dir="ltr"`) truncated URL with external link indicator, full-URL `title` tooltip, and accessible Copy URL button.
   - `startedAt` / `completedAt`: `min-w-[165px] whitespace-nowrap` with `tabular-nums`, localized `formatDateTime(...)`, and `'—'` for missing completion timestamps.
   - `pages`: `min-w-[190px] whitespace-nowrap` — non-wrapping semantic pill for pages scanned (`N pages`) and compact non-wrapping pills for `N WCAG A` and `N WCAG AA` failures.
   - `actions`: `min-w-[155px] whitespace-nowrap`, `align: 'end'` — keyboard-accessible bordered action buttons (`View`, `Findings`) with descriptive `aria-label`s.
2. **Responsive & RTL Preservation:**
   - Preserves `DataTable`'s `.overflow-x-auto` horizontal scroll container on tablet/mobile so columns never collapse into unreadable widths, while maintaining zero page-level horizontal overflow.

## 3. Verification Results

- **TypeScript & Production Build:**
  - `pnpm --filter @raawi-x/report-ui exec tsc --noEmit` — exited `0`.
  - `pnpm --filter @raawi-x/report-ui build` — exited `0`.
- **Playwright Verification (`vite preview` + mocked `/api/auth/me` & `/api/scans` with long names, long URLs, multiple WCAG A/AA failures, missing `completedAt`, `running` & `failed` scans):**
  - `AR-1440` (`dir="rtl"`): `wcagBadgeHeight = 20px`, `viewBtnHeight = 26px`, `codeDir = "ltr"`, `urlWrapperDir = "ltr"`, `bodyOverflow = true` (no page overflow).
  - `EN-1440` (`dir="ltr"`): `wcagBadgeHeight = 20px`, `viewBtnHeight = 26px`, `codeDir = "ltr"`, `urlWrapperDir = "ltr"`, `bodyOverflow = true`.
  - `AR-768` (`dir="rtl"`): `wcagBadgeHeight = 20px`, `viewBtnHeight = 26px`, `scrollContainerExists = true`, `bodyOverflow = true`.
  - `EN-768` (`dir="ltr"`): `wcagBadgeHeight = 20px`, `viewBtnHeight = 26px`, `scrollContainerExists = true`, `bodyOverflow = true`.

## 4. Changed Files & Deployment Instructions

- **Changed Files:**
  - `apps/report-ui/src/pages/ScansPage.tsx`
  - `docs/audits/BASIR_ON_THE_FLY_SCANS_TABLE_UX_REPAIR.md`
- **Deployment:** Redeploy `@raawi-x/report-ui` in Coolify (no backend or database changes required for this mission).
