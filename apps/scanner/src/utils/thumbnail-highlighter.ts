import { launchChromium } from '../crawler/browser-launch.js';
import type { UnifiedBoundingBox } from '@raawi-x/core';

export interface ThumbnailHighlightRequest {
  key: string;
  imageBuffer: Buffer;
  format: 'png' | 'jpeg';
  width: number;
  height: number;
  bbox: UnifiedBoundingBox | null;
  label?: string;
}

/**
 * Render finding-specific highlighted thumbnails (320x180 PNG) with bounding-box overlays.
 * Uses a single Chromium page for all items in the batch to stay fast.
 */
export async function renderHighlightedThumbnails(
  requests: ThumbnailHighlightRequest[]
): Promise<Map<string, Buffer>> {
  const results = new Map<string, Buffer>();
  if (requests.length === 0) return results;

  const hasAnyBbox = requests.some((r) => r.bbox && r.bbox.width > 0 && r.bbox.height > 0);
  if (!hasAnyBbox) {
    for (const req of requests) {
      results.set(req.key, req.imageBuffer);
    }
    return results;
  }

  let browser: Awaited<ReturnType<typeof launchChromium>> | null = null;
  try {
    browser = await launchChromium();
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });

    for (const req of requests) {
      if (!req.bbox || req.bbox.width <= 0 || req.bbox.height <= 0) {
        results.set(req.key, req.imageBuffer);
        continue;
      }

      const mime = req.format === 'jpeg' ? 'image/jpeg' : 'image/png';
      const dataUrl = `data:${mime};base64,${req.imageBuffer.toString('base64')}`;
      const baseW = req.width || 1280;
      const baseH = req.height || 720;

      const leftPct = Math.max(0, Math.min(95, (req.bbox.x / baseW) * 100)).toFixed(2);
      const topPct = Math.max(0, Math.min(95, (req.bbox.y / baseH) * 100)).toFixed(2);
      const widthPct = Math.max(3, Math.min(100, (req.bbox.width / baseW) * 100)).toFixed(2);
      const heightPct = Math.max(4, Math.min(100, (req.bbox.height / baseH) * 100)).toFixed(2);

      const safeLabel = String(req.label || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

      await page.setContent(
        `<!DOCTYPE html>
        <html>
          <body style="margin:0;padding:0;background:#f8fafc;width:320px;height:180px;overflow:hidden;position:relative;">
            <img src="${dataUrl}" style="display:block;width:320px;height:180px;object-fit:contain;" />
            <div style="position:absolute;left:${leftPct}%;top:${topPct}%;width:${widthPct}%;height:${heightPct}%;border:3px solid #dc2626;background:rgba(220,38,38,0.18);box-sizing:border-box;">
              ${
                safeLabel
                  ? `<span style="position:absolute;top:-16px;left:0;background:#dc2626;color:#fff;font:bold 9px sans-serif;padding:1px 4px;border-radius:2px;white-space:nowrap;">${safeLabel}</span>`
                  : ''
              }
            </div>
          </body>
        </html>`,
        { waitUntil: 'domcontentloaded' }
      );

      const pngBuf = await page.screenshot({ type: 'png' });
      results.set(req.key, Buffer.from(pngBuf));
    }
  } catch {
    for (const req of requests) {
      if (!results.has(req.key)) {
        results.set(req.key, req.imageBuffer);
      }
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }

  return results;
}
