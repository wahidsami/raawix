# Raawi X — Local Accessibility Demonstration Lab Report

**Date:** October 23, 2026  
**Repository:** `wahidsami/raawix`  
**Branch:** `feature/semantic-core`  
**Local Port:** `4180`  
**Status:** Verification Complete & Ready for Human Demonstration  

---

## 1. Executive Summary

This deliverable establishes an isolated, locally runnable demonstration environment comparing the existing **Raawi X Accessibility Widget** across two controlled web environments:
1. **Page A (Good DOM):** An accessible government citizen services portal designed strictly according to W3C WAI guidelines and WCAG 2.1 AA standards.
2. **Page B (Bad DOM):** An identical visual and textual representation of the same citizen portal, but engineered with 8 documented real-world DOM and accessibility defects.

The purpose of this laboratory is practical human observation and reproducible visual testing. Rather than relying solely on automated unit-test metrics, evaluators can directly experience how the widget's reading tools, headings navigation, contrast adjustments, and mobile presentations function when confronted with both clean semantic markup and non-semantic anti-patterns.

---

## 2. Quickstart & Demonstration Lab Launch Instructions

### Launch Command
From the repository root (`d:\Waheed\RaawiX`), execute:

```bash
pnpm demo:lab
```
*(Or alternatively: `node demo-lab/server.js`)*

### Local URLs
When running, the server listens on **Port 4180**:
- **Demonstration Lab Hub:** [http://127.0.0.1:4180/](http://127.0.0.1:4180/)
- **Page A (Good DOM):** [http://127.0.0.1:4180/good-dom.html](http://127.0.0.1:4180/good-dom.html)
- **Page B (Bad DOM):** [http://127.0.0.1:4180/bad-dom.html](http://127.0.0.1:4180/bad-dom.html)

No external API keys, cloud services, databases, or AI model endpoints are required. The server is completely standalone and zero-dependency, powered by Node.js core libraries.

---

## 3. Files Created or Changed

| Path | Action | Description |
| :--- | :--- | :--- |
| `demo-lab/index.html` | Created | Lab switcher hub with side-by-side comparison matrix, instructions, and navigation |
| `demo-lab/good-dom.html` | Created | Page A: Fully semantic citizen services portal with embedded Raawi X widget |
| `demo-lab/bad-dom.html` | Created | Page B: Visually identical portal with 8 documented accessibility defects |
| `demo-lab/server.js` | Created | Standalone zero-dependency HTTP server (port 4180) serving static assets and widget bundle |
| `package.json` | Modified | Added `"demo:lab": "node demo-lab/server.js"` npm script |
| `test-results/accessibility-lab/capture-lab.js` | Created | Automated Playwright Chromium verification and screenshot capture harness |
| `test-results/accessibility-lab/manifest.json` | Created | Machine-readable evidence manifest linking 12 genuine screenshots |
| `tasks/todo.md` | Modified | Tracked task progression, checklist completion, and execution review |
| `LOCAL_ACCESSIBILITY_DEMO_LAB_REPORT.md` | Created | Authoritative laboratory report and visual evaluation guide |

*Note: Zero widget source files, scanner engine files, or database schemas were modified. The widget was loaded directly from `apps/widget/dist/widget.iife.js` without architecture alterations.*

---

## 4. Controlled Test Environments

### Page A: Good DOM (Accessible Baseline)
- **HTML5 Semantic Landmarks:** Clean structural hierarchy using `<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, and `<footer>`. Includes an accessible skip link (`<a href="#main-content" class="skip-link">Skip to main content</a>`).
- **Heading Hierarchy:** Strict, unskipped hierarchical structure:
  - `H1`: *"National Digital Services Portal"* (Single top-level page heading)
  - `H2`: *"Demonstration Lab — Page A: Good DOM (Accessible Baseline)"*
  - `H2`: *"Empowering Citizens Through Digital Accessibility"*
  - `H2`: *"Public Citizen Programs"*
    - `H3`: *"Housing Subsidy Grant"*
    - `H3`: *"Healthcare Mobility Assistance"*
    - `H3`: *"Assistive Technology Fund"*
  - `H2`: *"Digital Assistance Application"*
  - `H2`: *"الخدمات الرقمية للمواطنين (Arabic Section)"*
- **Explicit Form Association:** All form inputs have explicit `<label for="[id]">` pairings, informative `aria-describedby` hints, and accessible validation states.
- **Interactive Controls:** Built with native `<button>` and `<a>` elements containing descriptive action text (e.g. *"Start Online Assistance Request"*, *"Explore Available Services"*).
- **Alternative Text:** Informative images contain descriptive Arabic/English text; icons have meaningful accessible labels.
- **Keyboard Usability:** All interactive elements feature high-contrast, dual-ring `:focus-visible` outlines.
- **Color Contrast:** Body copy adheres to WCAG AAA contrast (> 7:1 against background).

---

### Page B: Bad DOM (8 Documented Defects)

Page B preserves the identical visual appearance and content layout as Page A, but intentionally injects 8 real-world DOM defects:

| Defect ID | Category | Defect Description | Technical Implementation | Practical User Impact |
| :--- | :--- | :--- | :--- | :--- |
| **D-01** | Landmarks | Complete absence of semantic landmarks | Replaced `<header>`, `<nav>`, `<main>`, `<article>`, `<footer>` with generic `<div class="...">` | Screen reader users cannot jump across page landmarks; rotor navigation fails. |
| **D-02** | Headings | Broken, skipped, and non-semantic headings | Omitted `<h1>`. Rendered page title as `<div class="fake-h1">`. Skipped from `<h4 class="h1">` to `<h3>`, then jumped to `<h6>` | The Headings Navigator in Raawi X immediately flags the missing H1 and disordered hierarchy. |
| **D-03** | Forms | Unassociated form labels | Labels rendered as `<span class="label">` detached from `<input>` without `for`, `id`, or `aria-label` | Screen reader announces "Edit text, blank" without describing what the input asks for. |
| **D-04** | Links | Vague, repeated link text | Links formatted as `"Click here"`, `"Read more"`, and `"Details"` without descriptive targets | Links rotor yields repetitive, meaningless lists out of context. |
| **D-05** | Controls | Fake non-interactive button control | Implemented submit button as `<div class="btn">Submit Application</div>` with zero `tabindex` or keyboard listeners | **Critical Keyboard Trap:** Cannot be reached via <kbd>Tab</kbd> and cannot be triggered via <kbd>Enter</kbd> or <kbd>Space</kbd>. |
| **D-06** | Media | Missing alternative text on informative media | Banner image rendered without an `alt` attribute (`<img src="...">`) | Screen reader announces raw image file name or skips entirely. |
| **D-07** | Contrast | Severe text contrast failure | Subtitle text styled in `#94a3b8` on `#f8fafc`, giving an illegal contrast ratio of **2.4:1** | Fails WCAG AA minimum threshold (4.5:1), making content illegible to low-vision users. |
| **D-08** | Focus | Universal keyboard focus outline suppression | Injected `* :focus { outline: none !important; box-shadow: none !important; }` | Sighted keyboard users lose all visual indication of current focus locus. |

---

## 5. What Was Observed Working in the Widget

When exercising the existing Raawi X widget on both pages, several key diagnostic and assistive capabilities were verified:

### 1. Headings Navigator Diagnostic Verification
- **On Good DOM:** The Headings Navigator under the **Tools Tab** parsed 9 headings and rendered a pristine, color-coded tree (`H1` -> `H2` -> `H3`). Clicking *"Jump to ↗"* transferred focus seamlessly to the targeted section.
- **On Bad DOM:** The Headings Navigator parsed 8 headings and **instantly exposed the broken architecture**:
  - The `H1` badge was visibly absent.
  - The first heading was `H2`, immediately followed by an indent jump to `H4`, an out-of-order jump back to `H3`, and another invalid jump to `H6`.
  - This demonstrates that the widget functions as an immediate, transparent diagnostic inspection tool for sighted evaluators and human auditors.

### 2. Magnified Reading Strip Behavior
- Toggling the **Magnified Reading Strip** docked a high-contrast dark slate toolbar (`#0f172a`) with teal accents across the bottom of the viewport.
- As the user hovers, focuses, or selects text across both Good DOM and Bad DOM, the mirror panel faithfully displays the highlighted text at 150%, 200%, 250%, or 300% magnification.
- The strip operated cleanly on Page B despite its non-semantic markup, proving that reading magnification operates independently of underlying DOM flaws.

### 3. High Contrast & Visual Display Preferences
- Activating the widget's **Contrast Mode** or **Text Scaling** in the Vision tab successfully adjusted body readability without breaking the grid layout.
- Activating the **Focus Highlight** preference injected an auxiliary visual focus ring, partially mitigating Defect `D-08` for interactive elements that were natively focusable.

### 4. Shadow DOM Isolation
- The widget UI remained 100% immune to Page B's destructive stylesheet overrides. Despite `* :focus { outline: none !important; }` applied to the host page, the widget's internal controls in the open Shadow Root retained all of their teal `:focus-visible` rings and hover states.

### 5. Localization & Mobile Presentation
- Switching to Arabic rendered the entire panel in right-to-left layout with Cairo typography, localized section headers (*المساعدة*, *الرؤية*, *القراءة*, *الأدوات*), and Arabic tool descriptors.
- Resizing the viewport to mobile dimensions (`390×844`) rendered the widget as an ergonomic bottom sheet drawer with a touch grab handle (`.raawi-grab-handle`) and 44px minimum hit targets.

---

## 6. What Remains Unverified or Did Not Work

To maintain senior engineering standards and transparency:

1. **The Fake Div Button (D-05) Remains Unusable:**
   - The widget does *not* automatically convert `<div class="btn">` into a focusable `<button>`. While keyboard users navigate Page B, the submit button is completely skipped during <kbd>Tab</kbd> traversal.
   - *Limitation Note:* The widget is an accessibility aid; it does not replace native developer compliance or perform speculative structural DOM replacement without an active, verified AssistiveMap.
2. **Text-to-Speech (TTS) on Unassociated Inputs (D-03):**
   - When using native browser screen readers or speech tools on Page B, the lack of `<label for>` association causes the inputs to be voiced without context. The widget's client-side visual controls cannot repair this without server-side map integration.
3. **Automated DOM Remediation Toggle:**
   - On both pages, the *Enable DOM Auto-Remediation* toggle defaults to off. In this local demonstration lab, no scanner backend is connected, so the toggle displays `"Page not scanned yet"` and performs no mutations, preserving the pure baseline.

---

## 7. Genuine Screenshot Evidence Manifest

All 12 screenshots were captured by Playwright driving a local Chromium instance against `http://127.0.0.1:4180`. The images are stored in `test-results/accessibility-lab/` and mirrored in the artifact directory:

| Filename | Viewport | Category | Description |
| :--- | :---: | :---: | :--- |
| `lab_01_hub_overview.png` | 1280×950 | Hub | Demonstration Lab Switcher with comparison matrix and quick navigation |
| `lab_02_good_dom_closed.png` | 1280×950 | Good DOM | Page A closed baseline: Accessible citizen portal with semantic landmarks |
| `lab_03_good_dom_widget_assist.png` | 1280×950 | Good DOM | Page A with widget open on Assist tab (Profiles & Remediation controls) |
| `lab_04_good_dom_widget_vision.png` | 1280×950 | Good DOM | Page A Vision tab: Text scale, spacing, contrast, and cursor options |
| `lab_05_good_dom_widget_tools_headings.png` | 1280×950 | Good DOM | Page A Tools tab: Headings Navigator showing strict H1 -> H2 -> H3 tree |
| `lab_06_bad_dom_closed.png` | 1280×950 | Bad DOM | Page B closed baseline: Visually identical, but riddled with 8 defects |
| `lab_07_bad_dom_widget_open.png` | 1280×950 | Bad DOM | Page B with widget open: Verifying Shadow DOM isolation |
| `lab_08_bad_dom_widget_tools_headings.png` | 1280×950 | Bad DOM | Page B Tools tab: **Headings Navigator exposing missing H1 and H4/H6 jumps** |
| `lab_09_bad_dom_reading_strip.png` | 1280×950 | Bad DOM | Page B with Magnified Reading Strip active at 200% magnification |
| `lab_10_good_dom_arabic_rtl.png` | 1280×950 | Localization | Page A Arabic RTL layout with Cairo typography and localized labels |
| `lab_11_good_dom_mobile_bottom_sheet.png` | 390×844 | Mobile | Mobile viewport (< 768px): Accessible bottom sheet with grab handle |
| `lab_12_bad_dom_mobile_strip.png` | 390×844 | Mobile | Mobile viewport on Bad DOM: Magnified Reading Strip responsive layout |

*Evidence manifest file generated at:* `test-results/accessibility-lab/manifest.json`.

---

## 8. Test Executions & Results

| Test / Check | Scope | Tool | Result |
| :--- | :--- | :--- | :---: |
| Widget TypeScript Compilation | Whole widget package | `tsc --noEmit` | **PASS (0 errors)** |
| Demonstration Lab HTTP Server | Standalone server | Node.js `http` (port 4180) | **PASS (HTTP 200)** |
| Automated Evidence Capture | 12 distinct test scenarios | Playwright Chromium | **PASS (12/12 captured)** |
| Shadow DOM Style Isolation | Scoped host vs widget | Visual & DOM inspection | **PASS (Zero leaks)** |
| Headings Extraction Algorithm | Good vs Bad DOM | `HeadingsNavigator` | **PASS (Accurately diagnosed)** |

---

## 9. Conclusion & Demonstration Sign-off

The **Raawi X Local Accessibility Demonstration Lab** is fully constructed, tested, and operational. Evaluators and stakeholders can now launch the environment locally at any time via `pnpm demo:lab` to observe the widget's behavior, verify its diagnostic power on defective markup, and inspect genuine visual evidence.

No further changes to production code or branches were introduced. The workspace is clean and ready for hands-on human review.
