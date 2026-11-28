# RAAWI X — SCANNER & ASSISTIVEMAP REMEDIATION ROADMAP
## Prioritized Architectural Remediation Plan for Mission 05.10-B and Beyond

**Mission ID:** `RAAWIX-M0510-A` (Document 5 of 5)  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Baseline Commit:** `e9c6ab4680d91f5f1535b525a9f80772b327aba7`  
**Target Implementation:** Mission 05.10-B (Subject to Product Owner Approval)  
**Classification:** Engineering Roadmap & Technical Specifications  

---

## 1. Executive Summary

This roadmap establishes the phased engineering plan to remediate the architectural and integration defects identified during the Mission 05.10-A forensic audit.

The plan is divided into four priority tiers:
- **P0: Fundamental Integration Defects (Release Blockers):** Fixes the upstream disconnect between `FormAssistExtractor` and `labelOverrides`, eliminates triplicate form duplication, sanitizes conversational AI descriptions into clean labels, and enables `DomRemediator` to auto-remediate form controls.
- **P1: Map Quality & Correctness:** Reconciles the required metadata conflict, fixes the interaction issue count aggregation gap (6 vs. 8), and clarifies the reporting distinction between Layer 1 image alt findings and Layer 2 vision findings.
- **P2: Remediation Capability Expansion:** Implements `aria-required` injection and provides visual inspection badges for sighted auditors.
- **P3: Scalability & Enterprise Hardening:** Implements signed bootstrap tokens, dynamic CORS tenant resolution, and cache invalidation.

> **CRITICAL EXECUTION RULE:** As mandated by Mission 05.10-A, **no code modifications have been made during this audit**. All specifications below are prepared for implementation in Mission 05.10-B upon Product Owner approval.

---

## 2. Priority Roadmap Overview

```mermaid
flowchart TD
    subgraph P0["P0: Fundamental Integration Defects (Release Blockers)"]
        P0_1["P0-1: Form Assist to labelOverrides Bridge"]
        P0_2["P0-2: Form Container Scope Deduplication"]
        P0_3["P0-3: AI Label Sanitization Engine"]
        P0_4["P0-4: Widget DomRemediator Form Ingestion"]
    end

    subgraph P1["P1: Map Quality & Reporting Correctness"]
        P1_1["P1-1: Required State Reconciliation"]
        P1_2["P1-2: Interaction Trace Metric Aggregation Fix"]
        P1_3["P1-3: Vision Findings Reporting Clarity"]
    end

    subgraph P2["P2: Capability Expansion"]
        P2_1["P2-1: aria-required Remediation"]
        P2_2["P2-2: Select & Checkbox Accessible Naming"]
        P2_3["P2-3: Sighted Audit Visual Highlights"]
    end

    subgraph P3["P3: Enterprise Hardening & Security"]
        P3_1["P3-1: Signed Bootstrap Tokens"]
        P3_2["P3-2: Dynamic CORS Tenant Allowlisting"]
        P3_3["P3-3: Webhook Cache Invalidation"]
    end

    P0 --> P1 --> P2 --> P3
```

---

## 3. Detailed Specifications for P0 (Release Blockers)

### P0-1: Form Assist to `labelOverrides` Bridge
- **Problem:** `AssistiveMapGenerator` saves form fields exclusively into `map.forms`. `map.labelOverrides` is only populated from `visionFindings` of kind `clickable_unlabeled`. Because form inputs are not icon-buttons, `labelOverrides` is saved as empty `{}`.
- **Affected Files:**
  - `apps/scanner/src/assistive/assistive-map-generator.ts`
- **Specification:**
  In `AssistiveMapGenerator.generateAssistiveMap()`, after `processForms()` completes:
  1. Iterate over all extracted form fields in `map.forms`.
  2. For each field lacking an accessible name in the DOM:
     - Check if `field.label` has a high or medium confidence label from DOM heuristics or AI Vision.
     - Add an entry to `map.labelOverrides[field.selector]` with:
       ```typescript
       map.labelOverrides[field.selector] = {
         selector: field.selector,
         label: cleanSanitizedLabel,
         confidence: field.labelSource === 'dom' ? 'high' : 'medium',
         source: field.labelSource === 'dom' ? 'dom' : (field.labelSource === 'openai' ? 'openai' : 'gemini'),
         safetyNote: field.labelSource !== 'dom' ? 'AI-generated label - verify accuracy' : undefined,
       };
       ```
  3. Increment telemetry: `labelOverridesAttempted` and `labelOverridesSucceeded`.
- **Dependencies:** P0-3 (Sanitization).
- **Required Tests:** Unit tests in `apps/scanner/src/assistive/assistive-map.test.ts` verifying that form inputs appear in `map.labelOverrides`.
- **Risk:** Low. Additive change that directly unblocks `DomRemediator`.

---

### P0-2: Form Container Scope Deduplication
- **Problem:** `findFormLikeContainers` in `form-assist-extractor.ts` checks `!container.closest('form')`, but does not check if the container is an ancestor of a `<form>`. Consequently, `.page-container` and `#assistance-block` duplicate `<form id="assistance-form-bad">`.
- **Affected Files:**
  - `apps/scanner/src/assistive/form-assist-extractor.ts`
- **Specification:**
  Update `findFormLikeContainers()`:
  ```typescript
  // 1. Exclude any container that CONTAINS a <form> element
  if (container.querySelector('form')) {
    continue;
  }

  // 2. Exclude any container that CONTAINS another already-accepted container (outer wraps inner)
  // 3. Exclude any container that is INSIDE an already-accepted container
  ```
  Ensure that when multiple semantic containers overlap, only the most specific, innermost container is retained.
- **Dependencies:** None.
- **Required Tests:** Test with nested containers and verify that exactly 1 form plan is extracted for Bad DOM, containing 4 fields.
- **Risk:** Extremely low. Eliminates redundant duplicate data over the wire.

---

### P0-3: AI Label Sanitization Engine
- **Problem:** AI models return conversational observations (e.g. *"Appears to show a form field labeled Full Legal Name..."*) rather than concise, drop-in accessible names.
- **Affected Files:**
  - `apps/scanner/src/assistive/form-assist-extractor.ts`
  - `apps/scanner/src/assistive/assistive-map-generator.ts`
- **Specification:**
  Create a deterministic label sanitizer:
  ```typescript
  export function sanitizeAccessibleName(rawLabel: string): string {
    let clean = rawLabel.trim();
    // Strip common AI filler prefixes
    clean = clean.replace(/^(appears to (show|be)|image showing|field for|input for|a form field labeled|labeled as|labeled)\s+/i, '');
    clean = clean.replace(/\s*\((required|optional|field)\)$/i, '');
    clean = clean.replace(/[*:]+$/, '').trim();
    return clean;
  }
  ```
  Apply this sanitizer to all labels before inserting them into `FormField.label` and `map.labelOverrides`.
- **Dependencies:** None.
- **Required Tests:** Unit tests with 10+ common conversational AI phrases verifying they normalize to clean labels (e.g. `"Full Legal Name"`).
- **Risk:** Low. Significantly improves screen-reader user experience.

---

### P0-4: Widget `DomRemediator` Form Ingestion
- **Problem:** `DomRemediator` currently only inspects `currentMap.labelOverrides` and `currentMap.imageDescriptions`. It does not ingest `currentMap.forms`.
- **Affected Files:**
  - `apps/widget/src/core/dom-remediator.ts`
- **Specification:**
  In `DomRemediator.apply()`:
  1. If `currentMap.forms` exists, extract high/medium confidence field labels and remediate any unlabeled inputs via `remediateControlLabel()`.
  2. In `GuidedFormAssistant` (`apps/widget/src/components/guided-form-assistant.ts:143-174`), check both `currentMap.labelOverrides` AND `currentMap.forms` when discovering field labels.
- **Dependencies:** P0-1.
- **Required Tests:** Vitest unit tests in `apps/widget/test/guided-form-assistant.test.ts` and `apps/widget/test/dom-remediator.test.ts`. Browser acceptance tests on Bad DOM verifying `#bad-name-input` gains `aria-label="Full Legal Name"`.
- **Risk:** Minimal. Governed by existing `hasAuthoredAccessibleName()` safety checks.

---

## 4. Detailed Specifications for P1 (Quality & Correctness)

### P1-1: Required State Inconsistency Reconciliation
- **Problem:** Structured metadata reports `required: false` while conversational AI text reports "Required", confusing users and auditors.
- **Affected Files:**
  - `apps/scanner/src/assistive/form-assist-extractor.ts`
- **Specification:**
  1. Preserve `field.required: boolean` as the **deterministic DOM state** (must reflect native HTML/ARIA attributes).
  2. Introduce `field.inferredRequired?: boolean` to record when visual asterisks (`*`) or AI visual context indicate the field was intended to be required.
  3. Ensure conversational descriptions never override `field.required`.
- **Dependencies:** P0-3.
- **Required Tests:** Verify Bad DOM inputs produce `required: false` and `inferredRequired: true`.
- **Risk:** Low. Restores clarity and truth in metadata.

---

### P1-2: Interaction Trace Metric Aggregation Fix
- **Problem:** The summary banner displays `6 issues` based on `artifact.issues.length`, but the database and detailed report show `8 findings` due to 2 additional findings from OpenAI Analyst.
- **Affected Files:**
  - `apps/scanner/src/utils/analysis-agent-summary.ts`
  - `apps/scanner/src/db/scan-repository.ts`
- **Specification:**
  Update `summarizeArtifact()`:
  When agent findings have been enriched by the OpenAI Analyst, the summary must report the total reconciled count:
  `"${stepCount} steps, ${probeAttemptCount} probes attempted, ${totalAgentFindings} issues"`.
  Ensure that when analyst findings are appended, the summary artifact is updated to maintain 100% mathematical consistency across summary cards, detailed tables, and PDF/Excel exports.
- **Dependencies:** None.
- **Required Tests:** Regression test in `apps/scanner/src/utils/analysis-agent-summary.test.ts`.
- **Risk:** None. Fixes reporting discrepancy.

---

### P1-3: Vision Findings Reporting Clarity
- **Problem:** Dashboard users assume that "Vision findings: 0" means vision analysis failed, when in reality images are evaluated by Layer 1 rules and Layer 3 image enrichment.
- **Affected Files:**
  - `apps/report-ui/src/pages/ScanDetailPage.tsx`
  - `apps/scanner/src/services/excel-report-generator.ts`
- **Specification:**
  Add a dedicated explanatory metric or tooltip in the report UI:
  *"Vision analysis evaluated 1 image candidate for descriptive enrichment. Layer 2 detected 0 interactive visual violations."*
- **Dependencies:** None.
- **Risk:** None. Pure UI reporting improvement.

---

## 5. Detailed Specifications for P2 (Capability Expansion)

### P2-1: `aria-required` Auto-Remediation
- **Specification:** When `field.inferredRequired === true` and `field.required === false` on an unlabeled form field, `DomRemediator` safely applies `aria-required="true"` and tracks it with `data-raawi-remediated-required="true"`.
- **Target File:** `apps/widget/src/core/dom-remediator.ts`

### P2-2: Select & Checkbox Accessible Naming
- **Specification:** Expand `remediateControlLabel()` with specific handling for `<select>` and `<input type="checkbox">` elements, ensuring custom styled selects and consent boxes gain descriptive `aria-label` attributes.
- **Target File:** `apps/widget/src/core/dom-remediator.ts`

### P2-3: Sighted Audit Visual Highlights
- **Specification:** In development/testing environments or when an audit flag is enabled, apply a subtle CSS outline (e.g. `2px solid #10b981`) to remediated elements so that Product Owners and sighted testers can visually observe active remediations without opening browser DevTools.
- **Target File:** `apps/widget/src/components/panel.ts` & `apps/widget/src/core/dom-remediator.ts`

---

## 6. Detailed Specifications for P3 (Enterprise Hardening)

### P3-1: Signed Bootstrap Tokens
- **Specification:** Issue short-lived HMAC/JWT bootstrap tokens to host websites embedding the widget. Require the token in `Authorization` header for `GET /api/widget/page-package` to prevent unauthorized scraping of private enterprise site packages.
- **Target Files:** `apps/scanner/src/security/`, `apps/widget/src/core/api-client.ts`

### P3-2: Dynamic CORS Tenant Allowlisting
- **Specification:** Rather than requiring customer domains to be statically listed in `CORS_ORIGIN` environment variables, dynamically query `Property.domain` for the given `entityCode` during the CORS preflight check.
- **Target File:** `apps/scanner/src/security/cors-config.ts`

---

## 7. Implementation Plan for Mission 05.10-B

Upon Product Owner review and formal approval, Mission 05.10-B should be executed in three disciplined phases:

```mermaid
flowchart LR
    subgraph Phase1["Phase 1: Scanner & Generator"]
        A1["P0-2: Fix Container Deduplication"] --> A2["P0-3: Implement AI Label Sanitizer"]
        A2 --> A3["P0-1: Bridge Form Fields to labelOverrides"]
        A3 --> A4["Verify Scanner Unit & Fixture Tests"]
    end

    subgraph Phase2["Phase 2: Widget Runtime Integration"]
        B1["P0-4: Enhance DomRemediator to Ingest Forms"]
        B2["Update GuidedFormAssistant Label Resolution"]
        B3["Verify DomRemediator Unit Tests & Reversibility"]
    end

    subgraph Phase3["Phase 3: End-to-End Verification"]
        C1["Run Full Bad DOM Live Browser Acceptance Test"]
        C2["Confirm #bad-name-input, #bad-email-input Remediated"]
        C3["Confirm #fix-hero-img Remediated"]
        C4["Verify Hash Sync & Clean Working Tree"]
    end

    Phase1 --> Phase2 --> Phase3
```

---

## 8. Summary of Proposed Changes (Mission 05.10-B Scope)

| Priority | Module | File | Change Description |
|---|---|---|---|
| **P0** | Scanner | `apps/scanner/src/assistive/form-assist-extractor.ts` | Deduplicate form containers (check `!container.querySelector('form')`). Add label sanitizer. |
| **P0** | Scanner | `apps/scanner/src/assistive/assistive-map-generator.ts` | Project extracted form field labels into `map.labelOverrides` with proper provenance. |
| **P0** | Widget | `apps/widget/src/core/dom-remediator.ts` | Ingest `forms` in `apply()`, apply `aria-label` to unlabeled inputs. |
| **P0** | Widget | `apps/widget/src/components/guided-form-assistant.ts` | Query `forms` directly in addition to `labelOverrides`. |
| **P1** | Scanner | `apps/scanner/src/assistive/form-assist-extractor.ts` | Reconcile required flags (`inferredRequired: true`). |
| **P1** | Scanner | `apps/scanner/src/utils/analysis-agent-summary.ts` | Align interaction trace summary count with enriched database findings. |

**Final Recommendation:** Proceed with Mission 05.10-B implementation following formal review and acceptance of this roadmap by the Product Owner.
