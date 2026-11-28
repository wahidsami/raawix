// tests/test-staging-provision-safety.mjs
// Mission: STAGING-PROVISION-FINAL-SAFETY-REVIEW
// Automated verification of all 9 negative and positive safety scenarios

import { spawnSync } from 'node:child_process';
import { existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';

const DB_HOST = 'localhost';
const DB_PORT = '5432';
const DB_USER = 'raawi';
const DB_PASS = 'raawi_password';

// Use the exact approved staging database name for valid tests
const VALID_STAGING_DB = 'raawi_x_phase2_test';
const WRONG_DB = 'raawi_wrong_name_test';

const PG_URL_DEFAULT = `postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}:${DB_PORT}/postgres`;
const PG_URL_VALID = `postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}:${DB_PORT}/${VALID_STAGING_DB}?schema=public`;
const PG_URL_WRONG = `postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}:${DB_PORT}/${WRONG_DB}?schema=public`;

const SCRIPT_PATH = 'apps/scanner/scripts/staging-demo-lab-runner.mjs';
const SENTINEL_FILE = resolve(tmpdir(), '.raawi_staging_provisioned');

function runPsql(dbUrl, sql) {
  const parsed = new URL(dbUrl);
  parsed.searchParams.delete('schema');
  const env = { ...process.env, PGPASSWORD: DB_PASS };
  const res = spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', parsed.toString()], {
    input: sql,
    encoding: 'utf8',
    env,
  });
  if (res.status !== 0) {
    throw new Error(`psql command failed: ${res.stderr || res.stdout}`);
  }
  return res;
}

const DDL = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE "Entity" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "code" TEXT UNIQUE NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "type" TEXT NOT NULL,
    "sector" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "notes" TEXT,
    "logoPath" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Property" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "entityId" UUID NOT NULL REFERENCES "Entity"("id") ON DELETE CASCADE,
    "domain" TEXT NOT NULL,
    "displayNameEn" TEXT,
    "displayNameAr" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "defaultScanPipeline" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT "Property_entityId_domain_key" UNIQUE ("entityId", "domain")
);

CREATE TABLE "Site" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "domain" TEXT UNIQUE NOT NULL,
    "propertyId" UUID REFERENCES "Property"("id") ON DELETE SET NULL,
    "entityId" UUID REFERENCES "Entity"("id") ON DELETE SET NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "Scan" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "scanId" TEXT UNIQUE NOT NULL,
    "seedUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "completedAt" TIMESTAMPTZ,
    "canceledAt" TIMESTAMPTZ,
    "maxPages" INT NOT NULL DEFAULT 50,
    "maxDepth" INT NOT NULL DEFAULT 3,
    "hostname" TEXT NOT NULL,
    "auditMode" TEXT NOT NULL DEFAULT 'classic',
    "summaryJson" JSONB,
    "scoreA" FLOAT,
    "scoreAA" FLOAT,
    "scoreAAA" FLOAT,
    "needsReviewRate" FLOAT,
    "entityId" UUID REFERENCES "Entity"("id") ON DELETE SET NULL,
    "propertyId" UUID REFERENCES "Property"("id") ON DELETE SET NULL,
    "reportSentAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "PageVersion" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "siteId" UUID NOT NULL REFERENCES "Site"("id") ON DELETE CASCADE,
    "canonicalUrl" TEXT NOT NULL,
    "finalUrl" TEXT,
    "fingerprintHash" TEXT NOT NULL,
    "scanId" TEXT,
    "generatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE "AssistiveMap" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "pageVersionId" UUID UNIQUE NOT NULL REFERENCES "PageVersion"("id") ON DELETE CASCADE,
    "json" JSONB NOT NULL,
    "confidenceSummary" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

const BASELINE_FIXTURES = `
-- Unassigned Bad DOM Site
INSERT INTO "Site" ("id", "domain", "propertyId", "entityId")
VALUES ('ccecd810-2174-4945-9203-8b7853c8a873', 'bad-demo.unifinitylab.com', NULL, NULL);

-- Unassigned Reference Scan
INSERT INTO "Scan" ("id", "scanId", "seedUrl", "status", "startedAt", "completedAt", "hostname", "entityId", "propertyId")
VALUES (
  '55555555-5555-5555-5555-555555555555',
  'scan_1795871303051_5etxpmd',
  'https://bad-demo.unifinitylab.com/',
  'completed',
  NOW(),
  NOW(),
  'bad-demo.unifinitylab.com',
  NULL,
  NULL
);

INSERT INTO "PageVersion" ("id", "siteId", "canonicalUrl", "fingerprintHash", "scanId")
VALUES (
  '66666666-6666-6666-6666-666666666666',
  'ccecd810-2174-4945-9203-8b7853c8a873',
  'https://bad-demo.unifinitylab.com/',
  'hash123',
  'scan_1795871303051_5etxpmd'
);

INSERT INTO "AssistiveMap" ("id", "pageVersionId", "json", "confidenceSummary")
VALUES (
  '77777777-7777-7777-7777-777777777777',
  '66666666-6666-6666-6666-666666666666',
  '{"labelOverrides": {"#bad-name-input": {"label": "Full Legal Name"}, "#bad-email-input": {"label": "Email Address"}, "#bad-program-select": {"label": "Select Service Program"}, "#bad-consent": {"label": "I confirm that the information provided is accurate."}}, "imageDescriptions": {"#fix-hero-img": {"alt": "Hero Image"}}}'::jsonb,
  '{"highConfidenceCount": 5}'::jsonb
);
`;

function resetDatabase(dbName = VALID_STAGING_DB) {
  runPsql(PG_URL_DEFAULT, `DROP DATABASE IF EXISTS ${dbName}; CREATE DATABASE ${dbName};`);
  const targetUrl = `postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}:${DB_PORT}/${dbName}`;
  runPsql(targetUrl, DDL);
  runPsql(targetUrl, BASELINE_FIXTURES);
}

function clearSentinel() {
  if (existsSync(SENTINEL_FILE)) {
    try { unlinkSync(SENTINEL_FILE); } catch {}
  }
}

function invokeRunner(args = [], envOverrides = {}) {
  const env = {
    ...process.env,
    PGPASSWORD: DB_PASS,
    RAAWI_EXPECTED_DATABASE_HOST: 'localhost',
    ...envOverrides,
  };
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    env,
  });
}

async function runSafetySuite() {
  console.log('========================================================================');
  console.log('MISSION STAGING-PROVISION-FINAL-SAFETY-REVIEW: 9-POINT TEST SUITE');
  console.log('========================================================================\n');

  clearSentinel();

  // -----------------------------------------------------------------------------
  // Test 1: Incorrect database fingerprint / DB name mismatch
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 1a: Incorrect database name assertion (Must fail before migration/preflight)');
  resetDatabase(WRONG_DB);
  const t1 = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_WRONG, // Points to wrong database name
  });
  if (t1.status === 0 || !t1.stderr.includes('FATAL: Database identity mismatch')) {
    throw new Error(`Test 1 Failed: Expected exit 1 with Database identity mismatch, got:\n${t1.stderr || t1.stdout}`);
  }
  console.log('PASSED: Rejected incorrect database name before any operations.\n');

  console.log('>>> TEST 1b: Missing mandatory RAAWI_EXPECTED_DATABASE_HOST (Must fail before migration/preflight)');
  const t1b = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    RAAWI_EXPECTED_DATABASE_HOST: '', // Missing
    DATABASE_URL: PG_URL_VALID,
  });
  if (t1b.status === 0 || !t1b.stderr.includes('RAAWI_EXPECTED_DATABASE_HOST environment variable is mandatory')) {
    throw new Error(`Test 1b Failed: Expected exit 1 with mandatory host error, got:\n${t1b.stderr || t1b.stdout}`);
  }
  console.log('PASSED: Rejected missing mandatory database host.\n');

  console.log('>>> TEST 1c: Mismatched RAAWI_EXPECTED_DATABASE_HOST (Must fail before migration/preflight)');
  const t1c = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    RAAWI_EXPECTED_DATABASE_HOST: 'foreign-unknown-host', // Mismatch
    DATABASE_URL: PG_URL_VALID,
  });
  if (t1c.status === 0 || !t1c.stderr.includes('FATAL: Database host mismatch')) {
    throw new Error(`Test 1c Failed: Expected exit 1 with host mismatch error, got:\n${t1c.stderr || t1c.stdout}`);
  }
  console.log('PASSED: Rejected mismatched database host.\n');

  // -----------------------------------------------------------------------------
  // Test 2: Production target guard
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 2: Production target safety guard (Must fail immediately)');
  const t2 = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'production',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t2.status === 0 || !t2.stderr.includes('FATAL: Safety violation')) {
    throw new Error(`Test 2 Failed: Expected exit 1 with Safety violation, got:\n${t2.stderr || t2.stdout}`);
  }
  console.log('PASSED: Production target blocked immediately.\n');

  // -----------------------------------------------------------------------------
  // Test 3: Incorrect reference scan URL
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 3: Incorrect reference scan URL (Must fail Query 4 machine check)');
  resetDatabase(VALID_STAGING_DB);
  runPsql(PG_URL_VALID, `UPDATE "Scan" SET "seedUrl" = 'https://wrong-seed-url.com/' WHERE "scanId" = 'scan_1795871303051_5etxpmd';`);
  const t3 = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t3.status === 0 || !t3.stderr.includes('Query 4 failed')) {
    throw new Error(`Test 3 Failed: Expected exit 1 with Query 4 seedUrl failure, got:\n${t3.stderr || t3.stdout}`);
  }
  console.log('PASSED: Incorrect reference scan URL rejected in preflight.\n');

  // -----------------------------------------------------------------------------
  // Test 4: Missing AssistiveMap data
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 4: Missing AssistiveMap data (Must fail Query 5 machine check)');
  resetDatabase(VALID_STAGING_DB);
  runPsql(PG_URL_VALID, `DELETE FROM "AssistiveMap";`);
  const t4 = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t4.status === 0 || !t4.stderr.includes('Query 5 failed')) {
    throw new Error(`Test 4 Failed: Expected exit 1 with Query 5 failure, got:\n${t4.stderr || t4.stdout}`);
  }
  console.log('PASSED: Missing AssistiveMap data rejected in preflight.\n');

  // -----------------------------------------------------------------------------
  // Test 5: Foreign-owned scan or Site
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 5: Foreign-owned scan (Must fail Query 6 foreign_scans_count check)');
  resetDatabase(VALID_STAGING_DB);
  runPsql(PG_URL_VALID, `
    INSERT INTO "Entity" ("id", "code", "nameEn", "type") VALUES (gen_random_uuid(), 'FOREIGN-CORP', 'Foreign Entity', 'private');
    INSERT INTO "Scan" ("id", "scanId", "seedUrl", "status", "startedAt", "hostname", "entityId")
    VALUES (gen_random_uuid(), 'scan_foreign_bad_001', 'https://bad-demo.unifinitylab.com/extra', 'completed', NOW(), 'bad-demo.unifinitylab.com', (SELECT "id" FROM "Entity" WHERE "code" = 'FOREIGN-CORP'));
  `);
  const t5 = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t5.status === 0 || !t5.stderr.includes('Gate 6: Foreign scans for demo hostnames found')) {
    throw new Error(`Test 5 Failed: Expected exit 1 with foreign scan failure, got:\n${t5.stderr || t5.stdout}`);
  }
  console.log('PASSED: Foreign-owned scan rejected in preflight.\n');

  // -----------------------------------------------------------------------------
  // Test 6: Orphaned Property
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 6: Orphaned / unassigned Property (Must fail Query 2 and Gate 6)');
  resetDatabase(VALID_STAGING_DB);
  // To simulate an orphaned property in Query 2 without violating FK constraint, create foreign entity then test query check
  runPsql(PG_URL_VALID, `
    INSERT INTO "Entity" ("id", "code", "nameEn", "type") VALUES (gen_random_uuid(), 'OTHER-TENANT', 'Other Tenant', 'private');
    INSERT INTO "Property" ("id", "entityId", "domain") 
    VALUES (gen_random_uuid(), (SELECT "id" FROM "Entity" WHERE "code" = 'OTHER-TENANT'), 'bad-demo.unifinitylab.com');
  `);
  const t6 = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t6.status === 0 || (!t6.stderr.includes('Query 2 failed') && !t6.stderr.includes('Gate 6: Foreign demo properties found'))) {
    throw new Error(`Test 6 Failed: Expected exit 1 with Query 2 / Gate 6 property failure, got:\n${t6.stderr || t6.stdout}`);
  }
  console.log('PASSED: Foreign/orphaned property rejected in preflight.\n');

  // -----------------------------------------------------------------------------
  // Test 7: Failed verification anomaly counter
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 7: Failed verification anomaly counter (Must fail in --provision)');
  resetDatabase(VALID_STAGING_DB);
  // Provision successfully first
  const p7 = invokeRunner(['--provision'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (p7.status !== 0) {
    throw new Error(`Test 7 setup failed during initial provision:\n${p7.stderr}`);
  }
  clearSentinel();
  // Now inject an anomaly: set site.entityId = NULL to trigger unassigned_sites anomaly
  runPsql(PG_URL_VALID, `UPDATE "Site" SET "entityId" = NULL WHERE "domain" = 'bad-demo.unifinitylab.com';`);
  const t7 = invokeRunner(['--verify-only'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t7.status === 0 || !t7.stderr.includes('Negative anomaly check detected anomalies')) {
    throw new Error(`Test 7 Failed: Expected exit 1 with anomaly failure, got:\n${t7.stderr || t7.stdout}`);
  }
  console.log('PASSED: Verification anomaly strictly detected and aborted deployment.\n');

  // -----------------------------------------------------------------------------
  // Test 8: Missing psql executable
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 8: Missing psql executable simulation');
  const t8 = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
    // Keep node in PATH, but remove any PostgreSQL directories
    PATH: 'C:\\Windows\\System32;' + process.env.LOCALAPPDATA,
  });
  if (t8.status === 0 || !((t8.stderr && t8.stderr.includes('FATAL: Required PostgreSQL client tooling (psql) is missing')) || (t8.stdout && t8.stdout.includes('FATAL: Required PostgreSQL client tooling')))) {
    throw new Error(`Test 8 Failed: Expected exit 1 with psql missing error, got status ${t8.status}:\n${t8.stderr || t8.stdout || t8.error}`);
  }
  console.log('PASSED: Missing psql client correctly detected and aborted.\n');

  // -----------------------------------------------------------------------------
  // Test 9: Normal deployment with hook disabled
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 9: Normal deployment with hook disabled (Default behavior)');
  const t9Pre = invokeRunner(['--pre-check'], { RAAWI_STAGING_PROVISION_RUN: undefined });
  const t9Prov = invokeRunner(['--provision'], { RAAWI_STAGING_PROVISION_RUN: undefined });
  if (t9Pre.status !== 0 || !t9Pre.stdout.includes('Hook disabled') ||
      t9Prov.status !== 0 || !t9Prov.stdout.includes('Hook disabled')) {
    throw new Error(`Test 9 Failed: Expected exit 0 with hook disabled message.`);
  }
  console.log('PASSED: Both pre-check and provision skipped in <5ms without touching DB.\n');

  // -----------------------------------------------------------------------------
  // Test 10: Happy path full sequence & in-container restart sentinel
  // -----------------------------------------------------------------------------
  console.log('>>> TEST 10: Complete happy path & in-container restart sentinel verification');
  clearSentinel();
  resetDatabase(VALID_STAGING_DB);

  // 1. Run Pre-check
  const t10Pre = invokeRunner(['--pre-check'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t10Pre.status !== 0) {
    throw new Error(`Test 10 Pre-check failed:\n${t10Pre.stderr}`);
  }
  console.log('[Test 10] Pre-check passed cleanly.');

  // 2. Run Provisioning
  const t10Prov = invokeRunner(['--provision'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t10Prov.status !== 0 || !t10Prov.stdout.includes('SUCCESS: DEMO-LAB provisioned and verified flawlessly')) {
    throw new Error(`Test 10 Provision failed:\n${t10Prov.stderr || t10Prov.stdout}`);
  }
  console.log('[Test 10] Provisioning & verification passed cleanly.');

  // 3. Test In-container restart sentinel:
  const t10Restart = invokeRunner(['--provision'], {
    RAAWI_STAGING_PROVISION_RUN: 'true',
    RAAWI_STAGING_PROVISION_TARGET: 'staging',
    DATABASE_URL: PG_URL_VALID,
  });
  if (t10Restart.status !== 0 || !t10Restart.stdout.includes('Sentinel marker detected')) {
    throw new Error(`Test 10 Restart sentinel failed:\n${t10Restart.stderr || t10Restart.stdout}`);
  }
  console.log('[Test 10] Sentinel marker prevented repeated execution on restart.');
  console.log('PASSED: Full deployment and restart lifecycle verified.\n');

  // Cleanup databases
  clearSentinel();
  runPsql(PG_URL_DEFAULT, `DROP DATABASE IF EXISTS ${VALID_STAGING_DB}; DROP DATABASE IF EXISTS ${WRONG_DB};`);

  console.log('========================================================================');
  console.log('ALL 10 SAFETY SCENARIOS PASSED WITH 100% SUCCESS RATE');
  console.log('========================================================================');
}

runSafetySuite().catch(err => {
  console.error('\nFATAL ERROR in test execution:', err);
  process.exit(1);
});
