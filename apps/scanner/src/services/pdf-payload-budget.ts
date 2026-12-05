import type { UnifiedSeverity } from '@raawi-x/core';

export interface PdfPayloadBudgetConfig {
  profile: 'executive' | 'technical';
  maxInlineEvidenceBytes: number;
  maxTotalHtmlBytes: number;
  maxSingleImageBytes: number;
  maxPagePreviewBytes: number;
  maxCropCount: number;
}

export interface PdfPayloadMetrics {
  htmlBytesBeforeEvidence: number;
  totalHtmlBytes: number;
  inlineImageCount: number;
  totalInlineImageBytes: number;
  fullPagePreviewCount: number;
  fullPagePreviewBytes: number;
  cropCount: number;
  cropBytes: number;
  fontBytes: number;
  otherDataUrlCount: number;
  otherDataUrlBytes: number;
  largestEmbeddedImageBytes: number;
  omittedInlineImages: number;
  budgetExceeded: boolean;
}

const MB = 1024 * 1024;
const KB = 1024;

export function getPdfPayloadBudget(profile: 'executive' | 'technical'): PdfPayloadBudgetConfig {
  const maxTotalHtmlBytes = parseInt(
    process.env.PDF_MAX_HTML_BYTES || String(25 * MB),
    10
  );

  if (profile === 'executive') {
    return {
      profile,
      maxInlineEvidenceBytes: parseInt(
        process.env.PDF_EXEC_MAX_EVIDENCE_BYTES || String(11 * MB),
        10
      ),
      maxTotalHtmlBytes,
      maxSingleImageBytes: parseInt(
        process.env.PDF_MAX_SINGLE_IMAGE_BYTES || String(180 * KB),
        10
      ),
      maxPagePreviewBytes: parseInt(
        process.env.PDF_MAX_PAGE_PREVIEW_BYTES || String(220 * KB),
        10
      ),
      maxCropCount: parseInt(process.env.PDF_EXEC_MAX_CROPS || '90', 10),
    };
  }

  return {
    profile,
    maxInlineEvidenceBytes: parseInt(
      process.env.PDF_TECH_MAX_EVIDENCE_BYTES || String(15 * MB),
      10
    ),
    maxTotalHtmlBytes,
    maxSingleImageBytes: parseInt(
      process.env.PDF_MAX_SINGLE_IMAGE_BYTES || String(220 * KB),
      10
    ),
    maxPagePreviewBytes: parseInt(
      process.env.PDF_MAX_PAGE_PREVIEW_BYTES || String(250 * KB),
      10
    ),
    maxCropCount: parseInt(process.env.PDF_TECH_MAX_CROPS || '100', 10),
  };
}

const SEVERITY_RANK: Record<UnifiedSeverity, number> = {
  critical: 0,
  high: 1,
  moderate: 2,
  low: 3,
  info: 4,
};

export function getEvidencePriorityRank(params: {
  severity?: UnifiedSeverity;
  status?: string;
  pageNumber?: number;
}): number {
  const sev = params.severity ? SEVERITY_RANK[params.severity] ?? 4 : 4;
  const statusRank = params.status === 'fail' ? 0 : params.status === 'needs_review' ? 1 : 2;
  const pageRank = Math.min(9999, Math.max(0, params.pageNumber ?? 9999));
  return sev * 100000 + statusRank * 10000 + pageRank;
}

export class InlineEvidenceBudgetTracker {
  private usedBytes = 0;
  private insertedCount = 0;
  private omittedCount = 0;
  private largestImageBytes = 0;

  constructor(
    private readonly maxTotalBytes: number,
    private readonly maxSingleImageBytes: number
  ) {}

  tryConsume(dataUrl: string | undefined): boolean {
    if (!dataUrl) {
      return false;
    }
    const byteLen = Buffer.byteLength(dataUrl, 'utf8');
    if (byteLen > this.maxSingleImageBytes) {
      this.omittedCount += 1;
      return false;
    }
    if (this.usedBytes + byteLen > this.maxTotalBytes) {
      this.omittedCount += 1;
      return false;
    }
    this.usedBytes += byteLen;
    this.insertedCount += 1;
    if (byteLen > this.largestImageBytes) {
      this.largestImageBytes = byteLen;
    }
    return true;
  }

  getStats() {
    return {
      usedBytes: this.usedBytes,
      insertedCount: this.insertedCount,
      omittedCount: this.omittedCount,
      largestImageBytes: this.largestImageBytes,
      maxTotalBytes: this.maxTotalBytes,
    };
  }
}

/**
 * Inspects rendered HTML for inline data URLs without logging base64 contents.
 */
export function measureHtmlPayloadMetrics(params: {
  html: string;
  htmlBytesBeforeEvidence: number;
  fontBytes: number;
  cropCount: number;
  cropBytes: number;
  fullPagePreviewCount: number;
  fullPagePreviewBytes: number;
  omittedInlineImages: number;
  maxTotalHtmlBytes: number;
}): PdfPayloadMetrics {
  const { html } = params;
  const totalHtmlBytes = Buffer.byteLength(html, 'utf8');

  let inlineImageCount = 0;
  let totalInlineImageBytes = 0;
  let otherDataUrlCount = 0;
  let otherDataUrlBytes = 0;
  let largestEmbeddedImageBytes = 0;

  const dataUrlRegex = /data:(image\/[a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=]+/g;
  let match: RegExpExecArray | null;
  while ((match = dataUrlRegex.exec(html)) !== null) {
    const byteLen = Buffer.byteLength(match[0], 'utf8');
    // Logos in cover/footer are typically small SVG/PNG; track all image data URLs
    inlineImageCount += 1;
    totalInlineImageBytes += byteLen;
    if (byteLen > largestEmbeddedImageBytes) {
      largestEmbeddedImageBytes = byteLen;
    }
    if (byteLen < 4096) {
      otherDataUrlCount += 1;
      otherDataUrlBytes += byteLen;
    }
  }

  return {
    htmlBytesBeforeEvidence: params.htmlBytesBeforeEvidence,
    totalHtmlBytes,
    inlineImageCount,
    totalInlineImageBytes,
    fullPagePreviewCount: params.fullPagePreviewCount,
    fullPagePreviewBytes: params.fullPagePreviewBytes,
    cropCount: params.cropCount,
    cropBytes: params.cropBytes,
    fontBytes: params.fontBytes,
    otherDataUrlCount,
    otherDataUrlBytes,
    largestEmbeddedImageBytes,
    omittedInlineImages: params.omittedInlineImages,
    budgetExceeded: totalHtmlBytes > params.maxTotalHtmlBytes,
  };
}
