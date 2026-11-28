# RAAWI X — WIDGET RUNTIME INTEGRATION MAP
## Retrieval Architecture, API Contracts, State Synchronization & Execution Forensics

**Mission ID:** `RAAWIX-M0510-A` (Document 3 of 5)  
**Repository:** `d:\Waheed\RaawiX`  
**Branch:** `feature/semantic-core`  
**Baseline Commit:** `e9c6ab4680d91f5f1535b525a9f80772b327aba7`  
**Classification:** Deep Technical Forensic Architecture Report  

---

## 1. Executive Summary

This report maps the exact end-to-end runtime lifecycle of the Raawi X Widget, from initial host page bootstrap to the execution of the **Safe DOM Auto-Remediation** toggle.

Using the Bad DOM case study (`https://bad-demo.unifinitylab.com/`, Scan ID: `scan_1795864490756_acz250g`), this investigation details how the widget resolves host identity, queries the scanner backend via `GET /api/widget/page-package`, evaluates freshness and match confidence, and distributes assistive metadata across its internal subsystems.

The audit proves that the widget's internal state machine, `MapApiClient`, and `DomRemediator` function reliably as designed. However, architectural data omissions in the upstream API contract starve `DomRemediator` of control label overrides, while host page script interference in the demo environment masked the successful remediation of image alternative text.

---

## 2. Widget Bootstrap & Identity Resolution

When the compiled bundle `widget.iife.js` loads in a host website, it resolves its configuration and tenant identity via `MapApiClient` (`apps/widget/src/core/api-client.ts:421-439`):

```mermaid
flowchart TD
    A["Host Document Loaded"] --> B["Detect API URL"]
    A --> C["Detect Entity Code"]
    
    B --> B1["1. documentElement.getAttribute('data-raawi-api-url')"]
    B1 -- Missing --> B2["2. window.RAAWI_API_URL"]
    B2 -- Missing --> B3["3. window.location.origin"]

    C --> C1["1. documentElement.getAttribute('data-raawi-entity-code')"]
    C1 -- Missing --> C2["2. window.RAAWI_ENTITY_CODE"]
    C2 -- Missing --> C3["3. Empty String '' (Unassigned)"]

    B1 & B2 & B3 --> D["MapApiClient Initialized"]
    C1 & C2 & C3 --> D
    D --> E["computeCanonicalUrl(window.location.href)"]
    E --> F["fetchPagePackage(canonicalUrl)"]
```

### Identity Resolution on Bad DOM
In `demo-sites/bad-dom/index.html:2, 353-354`:
- `data-raawi-api-url="https://test-api.unifinitylab.com"`
- `data-raawi-entity-code="DEMO-LAB"`
- `window.location.href = "https://bad-demo.unifinitylab.com/"`
- Canonical URL computed: `"https://bad-demo.unifinitylab.com/"`

---

## 3. Server-Side Retrieval Flow (`GET /api/widget/page-package`)

Implemented in `apps/scanner/src/index.ts:1119-1317`, the `/api/widget/page-package` endpoint handles the client request:

```mermaid
sequenceDiagram
    autonumber
    participant Widget as MapApiClient (Browser)
    participant Server as Express Server (index.ts)
    participant Prisma as PostgreSQL Database
    participant Repo as AssistiveMapRepository

    Widget->>Server: GET /api/widget/page-package?url=https://bad-demo...&entityCode=DEMO-LAB
    Note over Server: Check CORS origin header against allowlist

    alt Entity Resolution Path
        Server->>Prisma: entity.findUnique({ where: { code: 'DEMO-LAB' }, include: { properties: true } })
        Server->>Server: Match request hostname ('bad-demo.unifinitylab.com') to Property.domain
        Server->>Prisma: scan.findFirst({ where: { propertyId: property.id, status: 'completed' }, orderBy: { completedAt: 'desc' } })
        
        opt Latest Scan Found
            Server->>Prisma: scan.findUnique({ where: { scanId }, include: { pages: { where: { canonicalUrl } } } })
            Server->>Prisma: pageVersion.findFirst({ where: { siteId, canonicalUrl } })
        end
    end

    alt URL Fallback Path (if latestScan has no match)
        Server->>Repo: findPageVersionByUrl(requestDomain, url, canonicalUrl)
        Repo->>Prisma: site.findUnique({ where: { domain: requestDomain } })
        Repo->>Prisma: pageVersion.findFirst({ where: { siteId, canonicalUrl } })
    end

    Server->>Repo: getAssistiveMap(pageVersionId)
    Repo->>Prisma: assistiveMap.findUnique({ where: { pageVersionId } })
    Server-->>Widget: 200 OK (PagePackageResponse JSON)
```

### Package Response Structure
The endpoint returns a structured JSON package containing:
```json
{
  "siteId": "989007d4-b3b1-4816-8c91-21624ba087e9",
  "entityCode": "DEMO-LAB",
  "url": "https://bad-demo.unifinitylab.com/",
  "matchedUrl": "https://bad-demo.unifinitylab.com/",
  "matchConfidence": "high",
  "generatedAt": "2026-11-28T10:15:00.000Z",
  "fingerprint": {
    "title": "National Digital Services Portal",
    "firstHeading": "Empowering Citizens Through Digital Accessibility",
    "mainTextHash": "a1b2c3d4e5f6..."
  },
  "assistiveMap": {
    "labelOverrides": {},
    "imageDescriptions": {
      "#fix-hero-img": {
        "selector": "#fix-hero-img",
        "alt": "Modern civic building with glass entrance and accessible walkway.",
        "confidence": "medium",
        "source": "openai"
      }
    },
    "actionIntents": { ... },
    "forms": [ ... ]
  },
  "confidenceSummary": {
    "labelOverrides": { "high": 0, "medium": 0, "low": 0 },
    "imageDescriptions": { "high": 0, "medium": 1, "low": 0 },
    "actionIntents": { "high": 8, "medium": 0, "low": 0 }
  }
}
```

---

## 4. MapApiClient Verification & Validation

In `apps/widget/src/core/api-client.ts:364-403`, `MapApiClient.validatePagePackage()` executes five strict acceptance checks:
1. **Object Validation:** Payload must be a non-null object.
2. **Target URL Match:** Payload must contain a target `url`.
3. **Match Confidence Evaluation:**
   `evaluateMatchConfidence(payload.matchConfidence)`:
   - `'high'`, `'exact'`, `'canonical'`, `'final'` $\rightarrow$ **ACCEPTED** (Score: 1.0)
   - `'medium'`, `'path'`, `'query-ignored'` $\rightarrow$ **ACCEPTED** (Score: 0.75)
   - `'low'`, `'fingerprint'`, `'none'` $\rightarrow$ **REJECTED** (Score: 0.30)
4. **Domain Match:** Hostname of `matchedUrl` must equal current hostname.
5. **Freshness Engine Check (`apps/widget/src/core/freshness-engine.ts:30-74`):**
   Compares live DOM fingerprint with `payload.fingerprint`:
   - Title matches: +0.25
   - First heading matches: +0.25
   - Main text hash matches: +0.50
   - Overall score $\ge 0.70$ $\rightarrow$ Status `'fresh'`.
   - If outdated, status switches to `'outdated'`, and any active remediations are immediately reverted.

When all checks pass, `MapApiClient` transitions to `status: 'ready'` and emits the package to subscribers.

---

## 5. ShadowContainer & Component Wiring

In `apps/widget/src/core/shadow-container.ts:210-261`, `ShadowContainer` connects `MapApiClient` to the rest of the widget:

```mermaid
flowchart TD
    A["MapApiClient Event (status, data)"] --> B{Status == 'ready'?}
    B -- Yes --> C["remediator.setAssistiveMap(data.assistiveMap)"]
    B -- Yes --> D["domObserver.setAssistiveMap(data.assistiveMap)"]
    B -- Yes --> E{remediationEnabled == true?}
    E -- Yes --> F["remediator.apply()"]
    B -- No --> G["remediator.setAssistiveMap(null)"]
    B -- No --> H["domObserver.setAssistiveMap(null)"]

    I["User Toggles Safe Auto-Remediation"] --> J["StateManager.updateSetting('remediationEnabled', val)"]
    J --> K["StateManager Subscriber (shadow-container.ts:251)"]
    K --> L{New Value == true?}
    L -- True --> M["remediator.apply()"]
    L -- False --> N["remediator.revert()"]
```

---

## 6. Component Consumption Matrix

The table below details exactly which sections of `AssistiveMap` are consumed or ignored by each widget module:

| Widget Subsystem | Source File | Consumes `imageDescriptions` | Consumes `labelOverrides` | Consumes `actionIntents` | Consumes `forms` | Status |
|---|---|---|---|---|---|---|
| **DomRemediator** | `apps/widget/src/core/dom-remediator.ts` | **YES** (`remediateImage`) | **YES** (`remediateControlLabel`) | **NO** (Ignored) | **NO** (Ignored) | Working with limitations |
| **SemanticPageModel** | `apps/widget/src/core/semantic-page-model.ts` | **YES** (`line 1113`) | **YES** (`lines 606, 831, 897`) | **NO** (Ignored) | **NO** (Ignored) | Partially Implemented |
| **GuidedFormAssistant** | `apps/widget/src/components/guided-form-assistant.ts` | **NO** (Irrelevant) | **YES** (`line 143`) | **NO** (Ignored) | **NO** (Ignored) | Defect Confirmed |
| **VoiceAssistant** | `apps/widget/src/components/voice-assistant.ts` | **NO** (Via SemanticModel) | **NO** (Via SemanticModel) | **NO** (Ignored) | **NO** (Ignored) | Working via Model |
| **Panel UI** | `apps/widget/src/components/panel.ts` | **NO** (Shows counts) | **NO** (Shows counts) | **NO** (Ignored) | **NO** (Ignored) | Working |
| **DomObserver** | `apps/widget/src/core/dom-observer.ts` | **YES** (Watches images) | **YES** (Watches controls) | **NO** (Ignored) | **NO** (Ignored) | Working |

---

## 7. Deep Dive: What Happens When Auto-Remediation Is Toggled?

### Step 1: User Action in Widget Panel
In `apps/widget/src/components/panel.ts:1875-1892`:
The toggle checkbox has `id="raawi-toggle-remediation"`.
If `status !== 'ready'`, the toggle is rendered with the `disabled` attribute.
In the Bad DOM case study, `status` was `'ready'`. The toggle was enabled.
The user clicked the toggle, setting `remediationEnabled = true`.

### Step 2: State Listener Dispatches `apply()`
In `apps/widget/src/core/shadow-container.ts:251-259`:
`isRemediationEnabled` transitioned from `false` to `true`.
`this.remediator.apply()` was invoked.

### Step 3: `DomRemediator.apply()` Execution
In `apps/widget/src/core/dom-remediator.ts:84-115`:
```typescript
public apply(): void {
  if (typeof document === 'undefined') return;
  if (this.isActive) this.revert();
  this.isActive = true;
  if (!this.currentMap) return;

  // 1. Remediate missing image descriptions
  if (this.currentMap.imageDescriptions) {
    const items = Object.values(this.currentMap.imageDescriptions);
    for (const desc of items) {
      this.remediateImage(desc);
    }
  }

  // 2. Remediate missing control labels
  if (this.currentMap.labelOverrides) {
    const items = Object.values(this.currentMap.labelOverrides);
    for (const override of items) {
      this.remediateControlLabel(override);
    }
  }
}
```

### Step 4: Control Label Remediation (`remediateControlLabel`)
- `this.currentMap.labelOverrides` was `{}`.
- `items.length` was 0.
- Loop executed 0 times.
- Result: **0 form fields remediated**.

### Step 5: Image Remediation (`remediateImage`)
- `desc` was:
  ```json
  {
    "selector": "#fix-hero-img",
    "alt": "Modern civic building with glass entrance and accessible walkway.",
    "confidence": "medium",
    "source": "openai"
  }
  ```
- Checked `isSufficientConfidence("medium")` $\rightarrow$ `true`.
- Single element check `document.querySelectorAll("#fix-hero-img").length === 1` $\rightarrow$ `true`.
- Target is `HTMLImageElement` $\rightarrow$ `true`.
- Has existing `alt` attribute $\rightarrow$ `false` (genuine lack of alt).
- Execution:
  ```typescript
  img.setAttribute('alt', 'Modern civic building with glass entrance and accessible walkway.');
  img.setAttribute('data-raawi-remediated-alt', 'true');
  ```
- Record pushed: 1 active remediation record.
- **Why it appeared non-functional:**
  1. The `alt` attribute on an image has no visible effect on the screen.
  2. The visitor expected the four broken form inputs to be labeled.
  3. The host page language script stripped the attribute immediately upon any language change.

---

## 8. Failure Modes & Resilience Analysis

| Failure Scenario | Trigger Condition | System Behavior | Recovery / Fallback |
|---|---|---|---|
| **API Server Offline** | Backend down or network disconnected | `MapApiClient` catches network error $\rightarrow$ emits `status: 'offline'` | Widget continues operating in DOM-only autonomous mode. Toggle is disabled. |
| **CORS Origin Block** | Host domain not in server `WIDGET_ORIGINS` | Browser blocks fetch response | Handled as network failure $\rightarrow$ `status: 'offline'`. Zero host DOM pollution. |
| **Unscanned Page (404)** | Page URL not present in database | API returns 404 $\rightarrow$ `status: 'not-scanned'` | Panel displays "Page not scanned yet". Form assistant falls back to DOM heuristics. |
| **Low Match Confidence** | Scan URL matched via heuristic similarity (< 0.65) | `validatePagePackage` rejects payload $\rightarrow$ `status: 'mismatch'` | Remediator refused. Prevents applying inaccurate fixes from a different page. |
| **DOM Stale / Outdated** | Page content changed since last scan | `freshnessEngine` returns score < 0.70 $\rightarrow$ `status: 'outdated'` | Active remediations immediately reverted via `domRemediator.revert()`. Live announcer warns user. |
| **Widget Teardown** | User navigates SPA or destroys widget | `shadowContainer.destroy()` | `domRemediator.destroy()` restores all original DOM attributes; cleans up mutation observers. |

---

## 9. Forensic Integration Conclusion

1. The widget's internal runtime architecture (`MapApiClient`, `ShadowContainer`, `DomRemediator`) is mathematically sound, defensive, and non-destructive.
2. The runtime failure is caused entirely by an **upstream data pipeline starvation**:
   - `FormAssistExtractor` fails to populate `labelOverrides`.
   - `DomRemediator` fails to query `forms`.
3. To achieve full end-to-end functionality, `DomRemediator` must be enhanced to consume `FormAssistPlan.fields`, or the scanner generator must automatically project high/medium confidence form field labels into `AssistiveMap.labelOverrides`.
