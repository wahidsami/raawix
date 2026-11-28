export interface FilterableSite {
  id?: string;
  domain: string;
  entityName?: string;
  totalScans: number;
  lastScan?: {
    completedAt: string | Date;
    complianceScore?: number;
  } | null;
  issueSummary: {
    total: number;
    critical?: number;
    serious?: number;
    moderate?: number;
    minor?: number;
  };
}

export interface SiteFilterOptions {
  searchQuery?: string;
  sortField?: string;
  sortDirection?: 'asc' | 'desc';
}

export function filterAndSortSites<T extends FilterableSite>(
  sites: T[],
  options: SiteFilterOptions
): T[] {
  let result = [...sites];
  const { searchQuery, sortField, sortDirection = 'asc' } = options;

  if (searchQuery) {
    const q = searchQuery.toLowerCase().trim();
    result = result.filter((s) => s.domain.toLowerCase().includes(q));
  }

  if (sortField) {
    result.sort((a, b) => {
      let aVal: any = (a as any)[sortField];
      let bVal: any = (b as any)[sortField];

      if (sortField === 'lastScan') {
        aVal = a.lastScan ? new Date(a.lastScan.completedAt).getTime() : 0;
        bVal = b.lastScan ? new Date(b.lastScan.completedAt).getTime() : 0;
      } else if (sortField === 'issues') {
        aVal = a.issueSummary.total;
        bVal = b.issueSummary.total;
      } else if (sortField === 'domain') {
        aVal = a.domain.toLowerCase();
        bVal = b.domain.toLowerCase();
      } else if (sortField === 'totalScans') {
        aVal = a.totalScans;
        bVal = b.totalScans;
      }

      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }

  return result;
}
