# RAAWIX-BAD-DOM-MULTIPAGE-FIGMA-INTEGRATION-01
## Upgrade Existing Bad DOM Demo to a Bilingual Multi-Page Website

**Project:** Raawi X / Basir  
**Branch:** `feature/semantic-core`  
**Date:** 2026-12-05

---

## 1. Existing Bad DOM Architecture & Canonical Integration Directory

- **Canonical Directory:** `D:\Waheed\RaawiX\demo-sites\bad-dom\` (preserved in-place; not in `pnpm-workspace.yaml`).
- **Previous Implementation:** Single-page static HTML (`index.html`, 711 lines) served by `nginx:1.27-alpine` via `demo-sites/bad-dom/Dockerfile` and `nginx.conf` for `bad-demo.unifinitylab.com`.
- **Previous Widget Configuration:** `data-raawi-api-url="https://test-api.unifinitylab.com"`, `data-raawi-entity-code="RAAWI-4KCPUS"`, `window.RAAWI_API_URL`, `window.RAAWI_ENTITY_CODE`, and `<script src="/widget.iife.js" async></script>`.

---

## 2. Figma Source Structure (`incoming/Bilingual Services Portal`)

- **Framework:** React 19 + React Router v7 (`createBrowserRouter`) + Vite 8 + Tailwind CSS v4 (`lucide-react` icons, bundled `.webp` assets in `src/assets/`, Google Fonts `Cairo` in `src/index.css`).
- **Routes (24 total — 12 templates × `en` / `ar`):**
  - **Gateway:** `/`
  - **Clean Pages (6 per locale):** `/<locale>`, `/<locale>/about`, `/<locale>/services/accessible-support`, `/<locale>/help`, `/<locale>/contact`, `/<locale>/accessibility`
  - **Intentionally Defective Pages (6 per locale):** `/<locale>/programs`, `/<locale>/apply`, `/<locale>/news`, `/<locale>/directory`, `/<locale>/feedback`, `/<locale>/resources`
- **Public Static Assets:** `public/favicon.png`, `public/robots.txt`, `public/sitemap.xml`, `public/downloads/*.txt`, and `public/widget.iife.js`. (`qa/` is excluded from production web serving.)

---

## 3. Bilingual & Widget Integration

- **Bilingual & RTL/LTR:** `Shell.tsx` (`useLayoutEffect`) sets `document.documentElement.lang` (`en` | `ar`), `document.documentElement.dir` (`ltr` | `rtl`), document `<title>`, and `<meta name="description">`. `portal.css` uses CSS logical properties and `<bdi dir="ltr">` for technical identifiers.
- **Raawi X Widget Preservation:**
  - `demo-sites/bad-dom/index.html` preserves `data-raawi-api-url="https://test-api.unifinitylab.com"`, `data-raawi-entity-code="RAAWI-4KCPUS"`, `window.RAAWI_API_URL`, `window.RAAWI_ENTITY_CODE`, and loads `<script src="/widget.iife.js" async></script>` **once** outside React's `#root` so SPA navigation never creates duplicate widget instances.
  - `Shell.tsx` calls `window.raawiAccessibilityWidget?.state?.setLocale?.(l)` on route/locale transitions to keep the widget synchronized with `/en/...` and `/ar/...` pages.

---

## 4. Intentional Accessibility Defects Preserved

The upgraded multi-page portal provides distributed, bilingual WCAG test scenarios across 6 defective routes (12 localized pages):
- **`/en/programs` & `/ar/programs` (WCAG 1.4.3):** `#program-feature-copy`, `#program-copy-1..3` low-contrast `#9aabb0` on `#ffffff` (~2.38:1).
- **`/en/apply` & `/ar/apply` (WCAG 4.1.2):** `#apply-name`, `#apply-phone`, `#apply-type` unassociated inputs/select without programmatic labels.
- **`/en/news` & `/ar/news` (WCAG 1.1.1):** `#news-feature-image` missing `alt` attribute; `#news-workshop-image` generic `alt`.
- **`/en/directory` & `/ar/directory` (WCAG 2.4.7 / 2.4.13):** `#directory-north-details`, `#directory-central-contact`, `#directory-page-two` suppressed focus indicators.
- **`/en/feedback` & `/ar/feedback` (WCAG 4.1.2, 2.4.4):** `#feedback-email`, `#feedback-message` unassociated inputs; `#feedback-link-help`, `#feedback-link-contact`, `#feedback-link-statement` generic link text.
- **`/en/resources` & `/ar/resources` (WCAG 1.1.1, 2.4.4):** `#resource-image-service-checklist` missing `alt`; `#resource-image-application-guide` generic `alt`; `#resource-download-service-checklist` & `#resource-download-application-guide` repeated generic `Download` labels.

---

## 5. Static Production Build & Coolify Reuse

- **Dockerfile (`demo-sites/bad-dom/Dockerfile`):** Multi-stage `node:20-alpine` (`pnpm install --ignore-workspace --frozen-lockfile && pnpm build`) -> `nginx:1.27-alpine` serving `/usr/share/nginx/html`. Supports both repo-root and `demo-sites/bad-dom` Coolify build contexts.
- **Nginx (`demo-sites/bad-dom/nginx.conf`):** Configures `try_files $uri $uri/ /index.html;` for direct URL navigation and browser refresh on all 24 SPA routes, while serving `/widget.iife.js` with `Access-Control-Allow-Origin *` and `Cache-Control: no-cache, must-revalidate`.
- **Coolify Reuse:** Redeploy the existing Coolify resource for `bad-demo.unifinitylab.com` pointing to `demo-sites/bad-dom/Dockerfile` on `feature/semantic-core`. No new Coolify resource or domain is needed.

---

## 6. Verification Results

- **Production Build:** `pnpm install --ignore-workspace --frozen-lockfile && pnpm build` inside `demo-sites/bad-dom` exited `0` (`dist/index.html`, bundled JS/CSS, `.webp` assets, `widget.iife.js`, `downloads/*.txt`).
- **Playwright Multi-Page & Widget Verification (`verify_bad_dom_multipage.mjs`):**
  - Gateway (`/`), EN (`/en`, `/en/programs`, `/en/apply`, `/en/news`, `/en/directory`, `/en/feedback`, `/en/resources`), and AR (`/ar/resources`, `/ar/apply`) all rendered with `pageErrors: []`.
  - `data-raawi-entity-code === "RAAWI-4KCPUS"`, `data-raawi-api-url === "https://test-api.unifinitylab.com"`, `window.RAAWI_ENTITY_CODE === "RAAWI-4KCPUS"`.
  - `raawi-accessibility-widget` count remained strictly `1` across SPA navigation, language switching (`en` -> `ar`), direct URL navigation, and browser `reload()`.
  - Confirmed `12` unique `/en/...` internal links on `/en` and `29` `/ar/...` links on `/ar/resources` for multi-page crawler traversal.

---

## 7. Remaining Limitations

- Legacy single-page test assertions in `tests/demo-sites/verify-demo-sites.mjs` that target removed single-page selectors (e.g., `#fix-hero-img`, `#bad-name-input`, `#fake-btn-submit`) reflect the previous single-page DOM and were not modified in this mission.
- `scripts/prepare-demo-sites.mjs` still references `demo-lab/bad-dom.html` and should not be run over `demo-sites/bad-dom` without updating it for the new Vite portal.
