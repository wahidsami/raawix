# Mission 05.7 — Reading Focus Indicator & Visual Reading Guidance Plan

## Workstream Overview

- [x] **1. Workstream A — Forensic Architecture Inspection**
  - [x] Inspect `SemanticPageModel`, `NavigationCoordinator`, `SpeechReader`, `ReaderModeManager`, `ShadowContainer`
  - [x] Confirm single authoritative source of reading position: `SpeechReader` with `NavigationCoordinator`
  - [x] Confirm segment mapping to DOM elements: `SemanticReadingSegment.element` directly references host DOM nodes

- [x] **2. Workstream B & C — Visual Reading Focus Overlay Component**
  - [x] Create `apps/widget/src/components/reading-focus-overlay.ts`
  - [x] Host the visual overlay element inside the widget's Shadow DOM for total style isolation
  - [x] Implement `pointer-events: none` and `aria-hidden="true"`: zero interference with clicks, zero screen-reader noise, no focus stealing
  - [x] Render visible outline, subtle background tint, border-radius matching or smoothing around target element
  - [x] Implement high-contrast mode with dual-contrast border (white/black border combination) visible against both light and dark backgrounds
  - [x] Implement dynamic position tracking on window scroll (capture/passive), resize, zoom, and `requestAnimationFrame`
  - [x] Implement graceful handling of missing, hidden (`display: none`), or disconnected DOM targets

- [x] **3. Workstream D — Gentle Automatic Scrolling**
  - [x] Calculate viewport bounds with comfortable padding (80px margin)
  - [x] If target is already comfortably visible, avoid unnecessary scrolling
  - [x] If outside comfortable viewport, scroll into view centered (`block: 'center'`)
  - [x] Check `prefers-reduced-motion`: use `auto` (instant) scroll when reduced motion is preferred, `smooth` when allowed
  - [x] Gate automatic scrolling behind `readingAutoScrollEnabled` setting

- [x] **4. Workstream E — Accessibility Settings & Persistence**
  - [x] Add to `WidgetSettings` & `DEFAULT_SETTINGS` in `apps/widget/src/core/types.ts`:
    - `readingFocusEnabled: boolean` (default: `true`)
    - `readingAutoScrollEnabled: boolean` (default: `true`)
    - `readingFocusHighContrast: boolean` (default: `false`)
  - [x] Add persistence validation in `apps/widget/src/core/state.ts`
  - [x] Add bilingual translations in `apps/widget/src/core/i18n.ts`:
    - English: "Reading Focus", "Automatically follow reading", "High-contrast highlight"
    - Arabic: "مؤشر موضع القراءة", "التمرير التلقائي مع القراءة", "التمييز عالي التباين"
  - [x] Add accessible toggles in `apps/widget/src/components/panel.ts` (Reading tab):
    - `#raawi-toggle-reading-focus`
    - `#raawi-toggle-reading-auto-scroll`
    - `#raawi-toggle-reading-focus-high-contrast`

- [x] **5. Workstream F & G — SpeechReader & Lifecycle Integration**
  - [x] Connect `ReadingFocusOverlay` to `SpeechReader`
  - [x] Update overlay when reading starts, advances to next segment, previous segment, headings, links, landmarks, or repeats
  - [x] Preserve active highlight while paused; clear highlight on stop, reading queue exhaustion, or widget unmount
  - [x] Ensure visual semantic navigation functions when `spokenFeedbackEnabled: false`:
    - In discrete navigation (arrows, H, K, D, repeat), update highlight and reading index without audio
    - In continuous reading when muted, pace segment progression visually (3.5s per segment) rather than instant 0ms recursion
  - [x] Companion Mode safety: do NOT steal browser keyboard focus, do NOT mutate host element `tabindex`/ARIA roles

- [x] **6. Workstream H — Verification, Testing, Builds & Hashing**
  - [x] Create comprehensive unit tests `apps/widget/test/mission-05-7.test.ts`: 13/13 passing (100%)
  - [x] Run full 29 test files in widget suite and ensure 100% passing tests (29/29 passing)
  - [x] Build production widget bundle (`pnpm --filter @raawi-x/widget build`): 498.81 kB
  - [x] Synchronize `widget.iife.js` to `demo-sites/good-dom/` and `demo-sites/bad-dom/`
  - [x] Verify identical SHA-256 hashes across all bundles: `0BBB93CE2C543A8C69DB5BC6D9B0EDE75DEACBE4E4F08F715F81306C57A3084D`
  - [x] Create and run Playwright browser-level acceptance tests against Good DOM: 12/12 passing (100%)
  - [x] Commit and push to `feature/semantic-core`

## Verification Summary
- Full unit test suite: 29 files, 100% passing.
- Good DOM Playwright browser acceptance: 12/12 passing.
- Bundle hash sync across dist, good-dom, bad-dom: Verified identical.
- VPS/Coolify: Zero deployment, zero DB mutations.
