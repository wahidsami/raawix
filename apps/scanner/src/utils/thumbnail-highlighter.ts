import { randomUUID } from 'node:crypto';
import { launchChromium } from '../crawler/browser-launch.js';
import { pdfBrowserManager } from '../services/pdf-browser-manager.js';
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

export interface CompactPagePreviewRequest {
  key: string;
  imageBuffer: Buffer;
  format: 'png' | 'jpeg';
}

/**
 * Render readable target close-up crops (520x240 JPEG) centered around each occurrence's
 * bounding box with a crisp red highlight rectangle.
 * Groups requests by source imageBuffer so only one full-page base64 data URL is held in memory at a time.
 */
export async function renderTargetCropThumbnails(
  requests: ThumbnailHighlightRequest[],
  options?: { maxSingleImageBytes?: number }
): Promise<Map<string, Buffer>> {
  const results = new Map<string, Buffer>();
  if (requests.length === 0) return results;

  const validReqs = requests.filter((r) => r.bbox && r.bbox.width > 0 && r.bbox.height > 0);
  if (validReqs.length === 0) return results;

  const outW = 520;
  const outH = 240;
  const maxBytes = options?.maxSingleImageBytes ?? 180 * 1024;

  // Group by source imageBuffer reference so we only keep ONE full-page base64 string in memory at a time
  const grouped = new Map<Buffer, ThumbnailHighlightRequest[]>();
  for (const req of validReqs) {
    const list = grouped.get(req.imageBuffer);
    if (list) {
      list.push(req);
    } else {
      grouped.set(req.imageBuffer, [req]);
    }
  }

  try {
    await pdfBrowserManager.withIsolatedPage(
      {
        renderRequestId: `crop_${randomUUID().slice(0, 8)}`,
        profile: 'thumbnail',
        viewport: { width: outW, height: outH },
        timeoutMs: 60_000,
        blockExternalNetwork: true,
      },
      async (page) => {
        for (const [imageBuffer, groupReqs] of grouped.entries()) {
          const mime = groupReqs[0].format === 'jpeg' ? 'image/jpeg' : 'image/png';
          let dataUrl: string | null = `data:${mime};base64,${imageBuffer.toString('base64')}`;

          for (const req of groupReqs) {
            const bbox = req.bbox!;
            const baseW = req.width || bbox.screenshotWidth || 1280;
            const baseH = req.height || bbox.screenshotHeight || 720;

            const cropW = Math.min(baseW, Math.max(bbox.width + 200, outW));
            const cropH = Math.min(baseH, Math.max(bbox.height + 120, outH));
            const centerX = bbox.x + bbox.width / 2;
            const centerY = bbox.y + bbox.height / 2;
            const cropX = Math.max(0, Math.min(baseW - cropW, centerX - cropW / 2));
            const cropY = Math.max(0, Math.min(baseH - cropH, centerY - cropH / 2));

            const scale = Math.min(outW / cropW, outH / cropH);
            const dispW = cropW * scale;
            const dispH = cropH * scale;
            const offsetX = (outW - dispW) / 2;
            const offsetY = (outH - dispH) / 2;

            const imgLeft = offsetX - cropX * scale;
            const imgTop = offsetY - cropY * scale;
            const imgW = baseW * scale;
            const imgH = baseH * scale;

            const boxLeft = offsetX + (bbox.x - cropX) * scale;
            const boxTop = offsetY + (bbox.y - cropY) * scale;
            const boxW = Math.max(8, bbox.width * scale);
            const boxH = Math.max(8, bbox.height * scale);

            try {
              await page.setContent(
                `<!DOCTYPE html>
                <html>
                  <body style="margin:0;padding:0;background:#f8fafc;width:${outW}px;height:${outH}px;overflow:hidden;position:relative;">
                    <img src="${dataUrl}" style="position:absolute;left:${imgLeft.toFixed(2)}px;top:${imgTop.toFixed(2)}px;width:${imgW.toFixed(2)}px;height:${imgH.toFixed(2)}px;max-width:none;" />
                    <div style="position:absolute;left:${boxLeft.toFixed(2)}px;top:${boxTop.toFixed(2)}px;width:${boxW.toFixed(2)}px;height:${boxH.toFixed(2)}px;border:3px solid #dc2626;background:rgba(220,38,38,0.14);box-sizing:border-box;"></div>
                  </body>
                </html>`,
                { waitUntil: 'domcontentloaded' }
              );

              const jpgBuf = Buffer.from(await page.screenshot({ type: 'jpeg', quality: 78 }));
              if (jpgBuf.length <= maxBytes) {
                results.set(req.key, jpgBuf);
              }
            } catch {
              // Skip failed individual crop without aborting the entire batch
            }
          }

          // Release page base64 string before moving to next page
          dataUrl = null;
        }
      }
    );
  } catch {
    // Fallback gracefully without crashing export
  }

  return results;
}

/**
 * Render compact resized JPEG page previews (480x270) so PDFs never embed raw multi-MB full-page PNGs.
 */
export async function renderCompactPagePreviews(
  requests: CompactPagePreviewRequest[],
  options?: { maxSingleImageBytes?: number }
): Promise<Map<string, Buffer>> {
  const results = new Map<string, Buffer>();
  if (requests.length === 0) return results;

  const outW = 480;
  const outH = 270;
  const maxBytes = options?.maxSingleImageBytes ?? 220 * 1024;

  try {
    await pdfBrowserManager.withIsolatedPage(
      {
        renderRequestId: `prev_${randomUUID().slice(0, 8)}`,
        profile: 'thumbnail',
        viewport: { width: outW, height: outH },
        timeoutMs: 60_000,
        blockExternalNetwork: true,
      },
      async (page) => {
        for (const req of requests) {
          const mime = req.format === 'jpeg' ? 'image/jpeg' : 'image/png';
          let dataUrl: string | null = `data:${mime};base64,${req.imageBuffer.toString('base64')}`;
          try {
            await page.setContent(
              `<!DOCTYPE html>
              <html>
                <body style="margin:0;padding:0;background:#f8fafc;width:${outW}px;height:${outH}px;overflow:hidden;">
                  <img src="${dataUrl}" style="display:block;width:${outW}px;height:${outH}px;object-fit:contain;" />
                </body>
              </html>`,
              { waitUntil: 'domcontentloaded' }
            );
            const jpgBuf = Buffer.from(await page.screenshot({ type: 'jpeg', quality: 74 }));
            if (jpgBuf.length <= maxBytes) {
              results.set(req.key, jpgBuf);
            }
          } catch {
            // Skip failed preview
          } finally {
            dataUrl = null;
          }
        }
      }
    );
  } catch {
    // Fallback gracefully
  }

  return results;
}

/**
 * Render a full-resolution annotated screenshot PNG with a bounding-box highlight.
 * Falls back to the original buffer if no valid bbox is present or Chromium is unavailable.
 */
export async function renderFullResolutionAnnotatedScreenshot(params: {
  imageBuffer: Buffer;
  format: 'png' | 'jpeg';
  width: number;
  height: number;
  bbox: UnifiedBoundingBox | null;
  label?: string;
}): Promise<Buffer> {
  if (!params.bbox || params.bbox.width <= 0 || params.bbox.height <= 0) {
    return params.imageBuffer;
  }

  let browser: Awaited<ReturnType<typeof launchChromium>> | null = null;
  try {
    const viewW = Math.min(1920, Math.max(640, params.width || 1280));
    const viewH = Math.min(2400, Math.max(480, params.height || 720));
    browser = await launchChromium();
    const page = await browser.newPage({ viewport: { width: viewW, height: viewH } });

    const mime = params.format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const dataUrl = `data:${mime};base64,${params.imageBuffer.toString('base64')}`;
    const baseW = params.width || viewW;
    const baseH = params.height || viewH;

    const leftPct = Math.max(0, Math.min(98, (params.bbox.x / baseW) * 100)).toFixed(3);
    const topPct = Math.max(0, Math.min(98, (params.bbox.y / baseH) * 100)).toFixed(3);
    const widthPct = Math.max(1, Math.min(100, (params.bbox.width / baseW) * 100)).toFixed(3);
    const heightPct = Math.max(1, Math.min(100, (params.bbox.height / baseH) * 100)).toFixed(3);

    const safeLabel = String(params.label || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    await page.setContent(
      `<!DOCTYPE html>
      <html>
        <body style="margin:0;padding:0;background:#ffffff;width:${viewW}px;height:${viewH}px;overflow:hidden;position:relative;">
          <img src="${dataUrl}" style="display:block;width:100%;height:100%;object-fit:contain;" />
          <div style="position:absolute;left:${leftPct}%;top:${topPct}%;width:${widthPct}%;height:${heightPct}%;border:4px solid #dc2626;background:rgba(220,38,38,0.16);box-sizing:border-box;">
            ${
              safeLabel
                ? `<span style="position:absolute;top:-22px;left:0;background:#dc2626;color:#ffffff;font-family:Arial,sans-serif;font-size:12px;font-weight:700;padding:2px 6px;border-radius:3px;white-space:nowrap;">${safeLabel}</span>`
                : ''
            }
          </div>
        </body>
      </html>`,
      { waitUntil: 'load' }
    );
    return await page.screenshot({ type: 'png' });
  } catch {
    return params.imageBuffer;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
