import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

describe('Mission 05.10-C: Entity Resolution, Diagnostics & Telemetry CORS', () => {
  let dom: JSDOM;
  let window: any;
  let document: Document;
  let MapApiClient: any;
  let TelemetryDispatcher: any;
  let originalFetch: any;

  before(async () => {
    dom = new JSDOM(`
      <!DOCTYPE html>
      <html lang="en" data-raawi-entity-code="DEMO-LAB" data-raawi-api-url="https://test-api.unifinitylab.com">
      <head><title>Bad DOM Demo</title></head>
      <body>
        <h1>Test</h1>
      </body>
      </html>
    `, { url: 'https://bad-demo.unifinitylab.com/' });

    window = dom.window;
    document = window.document;
    (globalThis as any).window = window;
    (globalThis as any).document = document;

    const apiClientMod = await import('../src/core/api-client');
    MapApiClient = apiClientMod.MapApiClient;

    const telemetryMod = await import('../src/core/telemetry');
    TelemetryDispatcher = telemetryMod.TelemetryDispatcher;
  });

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe('Workstream E: Granular Error Diagnostics in MapApiClient', () => {
    it('notifies "entity-not-found" when API returns 404 with entity error', async () => {
      let notifiedStatus = '';
      let notifiedError = '';

      (globalThis as any).fetch = async () => {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: 'Entity not found for code: DEMO-LAB' }),
        };
      };

      const client = new MapApiClient({
        apiUrl: 'https://test-api.unifinitylab.com',
        entityCode: 'DEMO-LAB',
        timeoutMs: 1000,
      });

      client.subscribe((status, _data, error) => {
        notifiedStatus = status;
        if (error) notifiedError = error;
      });

      const res = await client.fetchPagePackage('https://bad-demo.unifinitylab.com/');
      assert.strictEqual(res, null);
      assert.strictEqual(notifiedStatus, 'entity-not-found');
      assert.match(notifiedError, /Entity not found/i);
    });

    it('notifies "unauthorized-domain" when API returns 404 with property domain error', async () => {
      let notifiedStatus = '';

      (globalThis as any).fetch = async () => {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: 'Property not found for domain: bad-demo.unifinitylab.com' }),
        };
      };

      const client = new MapApiClient({
        apiUrl: 'https://test-api.unifinitylab.com',
        entityCode: 'DEMO-LAB',
        timeoutMs: 1000,
      });

      client.subscribe((status) => {
        notifiedStatus = status;
      });

      await client.fetchPagePackage('https://bad-demo.unifinitylab.com/');
      assert.strictEqual(notifiedStatus, 'unauthorized-domain');
    });

    it('notifies "not-scanned" when API returns 404 for un-scanned page', async () => {
      let notifiedStatus = '';

      (globalThis as any).fetch = async () => {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: 'Page package not found. This page may not have been scanned yet.' }),
        };
      };

      const client = new MapApiClient({
        apiUrl: 'https://test-api.unifinitylab.com',
        entityCode: 'DEMO-LAB',
        timeoutMs: 1000,
      });

      client.subscribe((status) => {
        notifiedStatus = status;
      });

      await client.fetchPagePackage('https://bad-demo.unifinitylab.com/');
      assert.strictEqual(notifiedStatus, 'not-scanned');
    });

    it('notifies "map-unavailable" when page package has null assistiveMap', async () => {
      let notifiedStatus = '';

      (globalThis as any).fetch = async () => {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            url: 'https://bad-demo.unifinitylab.com/',
            matchedUrl: 'https://bad-demo.unifinitylab.com/',
            matchConfidence: 'high',
            assistiveMap: null,
          }),
        };
      };

      const client = new MapApiClient({
        apiUrl: 'https://test-api.unifinitylab.com',
        entityCode: 'DEMO-LAB',
        timeoutMs: 1000,
      });

      client.subscribe((status) => {
        notifiedStatus = status;
      });

      await client.fetchPagePackage('https://bad-demo.unifinitylab.com/');
      assert.strictEqual(notifiedStatus, 'map-unavailable');
    });
  });

  describe('Workstream D: Telemetry Dispatcher X-Entity-Code Header', () => {
    it('sends x-entity-code header with telemetry request when entityCode is set', async () => {
      let sentHeaders: any = null;

      (globalThis as any).fetch = async (_endpoint: string, options: any) => {
        sentHeaders = options.headers;
        return { ok: true, status: 200 };
      };

      const dispatcher = new TelemetryDispatcher({
        apiUrl: 'https://test-api.unifinitylab.com',
        entityCode: 'DEMO-LAB',
      });

      dispatcher.dispatch('test_event', { test: true });
      assert.ok(sentHeaders, 'Telemetry fetch must be dispatched');
      assert.strictEqual(sentHeaders['x-entity-code'], 'DEMO-LAB');
      assert.strictEqual(sentHeaders['Content-Type'], 'application/json');
    });
  });
});
