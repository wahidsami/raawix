/**
 * Embeds Noto TTFs as data URLs so Playwright/Chromium PDF output has glyphs
 * on hosts without Segoe UI (e.g. Docker) and does not depend on network fonts.
 */
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function assetsFontsDir(): string {
  return join(__dirname, '..', '..', 'assets', 'fonts');
}

function ttfDataSrc(buf: Buffer): string {
  return `url(data:font/ttf;base64,${buf.toString('base64')}) format('truetype')`;
}

function woff2DataSrc(buf: Buffer): string {
  return `url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2')`;
}

let cachedFontFaces: string | null = null;

export async function buildEmbeddedPdfFontFaces(): Promise<string> {
  if (cachedFontFaces) {
    return cachedFontFaces;
  }

  const base = assetsFontsDir();
  const [sans400, sans700, naskh400, naskh700, cairo400, cairo700] = await Promise.all([
    readFile(join(base, 'NotoSans-Regular.ttf')),
    readFile(join(base, 'NotoSans-Bold.ttf')),
    readFile(join(base, 'NotoNaskhArabic-Regular.ttf')),
    readFile(join(base, 'NotoNaskhArabic-Bold.ttf')),
    readFile(join(base, 'Cairo-Regular.woff2')).catch(() => null),
    readFile(join(base, 'Cairo-Bold.woff2')).catch(() => null),
  ]);

  const cairoRules =
    cairo400 && cairo700
      ? `\n@font-face{font-family:'Cairo';font-style:normal;font-weight:400;font-display:block;src:${woff2DataSrc(cairo400)};}\n@font-face{font-family:'Cairo';font-style:normal;font-weight:700;font-display:block;src:${woff2DataSrc(cairo700)};}`
      : '';

  cachedFontFaces = `<style id="pdf-embedded-fonts">
@font-face{font-family:'Noto Sans';font-style:normal;font-weight:400;font-display:block;src:${ttfDataSrc(sans400)};}
@font-face{font-family:'Noto Sans';font-style:normal;font-weight:700;font-display:block;src:${ttfDataSrc(sans700)};}
@font-face{font-family:'Noto Naskh Arabic';font-style:normal;font-weight:400;font-display:block;src:${ttfDataSrc(naskh400)};}
@font-face{font-family:'Noto Naskh Arabic';font-style:normal;font-weight:700;font-display:block;src:${ttfDataSrc(naskh700)};}${cairoRules}
</style>`;

  return cachedFontFaces;
}
