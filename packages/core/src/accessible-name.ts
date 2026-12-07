/**
 * W3C-aligned Accessible Name and Description Computation for Raawi X Widget
 * 
 * Computes accessible names and descriptions following W3C Accessible Name and Description
 * Computation (AccName) 1.2 rules without heavy external dependencies.
 * 
 * Key Highlights:
 * - aria-labelledby precedence with multi-ID reference resolution and cycle prevention
 * - aria-label precedence
 * - Native HTML labeling (<label for>, enclosing <label>, <caption>, <legend>, <figcaption>, alt, placeholder)
 * - Subtree text extraction for naturally named roles (headings, buttons, links, table headers)
 * - Clean whitespace normalization and empty/decorative alt recognition
 */

export interface AccessibleNameResult {
  name: string;
  source:
    | 'aria-labelledby'
    | 'aria-label'
    | 'native-label'
    | 'alt'
    | 'caption'
    | 'legend'
    | 'title'
    | 'subtree'
    | 'placeholder'
    | 'none';
}

export interface AccessibleDescriptionResult {
  description: string;
  source: 'aria-describedby' | 'title' | 'none';
}

/**
 * Extracts subtree text while excluding descendants hidden with aria-hidden="true".
 * Note: explicit aria-labelledby references bypass this when resolving referenced IDs directly.
 */
function extractVisibleSubtreeText(root: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      if (node.textContent) parts.push(node.textContent);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (el !== root && el.getAttribute('aria-hidden') === 'true') {
      return;
    }
    const children = el.childNodes;
    for (let i = 0; i < children.length; i++) {
      walk(children[i]);
    }
  };
  walk(root);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/**
 * Computes the accessible name of an HTML element.
 */
export function computeAccessibleName(
  element: HTMLElement | null,
  rootDoc: Document = typeof document !== 'undefined' ? document : (null as any),
  visitedIds: Set<string> = new Set()
): AccessibleNameResult {
  if (!element || !rootDoc) {
    return { name: '', source: 'none' };
  }

  // 1. Priority 1: aria-labelledby (highest precedence)
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy && labelledBy.trim().length > 0) {
    const ids = labelledBy.trim().split(/\s+/);
    const textParts: string[] = [];

    for (const id of ids) {
      if (visitedIds.has(id)) continue;
      const refEl = rootDoc.getElementById(id);
      if (refEl) {
        visitedIds.add(id);
        const subResult = computeAccessibleName(refEl, rootDoc, visitedIds);
        const text = subResult.name.trim();
        if (text) {
          textParts.push(text);
        } else {
          const directText = (refEl.textContent || '').replace(/\s+/g, ' ').trim();
          if (directText) textParts.push(directText);
        }
      }
    }

    if (textParts.length > 0) {
      return { name: textParts.join(' ').trim(), source: 'aria-labelledby' };
    }
  }

  // 2. Priority 2: aria-label
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim().length > 0) {
    return { name: ariaLabel.trim(), source: 'aria-label' };
  }

  const tagName = element.tagName.toUpperCase();

  // 3. Priority 3: Native HTML labeling
  // Form input controls
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    // A. Explicit <label for="elementId">
    if (element.id) {
      const explicitLabel = rootDoc.querySelector(`label[for="${element.id}"]`);
      if (explicitLabel) {
        const text = (explicitLabel.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) return { name: text, source: 'native-label' };
      }
    }

    // B. Enclosing <label>
    const enclosingLabel = element.closest('label');
    if (enclosingLabel) {
      // Clone label and remove this input to avoid duplication
      const clone = enclosingLabel.cloneNode(true) as HTMLElement;
      const innerInput = clone.querySelector(tagName.toLowerCase());
      if (innerInput) innerInput.remove();
      const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return { name: text, source: 'native-label' };
    }

    // C. Special input types with value or alt
    if (tagName === 'INPUT') {
      const inputEl = element as HTMLInputElement;
      const type = (inputEl.type || 'text').toLowerCase();
      if (['button', 'submit', 'reset'].includes(type) && inputEl.value) {
        return { name: inputEl.value.trim(), source: 'native-label' };
      }
      if (type === 'image' && inputEl.alt) {
        return { name: inputEl.alt.trim(), source: 'alt' };
      }
    }

    // D. Placeholder as fallback accessible name if no other label
    const placeholder = (element as HTMLInputElement).placeholder;
    if (placeholder && placeholder.trim().length > 0) {
      return { name: placeholder.trim(), source: 'placeholder' };
    }
  }

  // Image elements
  if (tagName === 'IMG') {
    if (element.hasAttribute('alt')) {
      const alt = element.getAttribute('alt') || '';
      return { name: alt.trim(), source: 'alt' };
    }
  }

  // Fieldset with <legend>
  if (tagName === 'FIELDSET') {
    const legend = element.querySelector(':scope > legend');
    if (legend) {
      const text = (legend.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return { name: text, source: 'legend' };
    }
  }

  // Table with <caption>
  if (tagName === 'TABLE') {
    const caption = element.querySelector(':scope > caption');
    if (caption) {
      const text = (caption.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return { name: text, source: 'caption' };
    }
    const summary = element.getAttribute('summary');
    if (summary && summary.trim().length > 0) {
      return { name: summary.trim(), source: 'caption' };
    }
  }

  // Figure with <figcaption>
  if (tagName === 'FIGURE') {
    const figcaption = element.querySelector(':scope > figcaption');
    if (figcaption) {
      const text = (figcaption.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return { name: text, source: 'caption' };
    }
  }

  // SVG with <title>
  if (tagName === 'SVG') {
    const titleEl = element.querySelector('title');
    if (titleEl) {
      const text = (titleEl.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return { name: text, source: 'title' };
    }
  }

  // 4. Priority 4: Subtree text content for naturally named interactive elements
  const isNaturallySubtreeNamed = [
    'A',
    'BUTTON',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'TH',
    'SUMMARY',
    'OPTION',
  ].includes(tagName);

  if (isNaturallySubtreeNamed) {
    const text = extractVisibleSubtreeText(element);
    if (text) {
      return { name: text, source: 'subtree' };
    }
  }

  // 5. Priority 5: Title attribute fallback
  const title = element.getAttribute('title');
  if (title && title.trim().length > 0) {
    return { name: title.trim(), source: 'title' };
  }

  // 6. Generic subtree text fallback for non-container text nodes
  const genericText = extractVisibleSubtreeText(element);
  if (genericText && ['P', 'SPAN', 'LI', 'BLOCKQUOTE', 'CITE', 'TIME', 'LABEL', 'B', 'STRONG', 'EM', 'I'].includes(tagName)) {
    return { name: genericText, source: 'subtree' };
  }

  return { name: '', source: 'none' };
}

/**
 * Computes accessible description following aria-describedby and title fallback rules.
 */
export function computeAccessibleDescription(
  element: HTMLElement | null,
  rootDoc: Document = typeof document !== 'undefined' ? document : (null as any),
  nameSource?: string
): AccessibleDescriptionResult {
  if (!element || !rootDoc) {
    return { description: '', source: 'none' };
  }

  // 1. Priority 1: aria-describedby
  const describedBy = element.getAttribute('aria-describedby');
  if (describedBy && describedBy.trim().length > 0) {
    const ids = describedBy.trim().split(/\s+/);
    const textParts: string[] = [];

    for (const id of ids) {
      const refEl = rootDoc.getElementById(id);
      if (refEl) {
        const text = (refEl.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) textParts.push(text);
      }
    }

    if (textParts.length > 0) {
      return { description: textParts.join(' ').trim(), source: 'aria-describedby' };
    }
  }

  // 2. Priority 2: title attribute (only if not already used as accessible name)
  const title = element.getAttribute('title');
  if (title && title.trim().length > 0 && nameSource !== 'title') {
    return { description: title.trim(), source: 'title' };
  }

  return { description: '', source: 'none' };
}
