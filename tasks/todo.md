# Mission 05.8 — Accessible Dropdowns & Interactive Option Navigation Plan

## Overview
**Mission ID:** `RAAWIX-M058`  
**Baseline Commit:** `efbc0dfe76b7e3403633b8642d12229add2a2bd7`  
**Branch:** `feature/semantic-core`  
**Goal:** Deliver complete, accessible, natural-language dropdown and option navigation for native HTML `<select>` elements and custom ARIA comboboxes/listboxes, enabling blind and visually impaired users to explore options with keyboard arrows without premature commitment.

---

## Workstream Breakdown

- [x] **1. Workstream A — Forensic Architecture & Root Cause Report**
  - [x] Verify branch `feature/semantic-core`, clean working tree, baseline commit `efbc0df`.
  - [x] Audit current `ReaderModeManager` (`apps/widget/src/core/reader-mode.ts`):
    - Identified why options were only announced on `change` after commitment.
    - Identified lack of option exploration prompts on focus.
    - Identified lack of intermediate option announcements on keyboard navigation (`ArrowDown`/`ArrowUp`/`Home`/`End`).
  - [x] Audit browser behavior and differences between Native `<select>` OS popups vs Custom ARIA comboboxes/listboxes.

- [x] **2. Workstream B & C — Core Dropdown Navigator Architecture**
  - [x] Create `apps/widget/src/core/dropdown-navigator.ts`:
    - Manage native `<select>`, `<option>`, `<optgroup>` navigation and announcements.
    - Manage custom ARIA controls (`role="combobox"`, `role="listbox"`, `role="option"`, `aria-activedescendant`, `aria-selected`, `aria-expanded`).
    - Focus tracking: announce accessible name, role, currently selected value, required/disabled state, and exploratory instruction:
      - English: "Use the arrow keys to explore options."
      - Arabic: "استخدم مفاتيح الأسهم لاستكشاف الخيارات."
    - Option navigation tracking:
      - Listen to keyboard navigation (`ArrowDown`, `ArrowUp`, `Home`, `End`, `PageUp`, `PageDown`) on dropdown controls.
      - Never prevent default browser action (`e.preventDefault()`).
      - Calculate option position (`X of Y`), label, disabled state, and optgroup label where applicable.
      - For custom ARIA controls: observe `aria-activedescendant`, `aria-selected`, and DOM focus transitions via `MutationObserver` and event listeners.
      - Rapid navigation debounce & speech cancellation: cancel outdated utterances so only the latest active option is spoken.
    - Selection confirmation:
      - Confirm committed choice on `change` or Enter without duplicating redundant phrasing.

- [x] **3. Workstream D, E, F & G — SpeechReader, Companion Mode & Form Control Safety**
  - [x] Connect `DropdownNavigator` through the shared `SpeechReader` instance:
    - Respect `spokenFeedbackEnabled` setting (zero speech when disabled).
    - Respect `readerMode === 'companion'` (zero interference or duplication when external screen reader is active).
    - Respect `readerMode === 'off'` (silent).
  - [x] Review and refine other form controls (radios with position `X of Y`, checkboxes with checked state, switches with on/off state).
  - [x] Ensure Reader Mode shortcuts (H, K, D, arrows) NEVER hijack keys inside form controls.

- [x] **4. Workstream H — Bilingual Internationalization**
  - [x] Add bilingual translation strings to `apps/widget/src/core/i18n.ts`:
    - Instructions: `dropdownExplorePrompt` ("Use the arrow keys to explore options." / "استخدم مفاتيح الأسهم لاستكشاف الخيارات.")
    - Option position formatting: `dropdownOptionPosition` ("Option {index} of {total}: {text}" / "الخيار {index} من {total}: {text}")
    - Disabled state: `dropdownOptionDisabled` ("Disabled." / "معطل.")
    - Group context: `dropdownOptgroupPrefix` ("Group {group}, " / "مجموعة {group}، ")
    - Selection confirmation: `dropdownSelectedConfirmation` ("Selected: {text}." / "تم اختيار: {text}.")
    - Combobox suggestions: `suggestionsAvailable` ("{count} suggestions available." / "{count} اقتراحات متاحة.")
    - No suggestions: `noSuggestions` ("No suggestions found." / "لا توجد اقتراحات.")

- [x] **5. Workstream I & J — Automated Unit Tests & Playwright Browser Acceptance**
  - [x] Create dedicated unit tests `apps/widget/test/mission-05-8.test.ts` covering Scenarios 1–10: 10/10 passing (100%).
  - [x] Run full 30 test files in widget test suite: 30/30 passing (100%).
  - [x] Build production widget bundle (`pnpm --filter @raawi-x/widget build`): 512.78 kB.
  - [x] Synchronize `widget.iife.js` to `demo-sites/good-dom/` and `demo-sites/bad-dom/`.
  - [x] Verify identical SHA-256 hashes across all 3 bundle locations:
    `1908EE82D110560F837F2A0591063E73E028CFBD485C29E59AD5C68F3253C43A`.
  - [x] Create and execute Playwright browser-level acceptance test `tests/browser-acceptance-05-8.mjs` against Good DOM: 7/7 passing (100%).
  - [x] Run regression suites (`browser-acceptance-05-7.mjs` and `verify-demo-sites.mjs`): All passing (100%).

- [x] **6. Workstream K — Final Review, Git Commit & Push**
  - [x] Review git diff to ensure minimal, elegant impact without unnecessary churn.
  - [x] Commit to `feature/semantic-core` with clear commit message.
  - [x] Push to `origin/feature/semantic-core`.
  - [x] Generate comprehensive Mission 05.8 completion report.

## Verification Summary
- Full unit test suite: 30 files, 100% passing.
- Mission 05.8 unit tests: 10/10 passing.
- Good DOM Playwright browser acceptance: 7/7 passing.
- Demo sites regression & Mission 05.7 browser verification: 12/12 passing.
- Bundle hash sync across dist, good-dom, bad-dom: Verified identical (`1908EE82D110560F837F2A0591063E73E028CFBD485C29E59AD5C68F3253C43A`).
- VPS/Coolify: Zero deployment, zero DB mutations.
