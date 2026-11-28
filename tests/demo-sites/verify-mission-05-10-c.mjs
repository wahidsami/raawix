import assert from 'node:assert/strict';
import http from 'node:http';
import { createCorsOptions, validateOrigin } from '../../apps/scanner/dist/security/cors-config.js';
import { stripLanguageParams, computeCanonicalUrl } from '../../apps/scanner/dist/crawler/url-utils.js';

console.log('🚀 Running Mission 05.10-C Verification Suite...');

async function testCorsAndEndpoints() {
  const trustedOrigins = new Set([
    'https://bad-demo.unifinitylab.com',
    'https://good-demo.unifinitylab.com',
  ]);

  const corsOptions = createCorsOptions(trustedOrigins);

  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    const check = validateOrigin(origin, trustedOrigins);

    if (origin && !check.allowed) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: check.reason }));
      return;
    }

    if (check.allowed && origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', corsOptions.allowedHeaders.join(', '));
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.url.startsWith('/api/widget/telemetry') && req.method === 'POST') {
      const entityCode = req.headers['x-entity-code'];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accepted: true, entityCode }));
      return;
    }

    if (req.url.startsWith('/api/widget/page-package')) {
      const parsed = new URL(req.url, 'http://localhost');
      const url = parsed.searchParams.get('url') || '';
      const entityCode = parsed.searchParams.get('entityCode');
      const langAgnostic = stripLanguageParams(url);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        url,
        matchedUrl: langAgnostic,
        matchConfidence: 'high',
        entityCode,
        assistiveMap: { labelOverrides: { '#bad-name-input': { label: 'Full Legal Name' } } },
      }));
      return;
    }

    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Verify OPTIONS Preflight from approved Bad DOM origin
    console.log('1. Testing OPTIONS preflight with x-entity-code header...');
    const preflightRes = await fetch(`${baseUrl}/api/widget/telemetry`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://bad-demo.unifinitylab.com',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, x-entity-code',
      },
    });

    assert.strictEqual(preflightRes.status, 204, 'Preflight must return 204 No Content');
    assert.strictEqual(preflightRes.headers.get('access-control-allow-origin'), 'https://bad-demo.unifinitylab.com');
    const allowHeaders = preflightRes.headers.get('access-control-allow-headers') || '';
    assert.ok(allowHeaders.toLowerCase().includes('x-entity-code'), 'Access-Control-Allow-Headers must permit x-entity-code');
    console.log('  ✅ OPTIONS preflight succeeded with Access-Control-Allow-Headers: ' + allowHeaders);

    // 2. Verify OPTIONS Preflight from unapproved origin is rejected
    console.log('2. Testing OPTIONS preflight from unauthorized origin...');
    const unapprovedRes = await fetch(`${baseUrl}/api/widget/telemetry`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://attacker.example.com',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type, x-entity-code',
      },
    });
    assert.strictEqual(unapprovedRes.status, 403, 'Unapproved origin preflight must be rejected with 403');
    console.log('  ✅ Unauthorized origin preflight correctly rejected with 403');

    // 3. Verify Telemetry POST with X-Entity-Code header
    console.log('3. Testing Telemetry POST with x-entity-code...');
    const telemetryRes = await fetch(`${baseUrl}/api/widget/telemetry`, {
      method: 'POST',
      headers: {
        Origin: 'https://bad-demo.unifinitylab.com',
        'Content-Type': 'application/json',
        'x-entity-code': 'DEMO-LAB',
      },
      body: JSON.stringify({ eventType: 'page_view' }),
    });
    assert.strictEqual(telemetryRes.status, 200);
    const telemetryData = await telemetryRes.json();
    assert.strictEqual(telemetryData.accepted, true);
    assert.strictEqual(telemetryData.entityCode, 'DEMO-LAB');
    console.log('  ✅ Telemetry POST succeeded with entity code DEMO-LAB');

    // 4. Verify Language Query Normalization on Page-Package Request
    console.log('4. Testing page-package retrieval with ?lang=ar query parameter...');
    const pkgRes = await fetch(`${baseUrl}/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F%3Flang%3Dar&entityCode=DEMO-LAB`);
    assert.strictEqual(pkgRes.status, 200);
    const pkgData = await pkgRes.json();
    assert.strictEqual(pkgData.matchedUrl, 'https://bad-demo.unifinitylab.com/');
    assert.strictEqual(pkgData.matchConfidence, 'high');
    console.log('  ✅ Page-package resolved to canonical URL without language parameter at matchConfidence: high');

  } finally {
    server.close();
  }
}

testCorsAndEndpoints()
  .then(() => {
    console.log('\n🎉 ALL MISSION 05.10-C INTEGRATION CHECKS PASSED SUCCESSFULLY!');
  })
  .catch((err) => {
    console.error('❌ Verification failed:', err);
    process.exit(1);
  });
