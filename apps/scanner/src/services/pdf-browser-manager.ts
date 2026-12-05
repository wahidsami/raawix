import type { Browser, BrowserContext, Page } from 'playwright';
import { launchChromium } from '../crawler/browser-launch.js';
import { StructuredLogger } from '../utils/logger.js';

export interface PdfRenderPageOptions {
  renderRequestId: string;
  scanId?: string;
  locale?: 'en' | 'ar';
  profile?: 'executive' | 'technical' | 'thumbnail';
  viewport?: { width: number; height: number };
  timeoutMs?: number;
  blockExternalNetwork?: boolean;
}

const DEFAULT_PDF_TIMEOUT_MS = parseInt(process.env.PDF_RENDER_TIMEOUT_MS || '120000', 10);

function isTransientBrowserClosureError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('Target page, context or browser has been closed') ||
    msg.includes('Browser has been closed') ||
    msg.includes('Target closed') ||
    msg.includes('Page crashed') ||
    msg.includes('browser has disconnected')
  );
}

class PdfBrowserManager {
  private browser: Browser | null = null;
  private launchPromise: Promise<Browser> | null = null;
  private activeContexts = 0;

  async getBrowser(logger?: StructuredLogger, meta?: Record<string, unknown>): Promise<Browser> {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }

    if (this.launchPromise) {
      return this.launchPromise;
    }

    this.launchPromise = (async () => {
      const startedAt = Date.now();
      const browser = await launchChromium();
      this.browser = browser;

      browser.on('disconnected', () => {
        if (this.browser === browser) {
          this.browser = null;
        }
        const log = logger ?? new StructuredLogger();
        log.warn('PDF Chromium browser disconnected', {
          ...meta,
          activeContexts: this.activeContexts,
        });
      });

      logger?.info('PDF Chromium browser launched', {
        ...meta,
        launchMs: Date.now() - startedAt,
      });
      return browser;
    })();

    try {
      return await this.launchPromise;
    } finally {
      this.launchPromise = null;
    }
  }

  async resetBrowser(logger?: StructuredLogger, meta?: Record<string, unknown>): Promise<void> {
    const oldBrowser = this.browser;
    this.browser = null;
    if (oldBrowser) {
      logger?.warn('Resetting PDF Chromium browser instance', meta);
      await oldBrowser.close().catch(() => undefined);
    }
  }

  async withIsolatedPage<T>(
    options: PdfRenderPageOptions,
    fn: (page: Page, context: BrowserContext) => Promise<T>
  ): Promise<T> {
    const logger = new StructuredLogger(options.scanId);
    const timeoutMs = options.timeoutMs ?? DEFAULT_PDF_TIMEOUT_MS;
    const meta = {
      renderRequestId: options.renderRequestId,
      scanId: options.scanId,
      locale: options.locale,
      profile: options.profile,
    };

    const browser = await this.getBrowser(logger, meta);
    let context: BrowserContext | null = null;
    let page: Page | null = null;

    this.activeContexts += 1;
    try {
      context = await browser.newContext(
        options.viewport ? { viewport: options.viewport } : undefined
      );

      if (options.blockExternalNetwork !== false) {
        await context.route('**/*', (route) => {
          const url = route.request().url();
          if (
            url.startsWith('data:') ||
            url.startsWith('blob:') ||
            url.startsWith('about:')
          ) {
            return route.continue();
          }
          return route.abort('blockedbyclient');
        });
      }

      page = await context.newPage();
      page.setDefaultTimeout(timeoutMs);

      page.on('crash', () => {
        logger.error('PDF Chromium page crashed', meta);
      });

      return await fn(page, context);
    } finally {
      if (page) {
        await page.close().catch(() => undefined);
      }
      if (context) {
        await context.close().catch(() => undefined);
      }
      this.activeContexts = Math.max(0, this.activeContexts - 1);
    }
  }

  async withIsolatedPageRetry<T>(
    options: PdfRenderPageOptions,
    fn: (page: Page, context: BrowserContext) => Promise<T>
  ): Promise<T> {
    const logger = new StructuredLogger(options.scanId);
    try {
      return await this.withIsolatedPage(options, fn);
    } catch (error) {
      if (!isTransientBrowserClosureError(error)) {
        throw error;
      }

      logger.warn('Transient Chromium closure during PDF render; retrying once with fresh browser', {
        renderRequestId: options.renderRequestId,
        scanId: options.scanId,
        locale: options.locale,
        profile: options.profile,
        error: error instanceof Error ? error.message : String(error),
      });

      // Only reset if no other context is actively using the browser, or if browser already disconnected
      if (!this.browser?.isConnected() || this.activeContexts === 0) {
        await this.resetBrowser(logger, {
          renderRequestId: options.renderRequestId,
          scanId: options.scanId,
        });
      }

      return await this.withIsolatedPage(options, fn);
    }
  }

  getActiveContextCount(): number {
    return this.activeContexts;
  }

  isBrowserConnected(): boolean {
    return Boolean(this.browser && this.browser.isConnected());
  }

  async close(): Promise<void> {
    await this.resetBrowser();
  }
}

export const pdfBrowserManager = new PdfBrowserManager();
export { PdfBrowserManager, isTransientBrowserClosureError };
