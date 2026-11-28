/**
 * Canonical Runtime Semantic Page Model for Raawi X Widget (Mission 03)
 * 
 * Provides an authoritative, unified semantic tree constructed from:
 * 1. Live website DOM and native HTML semantics
 * 2. WCAG analysis and deterministic remediation
 * 3. AssistiveMap data (labelOverrides, imageDescriptions, actionIntents, forms)
 * 
 * The same model powers page reading, structural navigation, keyboard focus announcements,
 * and voice commands without competing representations.
 */

import { computeAccessibleName, computeAccessibleDescription } from './accessible-name';
import type { AssistiveMap, Locale } from './types';

export type SemanticRole =
  | 'heading'
  | 'landmark'
  | 'section'
  | 'paragraph'
  | 'list'
  | 'listitem'
  | 'table'
  | 'row'
  | 'cell'
  | 'header'
  | 'link'
  | 'button'
  | 'input'
  | 'checkbox'
  | 'radio'
  | 'combobox'
  | 'image'
  | 'dialog'
  | 'form'
  | 'generic'
  | 'card';

export type SemanticProvenance =
  | 'native-dom'
  | 'deterministic-remediation'
  | 'assistive-map'
  | 'ai-vision'
  | 'ai-context'
  | 'unknown';

export type SemanticConfidence = 'native' | 'repaired' | 'ai-enriched' | 'unknown';

export interface CardMetadata {
  title: string;
  description: string;
  actionText?: string;
  actionElement?: HTMLElement | null;
  index?: number;
  total?: number;
}

export interface TableCellMetadata {
  rowIndex: number;
  colIndex: number;
  rowSpan: number;
  colSpan: number;
  isHeader: boolean;
  headerText?: string;
}

export interface TableMetadata {
  caption?: string;
  rowCount: number;
  colCount: number;
  headers: string[];
  cells: TableCellMetadata[];
}

export interface ListMetadata {
  type: 'ordered' | 'unordered';
  totalItems: number;
  itemIndex?: number;
}

export interface FormControlMetadata {
  tag: string;
  inputType?: string;
  required: boolean;
  disabled: boolean;
  readOnly: boolean;
  checked?: boolean;
  expanded?: boolean;
  value?: string;
  placeholder?: string;
  invalid?: boolean;
  errorMessage?: string;
}

export interface SemanticNode {
  id: string; // stable session ID (e.g. "sem-node-1")
  role: SemanticRole;
  name: string;
  description: string;
  level?: number; // for headings 1-6
  landmarkType?: string; // main, navigation, banner, contentinfo, complementary, search, region
  selector?: string;
  element: HTMLElement | null;
  isFocusable: boolean;
  isActivatable: boolean;
  isHidden: boolean;
  provenance: SemanticProvenance;
  confidence: SemanticConfidence;
  tableData?: TableMetadata;
  listData?: ListMetadata;
  formData?: FormControlMetadata;
  cardData?: CardMetadata;
  children: SemanticNode[];
  parentId?: string;
}

export interface SemanticReadingSegment {
  id: string; // segment ID
  nodeId: string;
  role: SemanticRole;
  text: string; // visual text
  spokenText: { ar: string; en: string }; // optimized speech text
  element: HTMLElement | null;
  headingLevel?: number;
  isInteractive: boolean;
  cardData?: CardMetadata;
}

export interface SemanticPageModel {
  url: string;
  title: string;
  language: string;
  direction: 'rtl' | 'ltr';
  summary?: string;
  mainContentNode?: SemanticNode;
  nodes: SemanticNode[];
  headings: SemanticNode[];
  landmarks: SemanticNode[];
  links: SemanticNode[];
  buttons: SemanticNode[];
  formControls: SemanticNode[];
  tables: SemanticNode[];
  lists: SemanticNode[];
  images: SemanticNode[];
  cards?: SemanticNode[];
  readingSegments: SemanticReadingSegment[];
  stats: {
    headingsCount: number;
    landmarksCount: number;
    linksCount: number;
    buttonsCount: number;
    formsCount: number;
    tablesCount: number;
    listsCount: number;
    imagesCount: number;
    cardsCount?: number;
  };
  builtAt: number;
}

/**
 * Checks whether an element or any ancestor is hidden from assistive tech or visual display.
 */
export function isElementHidden(el: HTMLElement | null, rootDoc: Document): boolean {
  if (!el) return true;
  if (el.hasAttribute('hidden')) return true;
  if (el.getAttribute('aria-hidden') === 'true' && !el.hasAttribute('data-raawi-isolated')) return true;
  if (el.style.display === 'none' || el.style.visibility === 'hidden') return true;

  let parent = el.parentElement;
  while (parent && parent !== rootDoc.body && parent !== rootDoc.documentElement) {
    if (parent.hasAttribute('hidden')) return true;
    if (
      parent.getAttribute('aria-hidden') === 'true' &&
      !parent.hasAttribute('data-raawi-isolated') &&
      !(parent.parentElement === rootDoc.body && (parent as any).inert === true)
    ) {
      return true;
    }
    if (parent.style.display === 'none' || parent.style.visibility === 'hidden') return true;
    parent = parent.parentElement;
  }

  return false;
}

/**
 * Checks if an element belongs to the Raawi widget UI.
 */
export function isWidgetElement(el: HTMLElement | null): boolean {
  if (!el) return false;
  const tag = el.tagName ? el.tagName.toLowerCase() : '';
  if (tag === 'raawi-accessibility-widget') return true;

  // Check shadow root host to prevent elements inside Shadow DOM from being treated as host page
  const root = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
  const isShadow = root && (typeof ShadowRoot !== 'undefined' ? root instanceof ShadowRoot : (root as any).nodeType === 11);
  if (isShadow) {
    const host = (root as any).host;
    const hostTag = host?.tagName ? host.tagName.toLowerCase() : '';
    if (hostTag === 'raawi-accessibility-widget' || host?.id?.includes('widget') || host?.id?.includes('raawi')) return true;
  }

  if (typeof el.closest !== 'function') return false;

  return Boolean(
    el.closest('raawi-accessibility-widget') ||
      el.closest('.raawi-theme') ||
      el.closest('#raawi-accessibility-panel') ||
      el.closest('#raawi-widget-container') ||
      el.closest('.raawi-launcher-container') ||
      el.closest('.raawi-voice-assistant-dialog') ||
      el.closest('.raawi-voice-assistant-panel')
  );
}

/**
 * Derives a CSS selector for an element for AssistiveMap correlation.
 */
function getElementSelector(el: HTMLElement): string {
  if (el.id) return `#${el.id}`;
  const testId = el.getAttribute('data-testid');
  if (testId) return `[data-testid="${testId}"]`;
  const name = el.getAttribute('name');
  if (name && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
    return `${el.tagName.toLowerCase()}[name="${name}"]`;
  }
  return el.tagName.toLowerCase();
}

interface DetectedCard {
  element: HTMLElement;
  title: string;
  description: string;
  actionText?: string;
  actionElement?: HTMLElement | null;
  index: number;
  total: number;
  internalElements: HTMLElement[];
}

/**
 * Discovers and groups cards, tiles, and service listings (Mission 04.2-D).
 */
function findDetectedCards(rootDoc: Document): Map<HTMLElement, DetectedCard> {
  const cardMap = new Map<HTMLElement, DetectedCard>();
  if (!rootDoc || !rootDoc.body) return cardMap;

  // Filter out elements that are obviously internal sub-parts of a card
  const isInternalCardPart = (el: HTMLElement): boolean => {
    const tag = el.tagName ? el.tagName.toUpperCase() : '';
    if (['BUTTON', 'A', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'SPAN', 'IMG', 'INPUT', 'LABEL', 'SELECT', 'TEXTAREA'].includes(tag)) {
      return true;
    }
    const cls = (el.className || '').toString().toLowerCase();
    return /\b(title|heading|header|desc|description|summary|btn|button|action|footer|meta|badge|icon|tag)\b/.test(cls);
  };

  const candidateSelectors = [
    'article',
    '[role="article"]',
    '.card',
    '.service-card',
    '.service-box',
    '.service',
    '.tile',
    '.feature',
    '[class*="card"]',
    '[class*="tile"]',
    '[class*="service-item"]',
    '[class*="service_item"]',
    '[class*="feature-box"]',
  ];

  const parentContainerWrappers = Array.from(
    rootDoc.body.querySelectorAll<HTMLElement>(
      '.cards, .services, .features, .grid, [class*="cards"], [class*="services"], [class*="features"]'
    )
  );

  const potentialCardElements: HTMLElement[] = [];

  parentContainerWrappers.forEach((wrapper) => {
    if (isWidgetElement(wrapper) || isElementHidden(wrapper, rootDoc)) return;
    Array.from(wrapper.children).forEach((child) => {
      const el = child as HTMLElement;
      if (el && el.tagName && !isInternalCardPart(el) && !potentialCardElements.includes(el)) {
        potentialCardElements.push(el);
      }
    });
  });

  candidateSelectors.forEach((sel) => {
    try {
      const els = Array.from(rootDoc.body.querySelectorAll<HTMLElement>(sel));
      els.forEach((el) => {
        if (!isInternalCardPart(el) && !potentialCardElements.includes(el)) {
          potentialCardElements.push(el);
        }
      });
    } catch {
      // safe fallback if selector is invalid
    }
  });

  const validCards: DetectedCard[] = [];

  for (const container of potentialCardElements) {
    if (isWidgetElement(container) || isElementHidden(container, rootDoc)) continue;
    const tag = container.tagName.toUpperCase();
    if (['BODY', 'HTML', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE'].includes(tag)) continue;

    // 1. Identify Title Element
    let titleEl = container.querySelector<HTMLElement>(
      'h1, h2, h3, h4, h5, h6, [role="heading"], .card-title, [class*="title"], [class*="heading"], [class*="header"], strong, b'
    );
    if (!titleEl) {
      for (const child of Array.from(container.children)) {
        const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
        if (text && text.length >= 2 && text.length <= 100) {
          titleEl = child as HTMLElement;
          break;
        }
      }
    }

    const title = titleEl ? (titleEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (!title || title.length < 2 || title.length > 200) continue;

    // 2. Identify Action Element
    const actionEl = container.querySelector<HTMLElement>('button, a[href], [role="button"]');
    const actionText = actionEl
      ? (computeAccessibleName(actionEl, rootDoc).name || actionEl.textContent || '').replace(/\s+/g, ' ').trim()
      : undefined;

    // 3. Identify Description Text
    let desc = '';
    const descEl = container.querySelector<HTMLElement>(
      '.card-desc, [class*="desc"], [class*="description"], [class*="summary"], [class*="text"], [class*="body"], p'
    );
    if (descEl && descEl !== titleEl && descEl !== actionEl) {
      desc = (descEl.textContent || '').replace(/\s+/g, ' ').trim();
    } else {
      let fullText = (container.textContent || '').replace(/\s+/g, ' ').trim();
      if (title && fullText.includes(title)) {
        fullText = fullText.replace(title, '').trim();
      }
      if (actionText && fullText.includes(actionText)) {
        fullText = fullText.replace(actionText, '').trim();
      }
      desc = fullText;
    }

    if (!desc || desc.length < 2) continue;

    const internalElements = Array.from(container.querySelectorAll<HTMLElement>('*'));
    internalElements.push(container);

    validCards.push({
      element: container,
      title,
      description: desc,
      actionText,
      actionElement: actionEl,
      index: 1,
      total: 1,
      internalElements,
    });
  }

  // Filter out any container that contains another validCard (e.g. wrapper contains 3 cards)
  const leafValidCards = validCards.filter(
    (card) => !validCards.some((other) => other !== card && card.element.contains(other.element))
  );

  // Group sibling cards by parent element to compute 1-of-N index and total
  const groupedByParent = new Map<HTMLElement, DetectedCard[]>();
  for (const card of leafValidCards) {
    const parent = card.element.parentElement || rootDoc.body;
    if (!groupedByParent.has(parent)) {
      groupedByParent.set(parent, []);
    }
    groupedByParent.get(parent)!.push(card);
  }

  for (const group of groupedByParent.values()) {
    const total = group.length;
    group.forEach((card, idx) => {
      card.index = idx + 1;
      card.total = total;
      cardMap.set(card.element, card);
    });
  }

  return cardMap;
}

/**
 * Canonical Builder: Constructs SemanticPageModel from live DOM and AssistiveMap.
 */
export function buildSemanticPageModel(
  rootDoc: Document = typeof document !== 'undefined' ? document : (null as any),
  assistiveMap?: AssistiveMap | null
): SemanticPageModel {
  if (!rootDoc || !rootDoc.body) {
    return {
      url: typeof window !== 'undefined' ? window.location.href : '',
      title: rootDoc ? rootDoc.title || '' : '',
      language: 'ar',
      direction: 'rtl',
      nodes: [],
      headings: [],
      landmarks: [],
      links: [],
      buttons: [],
      formControls: [],
      tables: [],
      readingSegments: [],
      builtAt: Date.now(),
    };
  }

  const url = typeof window !== 'undefined' ? window.location.href : '';
  const title = (rootDoc.title || '').trim();
  const htmlEl = rootDoc.documentElement;
  const langAttr = htmlEl.getAttribute('lang') || rootDoc.body.getAttribute('lang') || 'ar';
  const language = langAttr.toLowerCase().startsWith('en') ? 'en' : 'ar';
  const dirAttr = htmlEl.getAttribute('dir') || rootDoc.body.getAttribute('dir') || (language === 'ar' ? 'rtl' : 'ltr');
  const direction: 'rtl' | 'ltr' = dirAttr.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';

  let nodeIdCounter = 0;
  const nodes: SemanticNode[] = [];
  const headings: SemanticNode[] = [];
  const landmarks: SemanticNode[] = [];
  const links: SemanticNode[] = [];
  const buttons: SemanticNode[] = [];
  const formControls: SemanticNode[] = [];
  const tables: SemanticNode[] = [];
  const readingSegments: SemanticReadingSegment[] = [];
  const cards: SemanticNode[] = [];
  const cardElementMap = findDetectedCards(rootDoc);
  const emittedTexts = new Set<string>();

  // 1. Identify Main Content Container
  let mainContentEl: HTMLElement | null =
    rootDoc.querySelector('main, [role="main"], #main-content, #main, article') as HTMLElement;
  if (!mainContentEl || isElementHidden(mainContentEl, rootDoc)) {
    mainContentEl = rootDoc.body;
  }

  // 2. Discover Landmarks across the Document
  const landmarkSelectors = [
    { tag: 'header, [role="banner"]', type: 'banner' },
    { tag: 'nav, [role="navigation"]', type: 'navigation' },
    { tag: 'main, [role="main"]', type: 'main' },
    { tag: 'aside, [role="complementary"]', type: 'complementary' },
    { tag: 'footer, [role="contentinfo"]', type: 'contentinfo' },
    { tag: '[role="search"]', type: 'search' },
    { tag: 'section[aria-label], section[aria-labelledby], [role="region"][aria-label]', type: 'region' },
  ];

  for (const lDef of landmarkSelectors) {
    const matched = rootDoc.querySelectorAll<HTMLElement>(lDef.tag);
    matched.forEach((el) => {
      if (isWidgetElement(el) || isElementHidden(el, rootDoc)) return;
      nodeIdCounter++;
      const nameRes = computeAccessibleName(el, rootDoc);
      const descRes = computeAccessibleDescription(el, rootDoc, nameRes.source);
      const node: SemanticNode = {
        id: `sem-node-${nodeIdCounter}`,
        role: 'landmark',
        name: nameRes.name || lDef.type,
        description: descRes.description,
        landmarkType: lDef.type,
        selector: getElementSelector(el),
        element: el,
        isFocusable: el.hasAttribute('tabindex'),
        isActivatable: false,
        isHidden: false,
        provenance: 'native-dom',
        confidence: 'native',
        children: [],
      };
      nodes.push(node);
      landmarks.push(node);
    });
  }

  // 3. Process Content Nodes inside host page body in natural document order
  const queryAllRelevant = Array.from(
    rootDoc.body.querySelectorAll<HTMLElement>(
      'h1, h2, h3, h4, h5, h6, p, ul, ol, table, a[href], button, input, select, textarea, img, blockquote, dialog, article, section, div, span'
    )
  );

  // Set to avoid duplicate processing of descendant controls
  const processedElements = new Set<HTMLElement>();

  for (const el of queryAllRelevant) {
    if (isWidgetElement(el) || isElementHidden(el, rootDoc)) continue;
    if (processedElements.has(el)) continue;

    // 0. Cards & Content Groups (Mission 04.2-D)
    if (cardElementMap.has(el)) {
      const card = cardElementMap.get(el)!;
      card.internalElements.forEach((child) => processedElements.add(child));
      processedElements.add(el);

      nodeIdCounter++;
      const nodeId = `sem-node-${nodeIdCounter}`;
      const selector = getElementSelector(el);

      const prefixAr = card.total > 1 ? `بطاقة ${card.index} من ${card.total}: ` : 'بطاقة: ';
      let spokenAr = `${prefixAr}${card.title}. ${card.description}.`;
      if (card.actionText) {
        spokenAr += ` زر: ${card.actionText}.`;
      }

      const prefixEn = card.total > 1 ? `Card ${card.index} of ${card.total}: ` : 'Card: ';
      let spokenEn = `${prefixEn}${card.title}. ${card.description}.`;
      if (card.actionText) {
        spokenEn += ` Action: ${card.actionText}.`;
      }

      const cardNode: SemanticNode = {
        id: nodeId,
        role: 'card',
        name: card.title,
        description: card.description,
        selector,
        element: el,
        isFocusable: true,
        isActivatable: Boolean(card.actionElement),
        isHidden: false,
        provenance: 'native-dom',
        confidence: 'native',
        cardData: {
          title: card.title,
          description: card.description,
          actionText: card.actionText,
          actionElement: card.actionElement,
          index: card.index,
          total: card.total,
        },
        children: [],
      };

      nodes.push(cardNode);
      cards.push(cardNode);

      // If card contains an authored heading, also record it in headings for hierarchy & navigation
      const cardHeadingEl = card.element.querySelector<HTMLElement>('h1, h2, h3, h4, h5, h6');
      if (cardHeadingEl) {
        const level = parseInt(cardHeadingEl.tagName.substring(1), 10);
        nodeIdCounter++;
        const hNodeId = `sem-node-${nodeIdCounter}`;
        const hNode: SemanticNode = {
          id: hNodeId,
          role: 'heading',
          name: card.title,
          description: '',
          level,
          selector: getElementSelector(cardHeadingEl),
          element: cardHeadingEl,
          isFocusable: true,
          isActivatable: false,
          isHidden: false,
          provenance: 'native-dom',
          confidence: 'native',
          children: [],
        };
        nodes.push(hNode);
        headings.push(hNode);
      }

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'card',
        text: `${card.title}. ${card.description}${card.actionText ? ' ' + card.actionText : ''}`,
        spokenText: { ar: spokenAr, en: spokenEn },
        element: el,
        isInteractive: Boolean(card.actionElement),
        cardData: cardNode.cardData,
      });

      emittedTexts.add(card.title);
      emittedTexts.add(card.description);
      continue;
    }

    const tagName = el.tagName.toUpperCase();
    const selector = getElementSelector(el);
    nodeIdCounter++;
    const nodeId = `sem-node-${nodeIdCounter}`;

    // A. Headings (H1 - H6)
    if (/^H[1-6]$/.test(tagName)) {
      processedElements.add(el);
      const level = parseInt(tagName.substring(1), 10);
      let nameRes = computeAccessibleName(el, rootDoc);
      let provenance: SemanticProvenance = 'native-dom';
      let confidence: SemanticConfidence = 'native';

      // Apply AssistiveMap label override if present
      if (assistiveMap) {
        let override: any = undefined;
        if (assistiveMap.labelOverrides && (assistiveMap.labelOverrides as any)[selector]) {
          override = (assistiveMap.labelOverrides as any)[selector];
        } else if (Array.isArray((assistiveMap as any).labels)) {
          override = (assistiveMap as any).labels.find((l: any) => l.selector === selector);
        } else if (Array.isArray((assistiveMap as any).labelOverrides)) {
          override = (assistiveMap as any).labelOverrides.find((l: any) => l.selector === selector);
        }

        if (override) {
          const overrideText = override.label || override.accessibleName;
          if (overrideText && overrideText.trim()) {
            nameRes = { name: overrideText.trim(), source: 'aria-label' };
            provenance = override.source === 'openai' || override.source === 'gemini' || override.source === 'ai-vision'
              ? 'ai-vision'
              : override.source === 'deterministic-remediation'
              ? 'deterministic-remediation'
              : 'assistive-map';
            confidence = override.confidence === 'high' || override.confidence > 0.9 ? 'repaired' : 'ai-enriched';
          }
        }
      }

      if (!nameRes.name) continue;

      const node: SemanticNode = {
        id: nodeId,
        role: 'heading',
        name: nameRes.name,
        description: '',
        level,
        selector,
        element: el,
        isFocusable: true,
        isActivatable: false,
        isHidden: false,
        provenance,
        confidence,
        children: [],
      };

      nodes.push(node);
      headings.push(node);

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'heading',
        text: nameRes.name,
        spokenText: {
          ar: level === 1
            ? `العنوان الرئيسي، المستوى 1: ${nameRes.name}`
            : `عنوان المستوى ${level}: ${nameRes.name}`,
          en: level === 1
            ? `Main heading, level 1: ${nameRes.name}`
            : `Heading level ${level}: ${nameRes.name}`,
        },
        element: el,
        headingLevel: level,
        isInteractive: false,
      });
      continue;
    }

    // B. Tables
    if (tagName === 'TABLE') {
      processedElements.add(el);
      const tableEl = el as HTMLTableElement;
      const captionRes = computeAccessibleName(el, rootDoc);
      const caption = captionRes.name || (tableEl.caption ? tableEl.caption.textContent?.trim() : undefined);

      const rows = Array.from(tableEl.querySelectorAll('tr'));
      const rowCount = rows.length;
      let colCount = 0;
      const headers: string[] = [];

      // Extract headers from thead or first row
      const headerCells = Array.from(tableEl.querySelectorAll<HTMLElement>('th'));
      headerCells.forEach((th) => {
        processedElements.add(th);
        const hName = computeAccessibleName(th, rootDoc).name;
        if (hName) headers.push(hName);
      });

      if (rows.length > 0) {
        colCount = Math.max(...rows.map((r) => r.querySelectorAll('th, td').length), headers.length);
      }

      const tableData: TableMetadata = {
        caption,
        rowCount,
        colCount,
        headers,
        cells: [],
      };

      // Extract cell relationships
      rows.forEach((row, rIdx) => {
        const cells = Array.from(row.querySelectorAll<HTMLElement>('th, td'));
        cells.forEach((cell, cIdx) => {
          processedElements.add(cell);
          const isHeader = cell.tagName.toUpperCase() === 'TH';
          const headerText = headers[cIdx] || undefined;
          tableData.cells.push({
            rowIndex: rIdx + 1,
            colIndex: cIdx + 1,
            rowSpan: (cell as any).rowSpan || 1,
            colSpan: (cell as any).colSpan || 1,
            isHeader,
            headerText,
          });
        });
      });

      const node: SemanticNode = {
        id: nodeId,
        role: 'table',
        name: caption || (language === 'ar' ? 'جدول بيانات' : 'Data table'),
        description: `${rowCount} rows, ${colCount} columns`,
        selector,
        element: el,
        isFocusable: true,
        isActivatable: false,
        isHidden: false,
        provenance: 'native-dom',
        confidence: 'native',
        tableData,
        children: [],
      };

      nodes.push(node);
      tables.push(node);

      const captionSpokenAr = caption ? `جدول: ${caption}` : 'جدول بيانات';
      const captionSpokenEn = caption ? `Table: ${caption}` : 'Data table';

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'table',
        text: caption || 'Table',
        spokenText: {
          ar: `${captionSpokenAr}، يحتوي على ${rowCount} صفوف و ${colCount} أعمدة.`,
          en: `${captionSpokenEn}, contains ${rowCount} rows and ${colCount} columns.`,
        },
        element: el,
        isInteractive: false,
      });
      continue;
    }

    // C. Lists (UL / OL)
    if (tagName === 'UL' || tagName === 'OL') {
      processedElements.add(el);
      const listItems = Array.from(el.children).filter((c) => c.tagName.toUpperCase() === 'LI') as HTMLElement[];
      const isOrdered = tagName === 'OL';
      const totalItems = listItems.length;

      const listData: ListMetadata = {
        type: isOrdered ? 'ordered' : 'unordered',
        totalItems,
      };

      const node: SemanticNode = {
        id: nodeId,
        role: 'list',
        name: isOrdered ? 'Ordered list' : 'Unordered list',
        description: `${totalItems} items`,
        selector,
        element: el,
        isFocusable: false,
        isActivatable: false,
        isHidden: false,
        provenance: 'native-dom',
        confidence: 'native',
        listData,
        children: [],
      };
      nodes.push(node);

      const listAnnouncementAr = isOrdered ? `قائمة مرقمة، ${totalItems} عناصر` : `قائمة نقطية، ${totalItems} عناصر`;
      const listAnnouncementEn = isOrdered ? `Ordered list, ${totalItems} items` : `Unordered list, ${totalItems} items`;

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'list',
        text: `${listData.type} list`,
        spokenText: { ar: listAnnouncementAr, en: listAnnouncementEn },
        element: el,
        isInteractive: false,
      });

      // Individual list items
      listItems.forEach((li, lIdx) => {
        processedElements.add(li);
        const liName = computeAccessibleName(li, rootDoc).name;
        if (!liName) return;
        nodeIdCounter++;
        const liId = `sem-node-${nodeIdCounter}`;

        readingSegments.push({
          id: `seg-${liId}`,
          nodeId: liId,
          role: 'listitem',
          text: liName,
          spokenText: {
            ar: `${lIdx + 1}: ${liName}`,
            en: `Item ${lIdx + 1}: ${liName}`,
          },
          element: li,
          isInteractive: false,
        });
      });
      continue;
    }

    // D. Links (A with href)
    if (tagName === 'A' && el.hasAttribute('href')) {
      processedElements.add(el);
      let nameRes = computeAccessibleName(el, rootDoc);
      let provenance: SemanticProvenance = 'native-dom';
      let confidence: SemanticConfidence = 'native';

      if (assistiveMap) {
        let override: any = undefined;
        if (assistiveMap.labelOverrides && (assistiveMap.labelOverrides as any)[selector]) {
          override = (assistiveMap.labelOverrides as any)[selector];
        } else if (Array.isArray((assistiveMap as any).labels)) {
          override = (assistiveMap as any).labels.find((l: any) => l.selector === selector);
        } else if (Array.isArray((assistiveMap as any).labelOverrides)) {
          override = (assistiveMap as any).labelOverrides.find((l: any) => l.selector === selector);
        }

        if (override) {
          const overrideText = override.label || override.accessibleName;
          if (overrideText && overrideText.trim()) {
            nameRes = { name: overrideText.trim(), source: 'aria-label' };
            provenance = override.source === 'openai' || override.source === 'gemini' || override.source === 'ai-vision'
              ? 'ai-vision'
              : override.source === 'deterministic-remediation'
              ? 'deterministic-remediation'
              : 'assistive-map';
            confidence = override.confidence === 'high' || override.confidence > 0.9 ? 'repaired' : 'ai-enriched';
          }
        }
      }

      if (!nameRes.name) continue;

      const node: SemanticNode = {
        id: nodeId,
        role: 'link',
        name: nameRes.name,
        description: el.getAttribute('href') || '',
        selector,
        element: el,
        isFocusable: true,
        isActivatable: true,
        isHidden: false,
        provenance,
        confidence,
        children: [],
      };

      nodes.push(node);
      links.push(node);

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'link',
        text: nameRes.name,
        spokenText: {
          ar: `رابط: ${nameRes.name}`,
          en: `Link: ${nameRes.name}`,
        },
        element: el,
        isInteractive: true,
      });
      continue;
    }

    // E. Buttons
    if (tagName === 'BUTTON' || el.getAttribute('role') === 'button') {
      processedElements.add(el);
      let nameRes = computeAccessibleName(el, rootDoc);
      let provenance: SemanticProvenance = 'native-dom';
      let confidence: SemanticConfidence = 'native';

      if (assistiveMap) {
        let override: any = undefined;
        if (assistiveMap.labelOverrides && (assistiveMap.labelOverrides as any)[selector]) {
          override = (assistiveMap.labelOverrides as any)[selector];
        } else if (Array.isArray((assistiveMap as any).labels)) {
          override = (assistiveMap as any).labels.find((l: any) => l.selector === selector);
        } else if (Array.isArray((assistiveMap as any).labelOverrides)) {
          override = (assistiveMap as any).labelOverrides.find((l: any) => l.selector === selector);
        }

        if (override) {
          const overrideText = override.label || override.accessibleName;
          if (overrideText && overrideText.trim()) {
            nameRes = { name: overrideText.trim(), source: 'aria-label' };
            provenance = override.source === 'openai' || override.source === 'gemini' || override.source === 'ai-vision'
              ? 'ai-vision'
              : override.source === 'deterministic-remediation'
              ? 'deterministic-remediation'
              : 'assistive-map';
            confidence = override.confidence === 'high' || override.confidence > 0.9 ? 'repaired' : 'ai-enriched';
          }
        }
      }

      const isDisabled =
        el.hasAttribute('disabled') ||
        el.getAttribute('aria-disabled') === 'true' ||
        el.classList.contains('disabled');

      const isExpanded = el.hasAttribute('aria-expanded')
        ? el.getAttribute('aria-expanded') === 'true'
        : undefined;

      const buttonName = nameRes.name || (language === 'ar' ? 'زر غير معنون' : 'Unlabeled button');

      const node: SemanticNode = {
        id: nodeId,
        role: 'button',
        name: buttonName,
        description: '',
        selector,
        element: el,
        isFocusable: !isDisabled,
        isActivatable: !isDisabled,
        isHidden: false,
        provenance,
        confidence,
        formData: {
          tag: tagName.toLowerCase(),
          required: false,
          disabled: isDisabled,
          readOnly: false,
          expanded: isExpanded,
        },
        children: [],
      };

      nodes.push(node);
      buttons.push(node);

      let spokenAr = `زر: ${buttonName}`;
      let spokenEn = `Button: ${buttonName}`;
      if (isDisabled) {
        spokenAr += '، معطل';
        spokenEn += ', disabled';
      }
      if (isExpanded !== undefined) {
        spokenAr += isExpanded ? '، موسع' : '، مطوي';
        spokenEn += isExpanded ? ', expanded' : ', collapsed';
      }

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'button',
        text: buttonName,
        spokenText: { ar: spokenAr, en: spokenEn },
        element: el,
        isInteractive: !isDisabled,
      });
      continue;
    }

    // F. Form Inputs (input, select, textarea)
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tagName)) {
      processedElements.add(el);
      const inputEl = el as HTMLInputElement;
      const inputType = tagName === 'INPUT' ? (inputEl.type || 'text').toLowerCase() : tagName.toLowerCase();

      // Checkbox or Radio role
      const role: SemanticRole =
        inputType === 'checkbox' ? 'checkbox' : inputType === 'radio' ? 'radio' : tagName === 'SELECT' ? 'combobox' : 'input';

      let nameRes = computeAccessibleName(el, rootDoc);
      let provenance: SemanticProvenance = 'native-dom';
      let confidence: SemanticConfidence = 'native';

      if (assistiveMap) {
        let override: any = undefined;
        if (assistiveMap.labelOverrides && (assistiveMap.labelOverrides as any)[selector]) {
          override = (assistiveMap.labelOverrides as any)[selector];
        } else if (Array.isArray((assistiveMap as any).labels)) {
          override = (assistiveMap as any).labels.find((l: any) => l.selector === selector);
        } else if (Array.isArray((assistiveMap as any).labelOverrides)) {
          override = (assistiveMap as any).labelOverrides.find((l: any) => l.selector === selector);
        }

        if (override) {
          const overrideText = override.label || override.accessibleName;
          if (overrideText && overrideText.trim()) {
            nameRes = { name: overrideText.trim(), source: 'aria-label' };
            provenance = override.source === 'openai' || override.source === 'gemini' || override.source === 'ai-vision'
              ? 'ai-vision'
              : override.source === 'deterministic-remediation'
              ? 'deterministic-remediation'
              : 'assistive-map';
            confidence = override.confidence === 'high' || override.confidence > 0.9 ? 'repaired' : 'ai-enriched';
          }
        }
      }

      const isRequired = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';
      const isDisabled = el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';
      const isReadOnly = el.hasAttribute('readonly') || el.getAttribute('aria-readonly') === 'true';
      const isInvalid = el.getAttribute('aria-invalid') === 'true';
      const isChecked = ['checkbox', 'radio'].includes(inputType) ? inputEl.checked : undefined;
      const placeholder = inputEl.placeholder || undefined;

      const fieldName = nameRes.name || placeholder || (language === 'ar' ? 'حقل إدخال' : 'Form input');

      const formData: FormControlMetadata = {
        tag: tagName.toLowerCase(),
        inputType,
        required: isRequired,
        disabled: isDisabled,
        readOnly: isReadOnly,
        checked: isChecked,
        placeholder,
        invalid: isInvalid,
      };

      const node: SemanticNode = {
        id: nodeId,
        role,
        name: fieldName,
        description: computeAccessibleDescription(el, rootDoc, nameRes.source).description,
        selector,
        element: el,
        isFocusable: !isDisabled,
        isActivatable: ['checkbox', 'radio'].includes(inputType),
        isHidden: false,
        provenance,
        confidence,
        formData,
        children: [],
      };

      nodes.push(node);
      formControls.push(node);

      // Formulate natural spoken text
      let spokenAr = `${fieldName}`;
      let spokenEn = `${fieldName}`;

      if (role === 'checkbox') {
        spokenAr += `، مربع اختيار، ${isChecked ? 'محدد' : 'غير محدد'}`;
        spokenEn += `, checkbox, ${isChecked ? 'checked' : 'not checked'}`;
      } else if (role === 'radio') {
        spokenAr += `، زر اختيار، ${isChecked ? 'محدد' : 'غير محدد'}`;
        spokenEn += `, radio button, ${isChecked ? 'selected' : 'not selected'}`;
      } else if (role === 'combobox') {
        spokenAr += '، قائمة منسدلة';
        spokenEn += ', combo box';
      } else {
        spokenAr += '، حقل إدخال نصي';
        spokenEn += ', text field';
      }

      if (isRequired) {
        spokenAr += '، مطلوب';
        spokenEn += ', required';
      }
      if (isDisabled) {
        spokenAr += '، معطل';
        spokenEn += ', disabled';
      }
      if (isInvalid) {
        spokenAr += '، قيمة غير صالحة';
        spokenEn += ', invalid';
      }

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role,
        text: fieldName,
        spokenText: { ar: spokenAr, en: spokenEn },
        element: el,
        isInteractive: !isDisabled,
      });
      continue;
    }

    // G. Images
    if (tagName === 'IMG') {
      processedElements.add(el);
      const imgEl = el as HTMLImageElement;
      let alt = imgEl.getAttribute('alt');
      let provenance: SemanticProvenance = 'native-dom';
      let confidence: SemanticConfidence = 'native';

      // Decorative images with alt="" or role="presentation" are skipped from reading segments
      const isDecorative = alt === '' || el.getAttribute('role') === 'presentation' || el.getAttribute('role') === 'none';

      // Check AssistiveMap for missing alt
      let mapImageDesc: any = undefined;
      if (assistiveMap) {
        if (assistiveMap.imageDescriptions && (assistiveMap.imageDescriptions as any)[selector]) {
          mapImageDesc = (assistiveMap.imageDescriptions as any)[selector];
        } else if (Array.isArray((assistiveMap as any).images)) {
          mapImageDesc = (assistiveMap as any).images.find((img: any) => img.selector === selector);
        } else if (Array.isArray((assistiveMap as any).imageDescriptions)) {
          mapImageDesc = (assistiveMap as any).imageDescriptions.find((img: any) => img.selector === selector);
        }
      }

      if ((alt === null || alt.trim().length === 0 || el.hasAttribute('data-raawi-remediated-alt')) && mapImageDesc) {
        if (mapImageDesc.alt && mapImageDesc.alt.trim()) {
          alt = mapImageDesc.alt.trim();
          provenance =
            mapImageDesc.source === 'openai' ||
            mapImageDesc.source === 'gemini' ||
            mapImageDesc.source === 'ai-vision' ||
            mapImageDesc.source === 'vision'
              ? 'ai-vision'
              : 'assistive-map';
          confidence = mapImageDesc.confidence === 'high' || mapImageDesc.confidence > 0.9 ? 'ai-enriched' : 'repaired';
        }
      } else if (el.hasAttribute('data-raawi-remediated-alt')) {
        provenance = 'deterministic-remediation';
        confidence = 'repaired';
      }

      if (isDecorative) {
        continue;
      }

      const imgDesc = alt || '';
      if (!imgDesc) continue;

      const node: SemanticNode = {
        id: nodeId,
        role: 'image',
        name: imgDesc,
        description: '',
        selector,
        element: el,
        isFocusable: false,
        isActivatable: false,
        isHidden: false,
        provenance,
        confidence,
        children: [],
      };
      nodes.push(node);

      const spokenAr = confidence === 'ai-enriched' ? `صورة (تظهر على الأرجح): ${imgDesc}` : `صورة: ${imgDesc}`;
      const spokenEn = confidence === 'ai-enriched' ? `Image (appears to show): ${imgDesc}` : `Image: ${imgDesc}`;

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'image',
        text: imgDesc,
        spokenText: { ar: spokenAr, en: spokenEn },
        element: el,
        isInteractive: false,
      });
      continue;
    }

    // H. Paragraphs & Content Text Blocks (P, BLOCKQUOTE)
    if (tagName === 'P' || tagName === 'BLOCKQUOTE') {
      processedElements.add(el);
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length < 2) continue;

      const node: SemanticNode = {
        id: nodeId,
        role: 'paragraph',
        name: text,
        description: '',
        selector,
        element: el,
        isFocusable: false,
        isActivatable: false,
        isHidden: false,
        provenance: 'native-dom',
        confidence: 'native',
        children: [],
      };
      nodes.push(node);

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'paragraph',
        text,
        spokenText: { ar: text, en: text },
        element: el,
        isInteractive: false,
      });
      emittedTexts.add(text);
      continue;
    }

    // I. Generic Non-Interactive Text Containers (Mission 04.2-D)
    if (['DIV', 'SPAN', 'SECTION', 'ARTICLE'].includes(tagName)) {
      // Must not contain any structural, block, or interactive elements
      const hasStructuralOrInteractive = el.querySelector(
        'input, select, textarea, button, a[href], table, ul, ol, h1, h2, h3, h4, h5, h6, form, p, div, article, section, header, footer, nav, aside'
      ) !== null;
      if (hasStructuralOrInteractive) continue;

      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length < 2) continue;

      if (emittedTexts.has(text)) continue;

      let ancestorAlreadyProcessed = false;
      let p = el.parentElement;
      while (p && p !== rootDoc.body) {
        if (processedElements.has(p)) {
          ancestorAlreadyProcessed = true;
          break;
        }
        p = p.parentElement;
      }
      if (ancestorAlreadyProcessed) continue;

      processedElements.add(el);
      Array.from(el.querySelectorAll<HTMLElement>('*')).forEach((c) => processedElements.add(c));
      emittedTexts.add(text);

      const node: SemanticNode = {
        id: nodeId,
        role: 'paragraph',
        name: text,
        description: '',
        selector,
        element: el,
        isFocusable: false,
        isActivatable: false,
        isHidden: false,
        provenance: 'native-dom',
        confidence: 'native',
        children: [],
      };
      nodes.push(node);

      readingSegments.push({
        id: `seg-${nodeId}`,
        nodeId,
        role: 'paragraph',
        text,
        spokenText: { ar: text, en: text },
        element: el,
        isInteractive: false,
      });
      continue;
    }
  }

  const lists = nodes.filter((n) => n.role === 'list');
  const images = nodes.filter((n) => n.role === 'image');

  return {
    url,
    title,
    language,
    direction,
    summary: assistiveMap?.guidance?.summary,
    mainContentNode: nodes.find((n) => n.element === mainContentEl),
    nodes,
    headings,
    landmarks,
    links,
    buttons,
    formControls,
    tables,
    lists,
    images,
    cards,
    readingSegments,
    stats: {
      headingsCount: headings.length,
      landmarksCount: landmarks.length,
      linksCount: links.length,
      buttonsCount: buttons.length,
      formsCount: nodes.filter((n) => n.role === 'form').length,
      tablesCount: tables.length,
      listsCount: lists.length,
      imagesCount: images.length,
      cardsCount: cards.length,
    },
    builtAt: Date.now(),
  };
}
