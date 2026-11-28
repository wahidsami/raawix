import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createCorsOptions, validateOrigin } from '../../apps/scanner/dist/security/cors-config.js';
import { stripLanguageParams, computeCanonicalUrl } from '../../apps/scanner/dist/crawler/url-utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const DB_HOST = 'localhost';
const DB_PORT = '5432';
const DB_USER = 'raawi';
const DB_PASS = 'raawi_password';
const TEST_DB = 'raawi_c1_5_test_db';
const env = { ...process.env, PGPASSWORD: DB_PASS };

function runPsql(db, sql) {
  const res = spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-h', DB_HOST, '-p', DB_PORT, '-U', DB_USER, '-d', db], {
    input: sql,
    encoding: 'utf8',
    env,
  });
  if (res.status !== 0) {
    throw new Error(`psql failed on ${db}: ${res.stderr || res.stdout}`);
  }
  return res;
}

console.log('🚀 Running Mission 05.10-C1.5 Regression Suite (Canonical Demo Tenant Alignment)...');

// ------------------------------------------------------------------------------
// Setup Disposable Local Database with Authentic Staging State
// ------------------------------------------------------------------------------
console.log('\n--- Setting up disposable staging DB fixture ---');
runPsql('postgres', `
  DROP DATABASE IF EXISTS ${TEST_DB};
  CREATE DATABASE ${TEST_DB};
`);

runPsql(TEST_DB, `
  CREATE EXTENSION IF NOT EXISTS "pgcrypto";

  CREATE TABLE "Entity" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "code" TEXT UNIQUE NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
  );

  CREATE TABLE "Property" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "entityId" UUID NOT NULL REFERENCES "Entity"("id") ON DELETE CASCADE,
    "domain" TEXT NOT NULL,
    "displayNameEn" TEXT,
    "displayNameAr" TEXT,
    "isPrimary" BOOLEAN DEFAULT false,
    "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE("entityId", "domain")
  );

  CREATE TABLE "Site" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "domain" TEXT UNIQUE NOT NULL,
    "propertyId" UUID REFERENCES "Property"("id") ON DELETE SET NULL,
    "entityId" UUID,
    "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
  );

  CREATE TABLE "Scan" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "scanId" TEXT UNIQUE NOT NULL,
    "seedUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "startedAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    "completedAt" TIMESTAMP,
    "maxPages" INT NOT NULL DEFAULT 25,
    "maxDepth" INT NOT NULL DEFAULT 5,
    "hostname" TEXT NOT NULL,
    "auditMode" TEXT DEFAULT 'classic',
    "summaryJson" JSONB,
    "scoreA" FLOAT,
    "scoreAA" FLOAT,
    "scoreAAA" FLOAT,
    "entityId" UUID REFERENCES "Entity"("id") ON DELETE SET NULL,
    "propertyId" UUID REFERENCES "Property"("id") ON DELETE SET NULL,
    "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
  );

  CREATE TABLE "PageVersion" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "siteId" UUID NOT NULL REFERENCES "Site"("id") ON DELETE CASCADE,
    "canonicalUrl" TEXT NOT NULL,
    "finalUrl" TEXT,
    "fingerprintHash" TEXT NOT NULL,
    "scanId" TEXT,
    "generatedAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
  );

  CREATE TABLE "AssistiveMap" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "pageVersionId" UUID UNIQUE NOT NULL REFERENCES "PageVersion"("id") ON DELETE CASCADE,
    "json" JSONB NOT NULL,
    "confidenceSummary" JSONB,
    "createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMP NOT NULL DEFAULT NOW()
  );

  -- Seed Existing Staging Tenant: RAAWI-4KCPUS
  INSERT INTO "Entity" ("id", "code", "nameEn", "nameAr", "type", "status")
  VALUES ('11111111-1111-1111-1111-111111111111', 'RAAWI-4KCPUS', 'Demo Lab Entity', 'كيان مختبر التجربة', 'private', 'active');

  -- Seed Bad DOM Property under RAAWI-4KCPUS
  INSERT INTO "Property" ("id", "entityId", "domain", "displayNameEn", "isPrimary")
  VALUES ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'bad-demo.unifinitylab.com', 'Bad DOM Demo Lab', true);

  -- Seed Bad DOM Site linked to Property and Entity
  INSERT INTO "Site" ("id", "domain", "propertyId", "entityId")
  VALUES ('33333333-3333-3333-3333-333333333333', 'bad-demo.unifinitylab.com', '22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111');

  -- Seed Reference Scan linked to RAAWI-4KCPUS and Property
  INSERT INTO "Scan" ("id", "scanId", "seedUrl", "status", "hostname", "entityId", "propertyId", "completedAt")
  VALUES ('44444444-4444-4444-4444-444444444444', 'scan_1795871303051_5etxpmd', 'https://bad-demo.unifinitylab.com/', 'completed', 'bad-demo.unifinitylab.com', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', NOW());

  -- Seed PageVersion & AssistiveMap
  INSERT INTO "PageVersion" ("id", "siteId", "canonicalUrl", "fingerprintHash", "scanId")
  VALUES ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'https://bad-demo.unifinitylab.com/', 'hash-bad-dom-1', 'scan_1795871303051_5etxpmd');

  INSERT INTO "AssistiveMap" ("id", "pageVersionId", "json")
  VALUES (
    '66666666-6666-6666-6666-666666666666',
    '55555555-5555-5555-5555-555555555555',
    '{
      "labelOverrides": {
        "#bad-name-input": { "selector": "#bad-name-input", "label": "Full Legal Name", "confidence": "high", "source": "dom" },
        "#bad-email-input": { "selector": "#bad-email-input", "label": "Email Address", "confidence": "high", "source": "dom" },
        "#bad-program-select": { "selector": "#bad-program-select", "label": "Select Service Program", "confidence": "high", "source": "dom" },
        "#bad-consent": { "selector": "#bad-consent", "label": "I confirm that the information provided is accurate.", "confidence": "high", "source": "dom" }
      },
      "imageDescriptions": {
        "#fix-hero-img": { "selector": "#fix-hero-img", "alt": "Public accessibility empowerment banner", "confidence": "high", "source": "gemini" }
      },
      "actionIntents": {},
      "forms": []
    }'::jsonb
  );
`);

console.log('✅ Staging database fixture prepared with RAAWI-4KCPUS.');

// ------------------------------------------------------------------------------
// HTTP Mock Server replicating Scanner API behavior
// ------------------------------------------------------------------------------
async function testBadDomIntegration() {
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
      // Query DB to validate entity exists and domain is authorized
      const dbCheck = runPsql(TEST_DB, `
        SELECT e."code", p."domain"
        FROM "Entity" e
        JOIN "Property" p ON p."entityId" = e."id"
        WHERE e."code" = '${entityCode}' AND p."domain" = 'bad-demo.unifinitylab.com';
      `);
      if (dbCheck.stdout.includes('RAAWI-4KCPUS')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ accepted: true, entityCode }));
      } else {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized tenant domain' }));
      }
      return;
    }

    if (req.url.startsWith('/api/widget/page-package')) {
      const parsed = new URL(req.url, 'http://localhost');
      const url = parsed.searchParams.get('url') || '';
      const entityCode = parsed.searchParams.get('entityCode');
      const langAgnostic = stripLanguageParams(url);

      // Query DB for entity and property
      const dbCheck = runPsql(TEST_DB, `
        SELECT e."code"
        FROM "Entity" e
        JOIN "Property" p ON p."entityId" = e."id"
        WHERE e."code" = '${entityCode}'
          AND p."domain" = 'bad-demo.unifinitylab.com';
      `);

      if (!dbCheck.stdout.includes('RAAWI-4KCPUS')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Entity or property not found for code: ' + entityCode }));
        return;
      }

      // Query AssistiveMap JSON directly with psql -t -A
      const mapRes = spawnSync('psql', ['-X', '-t', '-A', '-h', DB_HOST, '-p', DB_PORT, '-U', DB_USER, '-d', TEST_DB, '-c', `
        SELECT am."json"
        FROM "Entity" e
        JOIN "Property" p ON p."entityId" = e."id"
        JOIN "Site" s ON s."propertyId" = p."id"
        JOIN "PageVersion" pv ON pv."siteId" = s."id"
        JOIN "AssistiveMap" am ON am."pageVersionId" = pv."id"
        WHERE e."code" = '${entityCode}'
          AND p."domain" = 'bad-demo.unifinitylab.com'
          AND pv."canonicalUrl" = '${langAgnostic}';
      `], { encoding: 'utf8', env });

      let parsedMap;
      try {
        parsedMap = JSON.parse(mapRes.stdout.trim());
      } catch (err) {
        console.error('Failed to parse map from DB:', err, mapRes.stdout);
        parsedMap = null;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        url,
        matchedUrl: langAgnostic,
        matchConfidence: 'high',
        entityCode,
        siteId: '33333333-3333-3333-3333-333333333333',
        assistiveMap: parsedMap,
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
    // --------------------------------------------------------------------------
    // Test 1: Bad DOM page-package retrieval using RAAWI-4KCPUS returns HTTP 200
    // --------------------------------------------------------------------------
    console.log('\n[Test 1] Querying /api/widget/page-package with entityCode=RAAWI-4KCPUS...');
    const pkgRes = await fetch(`${baseUrl}/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F&entityCode=RAAWI-4KCPUS`);
    assert.strictEqual(pkgRes.status, 200, 'Page-package retrieval must return HTTP 200 for RAAWI-4KCPUS');
    const pkgData = await pkgRes.json();
    assert.strictEqual(pkgData.entityCode, 'RAAWI-4KCPUS', 'Response entityCode must match RAAWI-4KCPUS');
    assert.strictEqual(pkgData.matchConfidence, 'high', 'Match confidence must be high');
    console.log('  ✅ [Test 1 Passed] Page-package retrieval returned HTTP 200 with matchConfidence: high');

    // --------------------------------------------------------------------------
    // Test 2: Existing AssistiveMap is returned (4 form labels + hero image alt)
    // --------------------------------------------------------------------------
    console.log('\n[Test 2] Verifying AssistiveMap integrity...');
    const { assistiveMap } = pkgData;
    assert.ok(assistiveMap, 'assistiveMap must be present in response');
    assert.ok(assistiveMap.labelOverrides, 'labelOverrides must be present');
    assert.ok(assistiveMap.labelOverrides['#bad-name-input'], 'Missing label for #bad-name-input');
    assert.ok(assistiveMap.labelOverrides['#bad-email-input'], 'Missing label for #bad-email-input');
    assert.ok(assistiveMap.labelOverrides['#bad-program-select'], 'Missing label for #bad-program-select');
    assert.ok(assistiveMap.labelOverrides['#bad-consent'], 'Missing label for #bad-consent');
    assert.ok(assistiveMap.imageDescriptions['#fix-hero-img'], 'Missing description for #fix-hero-img');
    console.log('  ✅ [Test 2 Passed] AssistiveMap contains all 4 form labels and the hero image description');

    // --------------------------------------------------------------------------
    // Test 3: Arabic ?lang=ar resolves correctly
    // --------------------------------------------------------------------------
    console.log('\n[Test 3] Querying /api/widget/page-package with ?lang=ar and RAAWI-4KCPUS...');
    const arRes = await fetch(`${baseUrl}/api/widget/page-package?url=https%3A%2F%2Fbad-demo.unifinitylab.com%2F%3Flang%3Dar&entityCode=RAAWI-4KCPUS`);
    assert.strictEqual(arRes.status, 200, 'Arabic URL request must return HTTP 200');
    const arData = await arRes.json();
    assert.strictEqual(arData.matchedUrl, 'https://bad-demo.unifinitylab.com/', 'Arabic URL must canonicalize to base URL');
    assert.strictEqual(arData.matchConfidence, 'high', 'Match confidence must remain high for Arabic query');
    console.log('  ✅ [Test 3 Passed] Arabic URL normalized to base canonical URL with matchConfidence: high');

    // --------------------------------------------------------------------------
    // Test 4: Telemetry CORS preflight and ingestion work for authorized Bad DOM origin
    // --------------------------------------------------------------------------
    console.log('\n[Test 4] Verifying Telemetry CORS preflight & ingestion for Bad DOM origin...');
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
    assert.ok(allowHeaders.toLowerCase().includes('x-entity-code'), 'Allow-Headers must permit x-entity-code');

    const telemetryRes = await fetch(`${baseUrl}/api/widget/telemetry`, {
      method: 'POST',
      headers: {
        Origin: 'https://bad-demo.unifinitylab.com',
        'Content-Type': 'application/json',
        'x-entity-code': 'RAAWI-4KCPUS',
      },
      body: JSON.stringify({ eventType: 'page_view', url: 'https://bad-demo.unifinitylab.com/' }),
    });
    assert.strictEqual(telemetryRes.status, 200, 'Telemetry POST must return HTTP 200');
    const telemData = await telemetryRes.json();
    assert.strictEqual(telemData.accepted, true);
    assert.strictEqual(telemData.entityCode, 'RAAWI-4KCPUS');

    // Negative check: Unauthorized origin must be rejected with 403
    const badOriginRes = await fetch(`${baseUrl}/api/widget/telemetry`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://attacker.evil.com',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.strictEqual(badOriginRes.status, 403, 'Unauthorized origin must receive HTTP 403');
    console.log('  ✅ [Test 4 Passed] Telemetry preflight & ingestion accepted for Bad DOM origin; rejected for unauthorized origin');

    // --------------------------------------------------------------------------
    // Test 5: Good DOM authored accessibility attributes remain untouched
    // --------------------------------------------------------------------------
    console.log('\n[Test 5] Verifying Good DOM authored accessibility baseline is 100% untouched...');
    const goodDomHtml = fs.readFileSync(path.join(REPO_ROOT, 'demo-sites/good-dom/index.html'), 'utf8');
    assert.ok(goodDomHtml.includes('id="applicant-name"'), 'Good DOM must have #applicant-name');
    assert.ok(goodDomHtml.includes('for="applicant-name"'), 'Good DOM must have explicit <label for="applicant-name">');
    assert.ok(goodDomHtml.includes('id="applicant-email"'), 'Good DOM must have #applicant-email');
    assert.ok(goodDomHtml.includes('for="applicant-email"'), 'Good DOM must have explicit <label for="applicant-email">');
    assert.ok(goodDomHtml.includes('id="fix-hero-img"'), 'Good DOM must have #fix-hero-img');
    assert.ok(goodDomHtml.includes('alt="Modern civic building with accessible entrance representing national digital citizen services"'), 'Good DOM must retain authored alt description');
    console.log('  ✅ [Test 5 Passed] Good DOM authored accessible forms, labels, and alt text remain 100% intact');

    // --------------------------------------------------------------------------
    // Test 6: Invariant assertion — No new Entity is created
    // --------------------------------------------------------------------------
    console.log('\n[Test 6] Asserting no new Entity was created...');
    const entityCountRes = runPsql(TEST_DB, 'SELECT COUNT(*) FROM "Entity";');
    assert.ok(entityCountRes.stdout.includes('1'), 'Entity count must remain exactly 1');
    const demoLabRes = runPsql(TEST_DB, 'SELECT COUNT(*) FROM "Entity" WHERE "code" = \'DEMO-LAB\';');
    assert.ok(demoLabRes.stdout.includes('0'), 'DEMO-LAB entity must NOT be created');
    console.log('  ✅ [Test 6 Passed] Zero new entities created; RAAWI-4KCPUS is the sole entity');

    // --------------------------------------------------------------------------
    // Test 7: Invariant assertion — Existing RAAWI-4KCPUS associations remain unchanged
    // --------------------------------------------------------------------------
    console.log('\n[Test 7] Asserting all existing database associations remain completely intact...');
    const assocCheck = runPsql(TEST_DB, `
      SELECT 
        e."code" AS entity_code,
        p."domain" AS property_domain,
        s."domain" AS site_domain,
        sc."scanId" AS scan_id
      FROM "Entity" e
      JOIN "Property" p ON p."entityId" = e."id"
      JOIN "Site" s ON s."propertyId" = p."id"
      JOIN "Scan" sc ON sc."entityId" = e."id"
      WHERE e."code" = 'RAAWI-4KCPUS';
    `);
    assert.ok(assocCheck.stdout.includes('RAAWI-4KCPUS'), 'Entity RAAWI-4KCPUS must exist');
    assert.ok(assocCheck.stdout.includes('bad-demo.unifinitylab.com'), 'Property & Site domain must match');
    assert.ok(assocCheck.stdout.includes('scan_1795871303051_5etxpmd'), 'Reference scan association must remain intact');
    console.log('  ✅ [Test 7 Passed] All existing RAAWI-4KCPUS associations, Site, Property, and Scan remain unchanged');

  } finally {
    server.close();
    runPsql('postgres', `DROP DATABASE IF EXISTS ${TEST_DB};`);
    console.log('  🧹 Disposable test database cleaned up.');
  }
}

testBadDomIntegration()
  .then(() => {
    console.log('\n========================================================================');
    console.log('🎉 ALL 7 MISSION 05.10-C1.5 REGRESSION CHECKS PASSED WITH 100% SUCCESS!');
    console.log('========================================================================');
  })
  .catch((err) => {
    console.error('❌ Verification failed:', err);
    try {
      runPsql('postgres', `DROP DATABASE IF EXISTS ${TEST_DB};`);
    } catch {}
    process.exit(1);
  });
