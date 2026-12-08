// API client for dashboard
import { operationalEventBus, type NormalizedOperationalEventType } from '../services/operational-events';
import { clearUserPreferencesCache } from '../services/user-preferences';

export const API_URL =
  (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ||
  'http://localhost:3001';

export interface LoginResponse {
  token: string;
  user: {
    id: string;
    email: string;
    role: string;
    createdAt?: string;
  };
}

export interface User {
  id: string;
  email: string;
  role: string;
  createdAt: string;
}

export type FindingComparisonStatus = 'NEW' | 'RESOLVED' | 'PERSISTENT' | 'REAPPEARED' | 'CHANGED';

export interface ComparedFindingSide {
  severity: string;
  level?: string;
  status: string;
  confidence?: string;
  message?: string;
  howToVerify?: string;
  evidence?: unknown[];
  screenshotUrl?: string;
  pageNumber?: number;
}

export interface ComparedFinding {
  fingerprint: string;
  status: FindingComparisonStatus;
  wcagId?: string;
  ruleId?: string;
  level?: string;
  category?: 'rule' | 'vision';
  title: string;
  pageUrl: string;
  selector?: string;
  baseFinding?: ComparedFindingSide;
  targetFinding?: ComparedFindingSide;
}

export interface ScanComparisonMetadata {
  scanId: string;
  name?: string | null;
  hostname: string;
  entityId?: string | null;
  propertyId?: string | null;
  status: string;
  auditMode?: string | null;
  startedAt: string;
  completedAt?: string | null;
  scoreA: number | null;
  scoreAA: number | null;
  scoreAAA: number | null;
  pagesCount: number;
  maxPages?: number;
  maxDepth?: number;
  rulesetVersion?: string | null;
  wcagVersion?: string | null;
}

export interface ScanComparisonCompatibility {
  isComparable: boolean;
  sameWebsite: boolean;
  sameEntity: boolean;
  statusValid: boolean;
  baseCoverageCount: number;
  targetCoverageCount: number;
  coverageRatio: number | null;
  auditModeMatch: boolean;
  ruleVersionMatch: boolean;
  warnings: string[];
}

export interface ScanComparisonResult {
  summary: {
    baseScanId: string;
    targetScanId: string;
    totalBaseFindings: number;
    totalTargetFindings: number;
    newCount: number;
    resolvedCount: number;
    persistentCount: number;
    changedCount: number;
    reappearedCount: number;
    scoreDeltaA: number | null;
    scoreDeltaAA: number | null;
    scoreDeltaAAA: number | null;
  };
  compatibility?: ScanComparisonCompatibility;
  baseScan?: ScanComparisonMetadata;
  targetScan?: ScanComparisonMetadata;
  findings: ComparedFinding[];
}

class ApiClient {
  private token: string | null = null;
  private inflightGets = new Map<string, Promise<unknown>>();

  setToken(token: string | null) {
    this.token = token;
    if (token) {
      localStorage.setItem('raawix_token', token);
    } else {
      localStorage.removeItem('raawix_token');
    }
  }

  getToken(): string | null {
    if (!this.token) {
      this.token = localStorage.getItem('raawix_token');
    }
    return this.token;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const method = (options.method || 'GET').toUpperCase();
    const token = this.getToken();

    if (method === 'GET' && !options.signal) {
      const dedupeKey = `${endpoint}:${Boolean(token)}`;
      const existing = this.inflightGets.get(dedupeKey) as Promise<T> | undefined;
      if (existing) {
        return existing;
      }
      const promise = this.executeRequest<T>(endpoint, options, token).finally(() => {
        this.inflightGets.delete(dedupeKey);
      });
      this.inflightGets.set(dedupeKey, promise);
      return promise;
    }

    return this.executeRequest<T>(endpoint, options, token);
  }

  private async executeRequest<T>(
    endpoint: string,
    options: RequestInit,
    token: string | null
  ): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Unknown error' }));
      if (response.status === 401 && token && !endpoint.startsWith('/api/auth/login')) {
        operationalEventBus.emit({
          id: `auth.expired:${Date.now()}`,
          type: 'auth.expired',
          operationId: 'auth',
          source: 'api',
          timestamp: new Date().toISOString(),
          priority: 1,
          messageKey: 'op.auth.expired',
          params: {},
          summarizable: false,
          requiresIntervention: true,
        });
      } else if (response.status === 403) {
        operationalEventBus.emit({
          id: `permission.denied:${endpoint}:${Date.now()}`,
          type: 'permission.denied',
          operationId: endpoint,
          source: 'api',
          timestamp: new Date().toISOString(),
          priority: 1,
          messageKey: 'op.permission.denied',
          params: {},
          summarizable: false,
          requiresIntervention: false,
        });
      } else if (response.status === 422) {
        operationalEventBus.emit({
          id: `validation.failed:${endpoint}:${Date.now()}`,
          type: 'validation.failed',
          operationId: endpoint,
          source: 'api',
          timestamp: new Date().toISOString(),
          priority: 1,
          messageKey: 'op.validation.failed',
          params: {},
          summarizable: false,
          requiresIntervention: false,
        });
      }
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    if (response.status === 204) {
      return undefined as T;
    }
    const json = await response.json();
    if (
      (options.method || 'GET').toUpperCase() === 'POST' &&
      endpoint === '/api/scan' &&
      json &&
      typeof json === 'object' &&
      'scanId' in json &&
      typeof (json as { scanId?: unknown }).scanId === 'string'
    ) {
      const createdScanId = (json as { scanId: string }).scanId;
      let scanLabel = createdScanId;
      try {
        const parsedBody = typeof options.body === 'string' ? JSON.parse(options.body) : null;
        if (parsedBody?.seedUrl || parsedBody?.url) {
          scanLabel = String(parsedBody.seedUrl || parsedBody.url);
        }
      } catch {
        // Fallback to scanId
      }
      operationalEventBus.emit({
        id: `${createdScanId}:scan.started:created`,
        type: 'scan.started',
        operationId: createdScanId,
        source: 'api',
        timestamp: new Date().toISOString(),
        priority: 4,
        messageKey: 'op.scan.started',
        params: { scanId: createdScanId, scanLabel, phase: 'queued' },
        summarizable: false,
        requiresIntervention: false,
      });
    }
    return json;
  }

  async login(email: string, password: string): Promise<LoginResponse> {
    const response = await this.request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    this.setToken(response.token);
    return response;
  }

  async getMe(): Promise<{ user: User }> {
    return this.request<{ user: User }>('/api/auth/me');
  }

  logout() {
    this.setToken(null);
    clearUserPreferencesCache();
    try {
      sessionStorage.removeItem('raawix_op_recon_v1');
    } catch {
      // Ignore storage errors
    }
  }

  // User management (admin only)
  async getUsers(): Promise<{ users: User[] }> {
    return this.get<{ users: User[] }>('/api/users');
  }

  async createUser(body: { email: string; password: string; role?: string }): Promise<{ user: User }> {
    return this.post<{ user: User }>('/api/users', body);
  }

  async updateUser(id: string, body: { role?: string; newPassword?: string }): Promise<{ user: User }> {
    return this.request<{ user: User }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  async deleteUser(id: string): Promise<void> {
    await this.request(`/api/users/${id}`, { method: 'DELETE' });
  }

  // Generic HTTP methods (GET deduplication handled in request())
  async get<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET' });
  }

  async post<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async put<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  async delete<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }

  // Dashboard API methods
  async getScans(params?: {
    status?: string;
    hostname?: string;
    entityId?: string;
    propertyId?: string;
    scanContext?: 'ON_THE_FLY' | 'ENTITY_PROPERTY' | 'LEGACY_UNCLASSIFIED';
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    scans: Array<{
      scanId: string;
      seedUrl: string;
      status: string;
      startedAt: string;
      completedAt?: string;
      hostname: string;
      entityId?: string | null;
      propertyId?: string | null;
      scanContext?: 'ON_THE_FLY' | 'ENTITY_PROPERTY' | 'LEGACY_UNCLASSIFIED';
      scanOrigin?: 'USER_DASHBOARD' | 'API_LEGACY' | 'PUBLIC_ASSESSMENT';
      summary: {
        totalPages: number;
        aFailures: number;
        aaFailures: number;
        totalFindings?: number;
        auditMode?: string;
        scoreA?: number | null;
        scoreAA?: number | null;
        scoreAAA?: number | null;
        maxPages?: number;
        maxDepth?: number;
        needsReview?: number;
      };
    }>;
    total: number;
    limit: number;
    offset: number;
  }> {
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const query = queryParams.toString();
    return this.request(`/api/scans${query ? `?${query}` : ''}`);
  }

  async compareScans(baseScanId: string, targetScanId: string): Promise<ScanComparisonResult> {
    return this.request<ScanComparisonResult>(
      `/api/scans/${encodeURIComponent(baseScanId)}/compare/${encodeURIComponent(targetScanId)}`
    );
  }

  async getScanDetail(scanId: string): Promise<any> {
    return this.request(`/api/scans/${scanId}/detail`);
  }

  async getScanDebug(scanId: string): Promise<any> {
    return this.request(`/api/scans/${scanId}/debug`);
  }

  async cancelScan(scanId: string): Promise<{ scanId: string; status: string; message: string }> {
    return this.request<{ scanId: string; status: string; message: string }>(
      `/api/scans/${scanId}/cancel`,
      {
        method: 'POST',
      }
    );
  }

  async resumeScan(scanId: string, code: string): Promise<{ scanId: string; status: string; message: string }> {
    return this.request<{ scanId: string; status: string; message: string }>(
      `/api/scans/${scanId}/resume`,
      {
        method: 'POST',
        body: JSON.stringify({ code }),
      }
    );
  }

  async getScannerConfig(): Promise<{
    allowedPorts: number[];
    allowAllPorts: boolean;
    allowLocalhost: boolean;
    maxPagesHardLimit: number;
    maxDepthHardLimit: number;
    raawiAgentEnabled: boolean;
  }> {
    // No auth required - this endpoint returns safe config values only
    return this.request<{
      allowedPorts: number[];
      allowAllPorts: boolean;
      allowLocalhost: boolean;
      maxPagesHardLimit: number;
      maxDepthHardLimit: number;
      raawiAgentEnabled: boolean;
    }>('/api/scanner/config');
  }

  async deleteScan(scanId: string): Promise<{ message: string; deleted: any }> {
    return this.request(`/api/scans/${scanId}`, {
      method: 'DELETE',
    });
  }

  private emitExportLifecycle(
    type: Extract<NormalizedOperationalEventType, 'export.started' | 'export.completed' | 'export.failed'>,
    operationId: string,
    fileType: 'executive_pdf' | 'technical_pdf' | 'excel' | 'csv',
    scanLabel?: string
  ) {
    operationalEventBus.emit({
      id: `${operationId}:${type}:${fileType}:${Date.now()}`,
      type,
      operationId,
      source: 'export',
      timestamp: new Date().toISOString(),
      priority: type === 'export.failed' ? 1 : type === 'export.completed' ? 2 : 4,
      messageKey: `op.${type}`,
      params: {
        scanId: operationId,
        scanLabel: scanLabel || operationId,
        fileType,
      },
      summarizable: false,
      requiresIntervention: false,
      terminalState: type === 'export.completed' ? 'completed' : type === 'export.failed' ? 'failed' : undefined,
    });
  }

  async exportPDF(
    scanId: string,
    locale: 'en' | 'ar' = 'en',
    profile: 'executive' | 'technical' = 'technical'
  ): Promise<Blob> {
    const fileType = profile === 'executive' ? 'executive_pdf' : 'technical_pdf';
    this.emitExportLifecycle('export.started', scanId, fileType);
    try {
      const token = this.getToken();
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_URL}/api/reports/export`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ scanId, format: 'pdf', locale, includeScreenshots: true, profile }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Unknown error' }));
        throw new Error(error.error || `HTTP ${response.status}`);
      }

      const blob = await response.blob();
      this.emitExportLifecycle('export.completed', scanId, fileType);
      return blob;
    } catch (err) {
      this.emitExportLifecycle('export.failed', scanId, fileType);
      throw err;
    }
  }

  async exportExcel(scanId: string, locale: 'en' | 'ar' = 'en'): Promise<Blob> {
    this.emitExportLifecycle('export.started', scanId, 'excel');
    try {
      const token = this.getToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_URL}/api/scans/${scanId}/export/excel?locale=${locale}`, {
        method: 'POST',
        headers,
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Unknown error' }));
        throw new Error(error.error || `HTTP ${response.status}`);
      }

      const blob = await response.blob();
      this.emitExportLifecycle('export.completed', scanId, 'excel');
      return blob;
    } catch (err) {
      this.emitExportLifecycle('export.failed', scanId, 'excel');
      throw err;
    }
  }

  async getComplianceScores(level: 'scan' | 'property' | 'entity', id: string): Promise<any> {
    return this.request(`/api/compliance/${level}/${id}`);
  }

  async getSites(): Promise<{
    sites: Array<{
      id: string;
      domain: string;
      createdAt: string;
      lastScan?: {
        scanId: string;
        completedAt: string;
        totalPages: number;
        aFailures: number;
        aaFailures: number;
      };
      totalScans: number;
      issueSummary: {
        total: number;
        critical: number;
        important: number;
      };
    }>;
  }> {
    return this.request('/api/sites');
  }

  async getFindings(params?: {
    site?: string;
    scanId?: string;
    wcagId?: string;
    status?: string;
    confidence?: string;
    limit?: number;
    offset?: number;
    entityId?: string;
  }): Promise<{
    findings: Array<{
      id: string;
      occurrenceId?: string;
      parentFindingId?: string;
      occurrenceIndex?: number;
      ruleId: string;
      wcagId?: string;
      level?: string;
      severity?: string;
      status: string;
      confidence: string;
      message?: string;
      selector?: string | null;
      bbox?: {
        x: number;
        y: number;
        width: number;
        height: number;
        screenshotWidth?: number;
        screenshotHeight?: number;
      } | null;
      screenshotPath?: string;
      howToVerify?: string;
      evidence?: Array<{
        type: string;
        value: string;
        selector?: string;
        description?: string;
      }>;
      metadata?: Record<string, unknown> | null;
      isHistoricalFallback?: boolean;
      technicalEvidence?: import('@raawi-x/core').TechnicalEvidenceBundle | null;
      site?: string;
      scanId?: string;
      pageUrl?: string;
      pageNumber?: number;
    }>;
    total: number;
    limit: number;
    offset: number;
  }> {
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const query = queryParams.toString();
    return this.request(`/api/findings${query ? `?${query}` : ''}`);
  }

  async getOverview(): Promise<{
    kpis: {
      totalSites: number;
      totalScans: number;
      pagesScanned: number;
      wcagAFailures: number;
      wcagAAFailures: number;
      needsReview: number;
      visionFindings: number;
    };
    charts: {
      scansOverTime: Array<{ date: string; count: number }>;
      failuresByLevel: Array<{ level: string; failures: number }>;
      topFailingRules: Array<{ rule: string; failures: number }>;
      topAffectedSites: Array<{ domain: string; issues: number }>;
    };
  }> {
    return this.request('/api/overview');
  }

  async getEnterpriseAnalytics(filters: Record<string, string | number | undefined>): Promise<any> {
    const qs = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'all') {
        qs.set(k, String(v));
      } else if (k === 'datePreset' && v) {
        qs.set(k, String(v));
      }
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/api/analytics/enterprise${suffix}`);
  }

  async downloadOrganizationRankingsCsv(filters: Record<string, string | number | undefined>): Promise<Blob> {
    this.emitExportLifecycle('export.started', 'org-rankings', 'csv', 'Organization Rankings');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v !== undefined && v !== '' && v !== 'all') {
          qs.set(k, String(v));
        }
      });
      const token = this.getToken();
      const res = await fetch(`${API_URL}/api/analytics/export/organizations.csv?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      this.emitExportLifecycle('export.completed', 'org-rankings', 'csv', 'Organization Rankings');
      return blob;
    } catch (err) {
      this.emitExportLifecycle('export.failed', 'org-rankings', 'csv', 'Organization Rankings');
      throw err;
    }
  }

  async getWidgetAnalytics(): Promise<{
    uniqueSessions: number;
    widgetOpens: number;
    voiceUsage: number;
    topPages: Array<{ url: string; count: number }>;
    dailyUsage: Array<{ date: string; sessions: number; opens: number }>;
    commandUsage: Array<{ command: string; count: number }>;
  }> {
    return this.request('/api/analytics/widget');
  }

  async getAssistiveMaps(params?: { entityId?: string; propertyId?: string }): Promise<{
    maps: Array<{
      id: string;
      siteId: string;
      entityId?: string | null;
      propertyId?: string | null;
      domain: string;
      canonicalUrl: string;
      generatedAt: string;
      confidenceSummary: {
        high: number;
        medium: number;
        low: number;
      };
      pageVersionId: string;
    }>;
  }> {
    const queryParams = new URLSearchParams();
    if (params?.entityId) queryParams.append('entityId', params.entityId);
    if (params?.propertyId) queryParams.append('propertyId', params.propertyId);
    const query = queryParams.toString();
    return this.request(`/api/assistive-maps${query ? `?${query}` : ''}`);
  }

  async getAssistiveMap(id: string): Promise<{
    map: {
      id: string;
      pageVersionId: string;
      siteId?: string;
      domain?: string;
      canonicalUrl?: string;
      finalUrl?: string;
      fingerprintHash?: string;
      scanId?: string;
      generatedAt?: string;
      createdAt?: string;
      updatedAt?: string;
      confidenceSummary?: {
        high: number;
        medium: number;
        low: number;
        labelOverrides?: { high: number; medium: number; low: number };
        imageDescriptions?: { high: number; medium: number; low: number };
        actionIntents?: { high: number; medium: number; low: number };
        forms?: any;
        totals?: { high: number; medium: number; low: number };
      };
      data: any;
      json: any;
    };
  }> {
    return this.request(`/api/assistive-maps/${id}`);
  }

  // Entity API methods
  async getEntities(params?: {
    status?: string;
    type?: string;
    search?: string;
  }): Promise<{
    entities: Array<{
      id: string;
      nameEn: string;
      nameAr?: string;
      type: string;
      sector?: string;
      status: string;
      notes?: string;
      createdAt: string;
      updatedAt: string;
      _count: {
        properties: number;
        scans: number;
        contacts: number;
      };
      properties?: Array<{
        id: string;
        domain: string;
        displayNameEn?: string;
        displayNameAr?: string;
        isPrimary: boolean;
      }>;
    }>;
  }> {
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const query = queryParams.toString();
    return this.request(`/api/entities${query ? `?${query}` : ''}`);
  }

  async getEntity(id: string): Promise<{
    entity: {
      id: string;
      nameEn: string;
      nameAr?: string;
      type: string;
      sector?: string;
      status: string;
      notes?: string;
      createdAt: string;
      updatedAt: string;
      contacts: Array<{
        id: string;
        name: string;
        email: string;
        phone?: string;
        role?: string;
        isPrimary: boolean;
      }>;
      properties: Array<{
        id: string;
        domain: string;
        displayNameEn?: string;
        displayNameAr?: string;
        isPrimary: boolean;
        _count: {
          sites: number;
          scans: number;
        };
        sites?: Array<{
          id: string;
          domain: string;
        }>;
      }>;
      _count: {
        scans: number;
        properties: number;
        contacts: number;
      };
    };
  }> {
    return this.request(`/api/entities/${id}`);
  }

  async createEntity(data: {
    nameEn: string;
    nameAr?: string;
    type: 'government' | 'private';
    sector?: string;
    status?: 'active' | 'onboarding' | 'paused';
    notes?: string;
  }): Promise<{ entity: any }> {
    return this.request('/api/entities', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateEntity(id: string, data: Partial<{
    nameEn: string;
    nameAr?: string;
    type: 'government' | 'private';
    sector?: string;
    status?: 'active' | 'onboarding' | 'paused';
    notes?: string;
  }>): Promise<{ entity: any }> {
    return this.request(`/api/entities/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteEntity(id: string): Promise<{ message: string }> {
    return this.request(`/api/entities/${id}`, {
      method: 'DELETE',
    });
  }

  async addEntityContact(entityId: string, data: {
    name: string;
    email: string;
    phone?: string;
    role?: string;
    isPrimary?: boolean;
  }): Promise<{ contact: any }> {
    return this.request(`/api/entities/${entityId}/contacts`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async addEntityProperty(entityId: string, data: {
    domain: string;
    displayNameEn?: string;
    displayNameAr?: string;
    isPrimary?: boolean;
  }): Promise<{ property: any }> {
    return this.request(`/api/entities/${entityId}/properties`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateEntityProperty(
    entityId: string,
    propertyId: string,
    data: {
      domain?: string;
      displayNameEn?: string;
      displayNameAr?: string;
      isPrimary?: boolean;
      defaultScanPipeline?: Record<string, unknown> | null;
    }
  ): Promise<{ property: any }> {
    return this.request(`/api/entities/${entityId}/properties/${propertyId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async getProperties(params?: {
    entityId?: string;
    domain?: string;
  }): Promise<{
    properties: Array<{
      id: string;
      entityId: string;
      domain: string;
      displayNameEn?: string;
      displayNameAr?: string;
      isPrimary: boolean;
      defaultScanPipeline?: unknown;
      entity: {
        id: string;
        nameEn: string;
        nameAr?: string;
      };
      _count: {
        sites: number;
        scans: number;
      };
      scans?: Array<{
        scanId: string;
        completedAt?: string;
        status: string;
      }>;
    }>;
  }> {
    const queryParams = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          queryParams.append(key, String(value));
        }
      });
    }
    const query = queryParams.toString();
    return this.request(`/api/entities/properties/list${query ? `?${query}` : ''}`);
  }

  async getPropertyAuthProfile(propertyId: string): Promise<{
    id: string;
    propertyId: string;
    authType: 'none' | 'cookie' | 'scripted_login';
    loginUrl?: string | null;
    successUrlPrefix?: string | null;
    successSelector?: string | null;
    usernameSelector?: string | null;
    passwordSelector?: string | null;
    submitSelector?: string | null;
    usernameSecretSource?: 'missing' | 'stored' | 'env';
    passwordSecretSource?: 'missing' | 'stored' | 'env';
    usernameEnvVarName?: string | null;
    passwordEnvVarName?: string | null;
    usernameEnvVarPresent?: boolean | null;
    passwordEnvVarPresent?: boolean | null;
    hasUsernameValue?: boolean;
    hasPasswordValue?: boolean;
    secretHealth?: 'ready' | 'missing_env';
    postLoginSeedPaths?: string[] | null;
    extraHeaders?: Record<string, string> | null;
    isActive: boolean;
    lastTestedAt?: string | null;
    lastTestResult?: string | null;
    lastTestError?: string | null;
  }> {
    return this.request(`/api/properties/${propertyId}/auth-profile`);
  }

  async savePropertyAuthProfile(
    propertyId: string,
    data: {
      authType: 'none' | 'cookie' | 'scripted_login';
      loginUrl?: string;
      successUrlPrefix?: string;
      successSelector?: string;
      usernameSelector?: string;
      passwordSelector?: string;
      submitSelector?: string;
      usernameValue?: string;
      passwordValue?: string;
      postLoginSeedPaths?: string[];
      extraHeaders?: Record<string, string>;
      isActive?: boolean;
    }
  ): Promise<{
    id: string;
    propertyId: string;
    authType: 'none' | 'cookie' | 'scripted_login';
    loginUrl?: string | null;
    successUrlPrefix?: string | null;
    successSelector?: string | null;
    usernameSelector?: string | null;
    passwordSelector?: string | null;
    submitSelector?: string | null;
    usernameSecretSource?: 'missing' | 'stored' | 'env';
    passwordSecretSource?: 'missing' | 'stored' | 'env';
    usernameEnvVarName?: string | null;
    passwordEnvVarName?: string | null;
    usernameEnvVarPresent?: boolean | null;
    passwordEnvVarPresent?: boolean | null;
    hasUsernameValue?: boolean;
    hasPasswordValue?: boolean;
    secretHealth?: 'ready' | 'missing_env';
    postLoginSeedPaths?: string[] | null;
    extraHeaders?: Record<string, string> | null;
    isActive: boolean;
    lastTestedAt?: string | null;
    lastTestResult?: string | null;
    lastTestError?: string | null;
  }> {
    return this.request(`/api/properties/${propertyId}/auth-profile`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async testPropertyAuthProfile(propertyId: string): Promise<{
    success: boolean;
    message: string;
    error?: string;
  }> {
    return this.request(`/api/properties/${propertyId}/auth-profile/test`, {
      method: 'POST',
    });
  }

  async detectPropertyAuthProfile(
    propertyId: string,
    data: {
      loginUrl: string;
      usernameValue: string;
      passwordValue?: string;
    }
  ): Promise<{
    success: boolean;
    message: string;
    error?: string;
    loginSucceeded: boolean;
    verificationCheckpointDetected: boolean;
    detected: {
      loginUrl: string;
      usernameSelector?: string;
      passwordSelector?: string;
      submitSelector?: string;
      successUrlPrefix?: string | null;
      successSelector?: string | null;
      postLoginSeedPaths: string[];
      confidence: 'high' | 'medium' | 'low';
      notes: string[];
    };
  }> {
    return this.request(`/api/properties/${propertyId}/auth-profile/detect`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deletePropertyAuthProfile(propertyId: string): Promise<{ success: boolean }> {
    return this.request(`/api/properties/${propertyId}/auth-profile`, {
      method: 'DELETE',
    });
  }

  async startScan(data: {
    name?: string;
    seedUrl: string;
    maxPages: number;
    maxDepth: number;
    scanPipeline?: {
      layer1?: boolean;
      layer2?: boolean;
      layer3?: boolean;
      analysisAgent?: boolean;
      screenshotMode?: 'none' | 'viewport' | 'full';
      scanPreset?: 'full' | 'fast';
    };
  }): Promise<{
    scanId: string;
    scanContext?: string;
    status: string;
    message: string;
  }> {
    return this.request('/api/scans/start', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async startEntityPropertyScan(
    entityId: string,
    propertyId: string,
    data: {
      name?: string;
      seedUrl: string;
      maxPages: number;
      maxDepth: number;
      scanMode?: 'domain' | 'single';
      scanPipeline?: {
        layer1?: boolean;
        layer2?: boolean;
        layer3?: boolean;
        analysisAgent?: boolean;
        screenshotMode?: 'none' | 'viewport' | 'full';
        scanPreset?: 'full' | 'fast';
      };
    }
  ): Promise<{
    scanId: string;
    scanContext?: string;
    entityId?: string;
    propertyId?: string;
    status: string;
    message: string;
  }> {
    return this.request(`/api/entities/${entityId}/properties/${propertyId}/scans/start`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async submitPublicAssessment(data: {
    fullName: string;
    email: string;
    organization?: string;
    websiteUrl: string;
    consentAccepted: true;
    locale: 'en' | 'ar';
    idempotencyKey?: string;
  }): Promise<{
    requestCode: string;
    status: string;
    duplicate?: boolean;
    message: string;
  }> {
    const response = await fetch(`${API_URL}/api/public/assessments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(json.error || `Request failed: ${response.statusText}`);
    }
    return json;
  }

  async getPublicAssessments(params?: {
    search?: string;
    requestStatus?: string;
    emailStatus?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    requests: any[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
      });
    }
    const qs = q.toString();
    return this.request(`/api/admin/public-assessments${qs ? `?${qs}` : ''}`);
  }

  async getPublicAssessmentDetail(id: string): Promise<{ request: any }> {
    return this.request(`/api/admin/public-assessments/${id}`);
  }

  async downloadPublicAssessmentReport(id: string, format: 'pdf' | 'excel'): Promise<Blob> {
    const fileType = format === 'excel' ? 'excel' : 'executive_pdf';
    this.emitExportLifecycle('export.started', id, fileType);
    try {
      const token = this.getToken();
      const response = await fetch(`${API_URL}/api/admin/public-assessments/${id}/reports/${format}`, {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: response.statusText }));
        throw new Error(err.error || 'Failed to download report');
      }
      const blob = await response.blob();
      this.emitExportLifecycle('export.completed', id, fileType);
      return blob;
    } catch (err) {
      this.emitExportLifecycle('export.failed', id, fileType);
      throw err;
    }
  }

  async retryPublicAssessmentReports(id: string): Promise<{ ok: boolean; pdfReady: boolean; excelReady: boolean }> {
    return this.request(`/api/admin/public-assessments/${id}/retry-reports`, { method: 'POST' });
  }

  async resendPublicAssessmentEmail(id: string): Promise<{ ok: boolean; resendMessageId: string | null; status: string }> {
    return this.request(`/api/admin/public-assessments/${id}/resend`, { method: 'POST' });
  }
}

export const apiClient = new ApiClient();

