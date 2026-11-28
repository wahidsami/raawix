# Tasks — Mission 05.10-B: AssistiveMap Runtime Integration & DOM Auto-Remediation

**Mission ID:** `RAAWIX-M0510-B`  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Baseline HEAD:** `fc83496c15e13135b27fc5aa432f5886945915ab`  

## Implementation Checklist

### Phase 1: Preflight & Test Harness Setup
- [x] Verify Git baseline HEAD (`fc83496c15e13135b27fc5aa432f5886945915ab`) and clean working tree.
- [x] Review existing scanner form assist tests and widget remediation tests.

### Phase 2: Workstream B — Form Container Deduplication
- [x] In `apps/scanner/src/assistive/form-assist-extractor.ts`:
  - [x] Update `findFormLikeContainers()` to exclude containers that contain a `<form>` element.
  - [x] Implement deduplication so overlapping ancestor containers do not extract duplicate form plans.
  - [x] Add unit test verifying Bad DOM DOM structure produces exactly 1 form definition containing the 4 inputs.

### Phase 3: Workstream A & C — Candidate Accessible-Name Sanitization & Form Bridge
- [x] Implement accessible name normalization and sanitization function:
  - [x] Strip conversational filler ("Appears to show a form field labeled...", "in a citizen assistance request section...", "marked as required...").
  - [x] Context-aware extraction for name, email, select, and consent checkbox (avoid assigning section description to consent checkbox).
- [x] In `apps/scanner/src/assistive/assistive-map-generator.ts`:
  - [x] Bridge high/medium confidence form field candidate labels into `map.labelOverrides`.
  - [x] Preserve provenance (DOM vs AI, confidence, safetyNote).
  - [x] Preserve `required: false` in DOM metadata while adding `inferredRequired: true` if visual asterisks exist.
- [x] Add scanner unit tests for label sanitization, form bridging, and provenance metadata (`label-sanitizer.test.ts`, `bad-dom-assistive-map.test.ts`).

### Phase 4: Workstream D — Demo Site Language Script Conflict Fix
- [x] In `demo-sites/bad-dom/index.html` (around lines 650-655):
  - [x] Ensure `#fix-hero-img` initially lacks `alt` attribute.
  - [x] Ensure language switching does not strip Raawi-remediated `alt` attribute (`data-raawi-remediated-alt`).
  - [x] Verify reproducible defect on unscanned page and safe coexistence with active remediation.

### Phase 5: Workstream E & F — Widget Runtime Integration & DomRemediator Enhancements
- [x] In `apps/widget/src/core/dom-remediator.ts`:
  - [x] Ensure `apply()` processes form labels from `labelOverrides` (and optionally `forms`).
  - [x] Add detailed remediation results tracking (applied, skipped with reason, restored).
  - [x] Ensure select controls (`#bad-program-select`) and inputs receive correct `aria-label`.
- [x] In `apps/widget/src/components/panel.ts`:
  - [x] Display remediation status summary (active changes count, breakdown, error states).
  - [x] Ensure toggle disables gracefully when map is missing/offline.
- [x] In `apps/widget/src/components/guided-form-assistant.ts`:
  - [x] Ensure clean labels are utilized when `labelOverrides` or `forms` provide them.

### Phase 6: Workstream H — Automated Testing & Browser Acceptance
- [x] Run full scanner tests (`pnpm --filter @raawi-x/scanner test -- run` — 34/34 test files, 283/283 passed).
- [x] Run full widget tests (`tsx --test` test collection — 100% passed).
- [x] Run browser acceptance test against Bad DOM (`tests/demo-sites/verify-mission-05-10-b.mjs`):
  - [x] Before remediation: 4 unlabeled inputs, missing alt image.
  - [x] Toggle remediation ON: inputs gain `aria-label`, hero image gains `alt`.
  - [x] Toggle remediation OFF: attributes cleanly restored.
  - [x] Language switch test: does not destructively remove Raawi attributes.
- [x] Run Good DOM regression test.

### Phase 7: Build, Hash Synchronization & Delivery
- [x] Run production builds for widget and scanner (`pnpm --filter @raawi-x/scanner build`, `pnpm --filter @raawi-x/widget build`).
- [x] Synchronize `widget.iife.js` and SHA-256 hash across `apps/widget/dist/`, `demo-sites/good-dom/`, and `demo-sites/bad-dom/` (`bf9adf22ad519d7ddd9192a14ad981157cb2dd2730f96c6f2bb8e89e52662fb5`).
- [x] Author completion report `RAAWI_X_MISSION_05_10B_COMPLETION_REPORT.md`.
- [ ] Commit and push to `feature/semantic-core`.

---

## Review & Verification Evidence

1. **Scanner Unit Tests:**
   - 34 test files, 283 tests passed (including `label-sanitizer.test.ts` and `bad-dom-assistive-map.test.ts`).
2. **Widget Tests:**
   - 81 unit/integration tests passed across `phase5-4.test.ts`, `guided-form-assistant.test.ts`, `image-remediation.test.ts`, `mission-05-8.test.ts`, `mission-05-9.test.ts`, and `mission-05.test.ts`.
   - 38 additional tests passed in `mission-05-5.test.ts`, `mission-05-6.test.ts`, `mission-05-7.test.ts`.
3. **Browser Acceptance (`verify-mission-05-10-b.mjs`):**
   - Verified on Chromium against Bad DOM and Good DOM static servers.
   - Initial state: `#fix-hero-img` alt=null, form controls aria-label=null.
   - Remediated state:
     - `#fix-hero-img`: `alt="Public accessibility empowerment banner"`, `data-raawi-remediated-alt="true"`
     - `#bad-name-input`: `aria-label="Full Legal Name"`, `data-raawi-remediated-label="true"`
     - `#bad-email-input`: `aria-label="Email Address"`
     - `#bad-program-select`: `aria-label="Select Service Program"`
     - `#bad-consent`: `aria-label="I confirm that the information provided is accurate."`
   - Language switch: `#fix-hero-img` alt preserved through bilingual toggle (`data-raawi-remediated-alt="true"` safeguard).
   - Reversion: All attributes cleanly removed, zero residue.
   - Good DOM: Author markup completely untouched.
4. **SHA-256 Hash Synchronization:**
   - `apps/widget/dist/widget.iife.js`: `bf9adf22ad519d7ddd9192a14ad981157cb2dd2730f96c6f2bb8e89e52662fb5`
   - `demo-sites/good-dom/widget.iife.js`: `bf9adf22ad519d7ddd9192a14ad981157cb2dd2730f96c6f2bb8e89e52662fb5`
   - `demo-sites/bad-dom/widget.iife.js`: `bf9adf22ad519d7ddd9192a14ad981157cb2dd2730f96c6f2bb8e89e52662fb5`
