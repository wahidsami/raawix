export interface FilterableEntity {
  id: string;
  nameEn: string;
  nameAr?: string | null;
  status: string;
  type?: string | null;
  _count: {
    properties: number;
    scans: number;
  };
}

export interface EntityFilterOptions {
  searchQuery?: string;
  statusFilter?: string;
  typeFilter?: string;
  sortField?: string;
  sortDirection?: 'asc' | 'desc';
}

export function filterAndSortEntities<T extends FilterableEntity>(
  entities: T[],
  options: EntityFilterOptions
): T[] {
  let result = [...entities];
  const { searchQuery, statusFilter, typeFilter, sortField, sortDirection = 'asc' } = options;

  if (searchQuery) {
    const q = searchQuery.toLowerCase().trim();
    result = result.filter(
      (e) =>
        e.nameEn.toLowerCase().includes(q) ||
        (e.nameAr && e.nameAr.toLowerCase().includes(q))
    );
  }

  if (statusFilter) {
    result = result.filter((e) => e.status === statusFilter);
  }

  if (typeFilter) {
    result = result.filter((e) => e.type === typeFilter);
  }

  if (sortField) {
    result.sort((a, b) => {
      let aVal: any = (a as any)[sortField];
      let bVal: any = (b as any)[sortField];

      if (sortField === 'propertiesCount') {
        aVal = a._count.properties;
        bVal = b._count.properties;
      } else if (sortField === 'scansCount') {
        aVal = a._count.scans;
        bVal = b._count.scans;
      } else if (sortField === 'nameEn') {
        aVal = a.nameEn.toLowerCase();
        bVal = b.nameEn.toLowerCase();
      }

      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }

  return result;
}
