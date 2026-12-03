export type PageNodeStatus =
  | 'discovered'
  | 'queued'
  | 'processing'
  | 'completed'
  | 'skipped'
  | 'failed';

export type LayerExecState = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface PageDiscoveryNode {
  url: string;
  parentUrl: string | null;
  depth: number;
  title?: string;
  pageNumber?: number;
  discoverySource?: 'seed' | 'crawl' | 'sitemap' | 'post_login_seed';
  status: PageNodeStatus;
  layers: {
    L1: LayerExecState;
    L2: LayerExecState;
    L3: LayerExecState;
  };
  screenshotReady: boolean;
  screenshotPath?: string;
  screenshotCapturedAt?: string;
  discoveredAt?: string;
  startedAt?: string;
  completedAt?: string;
  findingsCount?: number;
  visionCount?: number;
  error?: string;
  children: PageDiscoveryNode[];
}

export interface RawScanEventInput {
  type: string;
  url?: string;
  parentUrl?: string;
  depth?: number;
  pageNumber?: number;
  layer?: 'L1' | 'L2' | 'L3';
  status?: 'pending' | 'running' | 'done' | 'failed';
  message?: string;
  timestamp: string;
  metadata?: {
    source?: 'seed' | 'crawl' | 'sitemap' | 'post_login_seed';
  };
  meta?: {
    title?: string;
    findingsCount?: number;
    visionCount?: number;
    skipped?: boolean;
    error?: string;
  };
  summary?: {
    findingsCount?: number;
    visionCount?: number;
  };
}

export interface PersistedPageInput {
  pageNumber: number;
  url: string;
  title?: string;
  screenshotPath?: string;
  layer1?: { count?: number };
  layer2?: { count?: number };
}

/**
 * Builds a hierarchical page discovery tree strictly from actual parentUrl/depth
 * relationships emitted by `crawl_discovered` events, merged with persisted `pages`.
 * Never infers parent/child hierarchy from URL path similarity alone.
 */
export function buildPageDiscoveryTree(
  events: RawScanEventInput[],
  persistedPages: PersistedPageInput[] = []
): PageDiscoveryNode[] {
  const byUrl = new Map<string, PageDiscoveryNode>();

  const getOrCreate = (url: string): PageDiscoveryNode => {
    const existing = byUrl.get(url);
    if (existing) return existing;
    const node: PageDiscoveryNode = {
      url,
      parentUrl: null,
      depth: 0,
      status: 'discovered',
      layers: { L1: 'pending', L2: 'pending', L3: 'pending' },
      screenshotReady: false,
      children: [],
    };
    byUrl.set(url, node);
    return node;
  };

  for (const ev of events) {
    if (!ev.url) continue;
    const node = getOrCreate(ev.url);

    if (ev.type === 'crawl_discovered') {
      if (ev.parentUrl && ev.parentUrl !== ev.url) {
        node.parentUrl = ev.parentUrl;
      }
      if (typeof ev.depth === 'number') {
        node.depth = ev.depth;
      }
      if (ev.metadata?.source) {
        node.discoverySource = ev.metadata.source;
      }
      if (!node.discoveredAt) {
        node.discoveredAt = ev.timestamp;
      }
    } else if (ev.type === 'page_started') {
      node.status = 'processing';
      if (typeof ev.pageNumber === 'number') node.pageNumber = ev.pageNumber;
      if (!node.startedAt) node.startedAt = ev.timestamp;
    } else if (ev.type === 'screenshot_ready') {
      node.screenshotReady = true;
      if (typeof ev.pageNumber === 'number') node.pageNumber = ev.pageNumber;
      node.screenshotCapturedAt = ev.timestamp;
    } else if (ev.type === 'layer_status' && ev.layer) {
      if (typeof ev.pageNumber === 'number') node.pageNumber = ev.pageNumber;
      if (ev.meta?.title) node.title = ev.meta.title;
      node.layers[ev.layer] = ev.meta?.skipped ? 'skipped' : ev.status || 'running';
      if (typeof ev.meta?.findingsCount === 'number') node.findingsCount = ev.meta.findingsCount;
      if (typeof ev.meta?.visionCount === 'number') node.visionCount = ev.meta.visionCount;
      if (ev.meta?.error) node.error = ev.meta.error;
    } else if (ev.type === 'page_done') {
      node.status = 'completed';
      if (typeof ev.pageNumber === 'number') node.pageNumber = ev.pageNumber;
      node.completedAt = ev.timestamp;
      if (typeof ev.summary?.findingsCount === 'number') node.findingsCount = ev.summary.findingsCount;
      if (typeof ev.summary?.visionCount === 'number') node.visionCount = ev.summary.visionCount;
    } else if (ev.type === 'error') {
      node.status = 'failed';
      if (ev.message) node.error = ev.message;
    }
  }

  for (const p of persistedPages) {
    if (!p.url) continue;
    const node = getOrCreate(p.url);
    node.pageNumber = p.pageNumber;
    if (p.title) node.title = p.title;
    if (p.screenshotPath) {
      node.screenshotReady = true;
      node.screenshotPath = p.screenshotPath;
    }
    if (typeof p.layer1?.count === 'number') node.findingsCount = p.layer1.count;
    if (typeof p.layer2?.count === 'number') node.visionCount = p.layer2.count;
    if (node.status === 'discovered' || node.status === 'queued') {
      node.status = 'completed';
    }
  }

  // Link children strictly via explicit parentUrl (never by URL similarity)
  const roots: PageDiscoveryNode[] = [];
  for (const node of byUrl.values()) {
    if (node.parentUrl && byUrl.has(node.parentUrl) && node.parentUrl !== node.url) {
      const parent = byUrl.get(node.parentUrl)!;
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

export function flattenPageTree(roots: PageDiscoveryNode[]): PageDiscoveryNode[] {
  const result: PageDiscoveryNode[] = [];
  const visit = (nodes: PageDiscoveryNode[]) => {
    for (const n of nodes) {
      result.push(n);
      if (n.children.length > 0) visit(n.children);
    }
  };
  visit(roots);
  return result;
}
