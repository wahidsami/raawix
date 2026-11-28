#!/usr/bin/env node
// ==============================================================================
// RAAWI X — CONTROLLED STAGING DATABASE PROVISIONING RUNNER
// Script: apps/scanner/scripts/staging-demo-lab-runner.mjs
// Purpose: Explicit, staging-only, one-time database provisioning hook for Coolify
// Mission: STAGING-PROVISION-FINAL-SAFETY-REVIEW
// ==============================================================================

import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SENTINEL_FILE = resolve(tmpdir(), '.raawi_staging_provisioned');

// ------------------------------------------------------------------------------
// Command Line Mode Dispatcher:
//   --pre-check   : Verify DB identity & evaluate full preflight before migrations
//   --provision   : Run atomic provisioning & verification after migrations
//   --verify-only : Run post-provisioning anomaly verification suite only
//   (no flag)     : Run full sequence (for standalone testing)
// ------------------------------------------------------------------------------
const mode = process.argv.includes('--pre-check')
  ? 'pre-check'
  : process.argv.includes('--provision')
  ? 'provision'
  : process.argv.includes('--verify-only')
  ? 'verify-only'
  : 'all';

// ------------------------------------------------------------------------------
// 1. One-Time Execution Gate Check
// ------------------------------------------------------------------------------
const isEnabled = process.env.RAAWI_STAGING_PROVISION_RUN === 'true';

if (!isEnabled) {
  console.log(`[Staging Provision] Hook disabled (RAAWI_STAGING_PROVISION_RUN !== "true"). Skipping (${mode}).`);
  process.exit(0);
}

// In-container restart guard: If sentinel exists from a prior successful run within the same container life
if (existsSync(SENTINEL_FILE)) {
  console.log('[Staging Provision] Sentinel marker detected from previous successful execution in this container.');
  console.log('[Staging Provision] Skipping repeated provisioning cycle on container restart.');
  process.exit(0);
}

console.log('========================================================================');
console.log(`[Staging Provision] ACTIVATING CONTROLLED STAGING PROVISIONING HOOK (Mode: ${mode.toUpperCase()})`);
console.log('========================================================================');

// ------------------------------------------------------------------------------
// 2. Strict Environment & Target Validation
// ------------------------------------------------------------------------------
const targetEnv = process.env.RAAWI_STAGING_PROVISION_TARGET;
if (targetEnv !== 'staging') {
  console.error('[Staging Provision] FATAL: Safety violation.');
  console.error('[Staging Provision] RAAWI_STAGING_PROVISION_TARGET must be explicitly set to "staging".');
  console.error(`[Staging Provision] Current value: "${targetEnv || '(unset)'}". Aborting.`);
  process.exit(1);
}

const rawDbUrl = process.env.DATABASE_URL;
if (!rawDbUrl || rawDbUrl.trim() === '') {
  console.error('[Staging Provision] FATAL: DATABASE_URL environment variable is not configured.');
  process.exit(1);
}

function maskDatabaseUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.host || 'unknown-host';
    const dbName = parsed.pathname || '/unknown-db';
    return `${parsed.protocol}//***:***@${host}${dbName}`;
  } catch {
    return 'postgresql://***:***@<masked-endpoint>';
  }
}

// Sanitize DATABASE_URL for native psql client:
// Strips Prisma-specific parameters (like ?schema=public) that cause psql URI parser to fail,
// while strictly preserving SSL mode and all standard libpq parameters.
function sanitizeDatabaseUrlForPsql(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.delete('schema');
    parsed.searchParams.delete('connection_limit');
    parsed.searchParams.delete('pool_timeout');
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const psqlDbUrl = sanitizeDatabaseUrlForPsql(rawDbUrl);

console.log(`[Staging Provision] Target Database Endpoint: ${maskDatabaseUrl(rawDbUrl)}`);

// ------------------------------------------------------------------------------
// 3. PSQL Client Executable Availability Verification
// ------------------------------------------------------------------------------
let psqlVersion;
try {
  const check = spawnSync('psql', ['--version'], { encoding: 'utf8' });
  if (check.status !== 0 || !check.stdout) {
    throw new Error(`psql check returned exit code ${check.status}: ${check.stderr || ''}`);
  }
  psqlVersion = check.stdout.trim();
  console.log(`[Staging Provision] Client Tooling: ${psqlVersion}`);
} catch (err) {
  console.error('[Staging Provision] FATAL: Required PostgreSQL client tooling (psql) is missing or unexecutable:');
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

function runPsql(sqlCommand, { args = [] } = {}) {
  const psqlArgs = ['-X', '-v', 'ON_ERROR_STOP=1', ...args, psqlDbUrl];
  if (sqlCommand) {
    psqlArgs.push('-c', sqlCommand);
  }

  const res = spawnSync('psql', psqlArgs, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });

  return res;
}

function runPsqlFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`SQL file not found at expected path: ${filePath}`);
  }

  console.log(`[Staging Provision] Executing SQL script: ${filePath}`);
  const res = spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', psqlDbUrl, '-f', filePath], {
    encoding: 'utf8',
    maxBuffer: 30 * 1024 * 1024,
  });

  return res;
}

function locateSqlFile(filename) {
  const candidatePaths = [
    resolve(__dirname, '../sql', filename),
    resolve(__dirname, '../../sql', filename),
    resolve(process.cwd(), 'sql', filename),
    resolve(process.cwd(), filename),
    resolve(__dirname, '../../../', filename),
  ];

  for (const p of candidatePaths) {
    if (existsSync(p)) {
      return p;
    }
  }

  throw new Error(`Unable to locate ${filename} in candidate paths:\n${candidatePaths.join('\n')}`);
}

// ------------------------------------------------------------------------------
// 4. Assert Actual Database Identity, Host, & Staging Fingerprint
// ------------------------------------------------------------------------------
function assertDatabaseIdentity() {
  console.log('[Staging Provision] [Identity Guard] Asserting database host, database name, and fingerprint...');

  // Mandatory Host Assertion (evaluated prior to establishing database connection)
  const expectedHost = process.env.RAAWI_EXPECTED_DATABASE_HOST
    ? process.env.RAAWI_EXPECTED_DATABASE_HOST.trim().toLowerCase()
    : null;

  if (!expectedHost) {
    console.error('[Staging Provision] FATAL: Safety violation.');
    console.error('[Staging Provision] RAAWI_EXPECTED_DATABASE_HOST environment variable is mandatory when RAAWI_STAGING_PROVISION_RUN=true.');
    console.error('[Staging Provision] Please configure RAAWI_EXPECTED_DATABASE_HOST in Coolify.');
    process.exit(1);
  }

  try {
    const parsedUrl = new URL(rawDbUrl);
    if (parsedUrl.hostname.toLowerCase() !== expectedHost) {
      console.error('[Staging Provision] FATAL: Database host mismatch.');
      console.error(`[Staging Provision] Expected host: "${expectedHost}". Actual host: "${parsedUrl.hostname}".`);
      process.exit(1);
    }
  } catch {
    console.error('[Staging Provision] FATAL: Unable to parse host from DATABASE_URL.');
    process.exit(1);
  }

  const identityCheck = runPsql('SELECT current_database(), current_user, inet_server_addr();', {
    args: ['-A', '-t', '-F', '|'],
  });

  if (identityCheck.status !== 0) {
    console.error('[Staging Provision] FATAL: Unable to connect to PostgreSQL database.');
    console.error(identityCheck.stderr || identityCheck.stdout);
    process.exit(1);
  }

  const [currentDb, currentUser, serverAddr] = identityCheck.stdout.trim().split('|');
  console.log(`[Staging Provision] Connected Database: "${currentDb}" | User: "${currentUser}" | Server Addr: "${serverAddr || 'local/socket'}"`);

  // Assert Database Name
  // Default approved staging database names: 'raawi_x_phase2_test' (with optional override via RAAWI_EXPECTED_DATABASE_NAME)
  const approvedDbNames = (process.env.RAAWI_EXPECTED_DATABASE_NAME || 'raawi_x_phase2_test')
    .split(',')
    .map(s => s.trim().toLowerCase());

  if (!approvedDbNames.includes(currentDb.toLowerCase())) {
    console.error('[Staging Provision] FATAL: Database identity mismatch.');
    console.error(`[Staging Provision] Expected approved staging database name: "${approvedDbNames.join('", "')}".`);
    console.error(`[Staging Provision] Actual connected database: "${currentDb}".`);
    console.error('[Staging Provision] Aborting immediately before any migration or database-changing operation.');
    process.exit(1);
  }

  // Staging Fingerprint Assertion: Mandatory reference scan must exist for bad-demo.unifinitylab.com
  const fingerprintCheck = runPsql(
    `SELECT COUNT(*) FROM "Scan" WHERE "scanId" = 'scan_1795871303051_5etxpmd' AND "hostname" = 'bad-demo.unifinitylab.com';`,
    { args: ['-A', '-t'] }
  );

  if (fingerprintCheck.status !== 0) {
    console.error('[Staging Provision] FATAL: Failed to query reference scan in database.');
    console.error(fingerprintCheck.stderr || fingerprintCheck.stdout);
    process.exit(1);
  }

  const refScanCount = parseInt(fingerprintCheck.stdout.trim(), 10);
  if (refScanCount !== 1) {
    console.error('[Staging Provision] FATAL: Staging environment reference scan fingerprint mismatch.');
    console.error(`[Staging Provision] Expected scan "scan_1795871303051_5etxpmd" for "bad-demo.unifinitylab.com" was not found (count: ${refScanCount}).`);
    console.error('[Staging Provision] Refusing to execute provisioning against an unverified database.');
    process.exit(1);
  }

  console.log('[Staging Provision] Database identity and staging fingerprint verified successfully.');
}

// ------------------------------------------------------------------------------
// 5. Complete Preflight Diagnostic Machine Checks (Queries 1–6)
// ------------------------------------------------------------------------------
function executeCompletePreflightChecks() {
  console.log('[Staging Provision] [Preflight] Executing full preflight diagnostic SQL script...');
  const preflightFile = locateSqlFile('RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql');
  const preflightRes = runPsqlFile(preflightFile);

  if (preflightRes.status !== 0) {
    console.error('[Staging Provision] FATAL: Preflight diagnostic execution encountered an error.');
    console.error(preflightRes.stderr || preflightRes.stdout);
    process.exit(1);
  }

  console.log('[Staging Provision] Evaluating machine-checkable assertions for Queries 1–6...');

  const preflightErrors = [];

  // --- QUERY 1 CHECK: DEMO-LAB Entity Configuration ---
  const q1Sql = `
    SELECT "code", "nameEn", "type", "status",
           CASE 
               WHEN "status" NOT IN ('active', 'onboarding') THEN 'STATUS_ANOMALY_BLOCKING'
               WHEN "code" = 'DEMO-LAB' 
                    AND "nameEn" = 'Accessibility Demo Lab' 
                    AND ("nameAr" IS NULL OR "nameAr" = 'مختبر إمكانية الوصول التجريبي')
                    AND "type" = 'private' THEN 'VALID_FOR_REUSE'
               WHEN "code" = 'DEMO-LAB' THEN 'CONFIG_MISMATCH_BLOCKING'
               ELSE 'NAME_CONFLICT_WARNING'
           END AS assessment
    FROM "Entity"
    WHERE "code" = 'DEMO-LAB';
  `;
  const q1Res = runPsql(q1Sql, { args: ['-A', '-t', '-F', '|'] });
  if (q1Res.status !== 0) {
    preflightErrors.push(`Query 1 execution failed: ${q1Res.stderr || q1Res.stdout}`);
  } else if (q1Res.stdout.trim() !== '') {
    const lines = q1Res.stdout.trim().split('\n');
    if (lines.length > 1) {
      preflightErrors.push(`Query 1 failed: Multiple DEMO-LAB entities found (${lines.length}).`);
    } else {
      const [code, nameEn, type, status, assessment] = lines[0].split('|');
      if (assessment !== 'VALID_FOR_REUSE') {
        preflightErrors.push(`Query 1 failed: Existing DEMO-LAB entity has invalid assessment: ${assessment} (status: ${status}, type: ${type}, name: "${nameEn}").`);
      }
    }
  }

  // --- QUERY 2 CHECK: Property Ownership & Orphaned Records ---
  const q2Sql = `
    SELECT p."domain", p."entityId", e."code" AS entity_code,
           CASE 
               WHEN p."entityId" IS NULL THEN 'UNASSIGNED_PROPERTY_BLOCKING'
               WHEN e."code" = 'DEMO-LAB' THEN 'VALID_FOR_REUSE'
               ELSE 'FOREIGN_OWNED_BLOCKING'
           END AS ownership_status
    FROM "Property" p
    LEFT JOIN "Entity" e ON p."entityId" = e."id"
    WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com');
  `;
  const q2Res = runPsql(q2Sql, { args: ['-A', '-t', '-F', '|'] });
  if (q2Res.status !== 0) {
    preflightErrors.push(`Query 2 execution failed: ${q2Res.stderr || q2Res.stdout}`);
  } else if (q2Res.stdout.trim() !== '') {
    const lines = q2Res.stdout.trim().split('\n');
    for (const line of lines) {
      const [domain, entityId, entityCode, ownershipStatus] = line.split('|');
      if (ownershipStatus === 'UNASSIGNED_PROPERTY_BLOCKING' || !entityId) {
        preflightErrors.push(`Query 2 failed: Property for "${domain}" is unassigned/orphaned (entityId is NULL).`);
      } else if (ownershipStatus === 'FOREIGN_OWNED_BLOCKING' || entityCode !== 'DEMO-LAB') {
        preflightErrors.push(`Query 2 failed: Property for "${domain}" belongs to foreign entity "${entityCode}".`);
      }
    }
  }

  // --- QUERY 3 CHECK: Site Ownership & Site-to-Property Domain Consistency ---
  const q3Sql = `
    SELECT s."domain", s."propertyId", p."domain" AS prop_domain, s."entityId", e."code" AS entity_code,
           CASE 
               WHEN s."entityId" IS NULL AND s."propertyId" IS NULL THEN 'UNASSIGNED_READY_FOR_LINK'
               WHEN e."code" = 'DEMO-LAB' AND p."domain" = s."domain" THEN 'VALID_FOR_REUSE'
               WHEN s."entityId" IS NOT NULL AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB') THEN 'FOREIGN_ENTITY_BLOCKING'
               WHEN s."propertyId" IS NOT NULL AND (p."domain" IS NULL OR p."domain" <> s."domain") THEN 'MISMATCHED_PROPERTY_BLOCKING'
               ELSE 'UNKNOWN_ANOMALY_BLOCKING'
           END AS site_readiness
    FROM "Site" s
    LEFT JOIN "Property" p ON s."propertyId" = p."id"
    LEFT JOIN "Entity" e ON s."entityId" = e."id"
    WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com');
  `;
  const q3Res = runPsql(q3Sql, { args: ['-A', '-t', '-F', '|'] });
  if (q3Res.status !== 0) {
    preflightErrors.push(`Query 3 execution failed: ${q3Res.stderr || q3Res.stdout}`);
  } else {
    const lines = q3Res.stdout.trim() ? q3Res.stdout.trim().split('\n') : [];
    const badSites = lines.filter(l => l.startsWith('bad-demo.unifinitylab.com'));
    if (badSites.length !== 1) {
      preflightErrors.push(`Query 3 failed: Expected exactly 1 Bad DOM Site record, found ${badSites.length}.`);
    } else {
      const [, , , , , readiness] = badSites[0].split('|');
      if (readiness !== 'UNASSIGNED_READY_FOR_LINK' && readiness !== 'VALID_FOR_REUSE') {
        preflightErrors.push(`Query 3 failed: Bad DOM Site readiness blocked: "${readiness}".`);
      }
    }
    const goodSites = lines.filter(l => l.startsWith('good-demo.unifinitylab.com'));
    if (goodSites.length > 1) {
      preflightErrors.push(`Query 3 failed: Duplicate Good DOM Site records found (${goodSites.length}).`);
    } else if (goodSites.length === 1) {
      const [, , , , , readiness] = goodSites[0].split('|');
      if (readiness !== 'UNASSIGNED_READY_FOR_LINK' && readiness !== 'VALID_FOR_REUSE') {
        preflightErrors.push(`Query 3 failed: Good DOM Site readiness blocked: "${readiness}".`);
      }
    }
  }

  // --- QUERY 4 CHECK: Exact Reference Scan ID, Hostname, Seed URL, Status & Ownership ---
  const q4Sql = `
    SELECT sc."scanId", sc."seedUrl", sc."hostname", sc."status",
           CASE 
               WHEN sc."status" IS DISTINCT FROM 'completed' THEN 'STATUS_NOT_COMPLETED_BLOCKING'
               WHEN sc."hostname" IS DISTINCT FROM 'bad-demo.unifinitylab.com' THEN 'HOSTNAME_MISMATCH_BLOCKING'
               WHEN sc."seedUrl" IS DISTINCT FROM 'https://bad-demo.unifinitylab.com/' 
                AND sc."seedUrl" IS DISTINCT FROM 'https://bad-demo.unifinitylab.com' THEN 'SEED_URL_MISMATCH_BLOCKING'
               WHEN sc."entityId" IS NULL AND sc."propertyId" IS NULL THEN 'UNASSIGNED_READY_FOR_LINK'
               WHEN e."code" = 'DEMO-LAB' AND p."domain" = 'bad-demo.unifinitylab.com' THEN 'ALREADY_CORRECTLY_LINKED'
               ELSE 'FOREIGN_ASSOCIATION_BLOCKING'
           END AS scan_readiness
    FROM "Scan" sc
    LEFT JOIN "Property" p ON sc."propertyId" = p."id"
    LEFT JOIN "Entity" e ON sc."entityId" = e."id"
    WHERE sc."scanId" = 'scan_1795871303051_5etxpmd';
  `;
  const q4Res = runPsql(q4Sql, { args: ['-A', '-t', '-F', '|'] });
  if (q4Res.status !== 0) {
    preflightErrors.push(`Query 4 execution failed: ${q4Res.stderr || q4Res.stdout}`);
  } else if (!q4Res.stdout.trim()) {
    preflightErrors.push('Query 4 failed: Mandatory reference scan "scan_1795871303051_5etxpmd" does not exist.');
  } else {
    const [scanId, seedUrl, hostname, status, scanReadiness] = q4Res.stdout.trim().split('|');
    if (status !== 'completed') {
      preflightErrors.push(`Query 4 failed: Reference scan status is "${status}", expected "completed".`);
    }
    if (hostname !== 'bad-demo.unifinitylab.com') {
      preflightErrors.push(`Query 4 failed: Reference scan hostname is "${hostname}", expected "bad-demo.unifinitylab.com".`);
    }
    if (seedUrl !== 'https://bad-demo.unifinitylab.com/' && seedUrl !== 'https://bad-demo.unifinitylab.com') {
      preflightErrors.push(`Query 4 failed: Reference scan seedUrl is "${seedUrl}", expected "https://bad-demo.unifinitylab.com/".`);
    }
    if (scanReadiness !== 'UNASSIGNED_READY_FOR_LINK' && scanReadiness !== 'ALREADY_CORRECTLY_LINKED') {
      preflightErrors.push(`Query 4 failed: Reference scan readiness blocked: "${scanReadiness}".`);
    }
  }

  // --- QUERY 5 CHECK: AssistiveMap Data Integrity & Label/Image Enrichment ---
  const q5Sql = `
    SELECT 
        (am."id" IS NOT NULL) AS has_map,
        (am."json" IS NOT NULL) AS has_map_json,
        (am."json"->'labelOverrides' IS NOT NULL) AS has_label_overrides,
        (am."json"->'imageDescriptions' IS NOT NULL) AS has_image_descriptions,
        am."json"->'labelOverrides'->'#bad-name-input'->>'label' AS name_label,
        am."json"->'labelOverrides'->'#bad-email-input'->>'label' AS email_label,
        am."json"->'labelOverrides'->'#bad-program-select'->>'label' AS program_label,
        am."json"->'labelOverrides'->'#bad-consent'->>'label' AS consent_label,
        (am."json"->'imageDescriptions'->'#fix-hero-img'->>'alt' IS NOT NULL) AS has_hero_alt
    FROM "PageVersion" pv
    LEFT JOIN "AssistiveMap" am ON am."pageVersionId" = pv."id"
    WHERE pv."scanId" = 'scan_1795871303051_5etxpmd'
       OR pv."canonicalUrl" LIKE '%bad-demo.unifinitylab.com%';
  `;
  const q5Res = runPsql(q5Sql, { args: ['-A', '-t', '-F', '|'] });
  if (q5Res.status !== 0) {
    preflightErrors.push(`Query 5 execution failed: ${q5Res.stderr || q5Res.stdout}`);
  } else if (!q5Res.stdout.trim()) {
    preflightErrors.push('Query 5 failed: No PageVersion record found for reference scan.');
  } else {
    const rows = q5Res.stdout.trim().split('\n');
    let hasValidEnrichedMap = false;
    for (const r of rows) {
      const [hasMap, hasJson, hasLabels, hasImages, nameLabel, emailLabel, progLabel, consentLabel, hasHeroAlt] = r.split('|');
      if (hasMap === 't' && hasJson === 't' && hasLabels === 't' && hasImages === 't' &&
          nameLabel && emailLabel && progLabel && consentLabel && hasHeroAlt === 't') {
        hasValidEnrichedMap = true;
        break;
      }
    }
    if (!hasValidEnrichedMap) {
      preflightErrors.push('Query 5 failed: AssistiveMap data is missing required JSON label overrides or image descriptions for Bad DOM.');
    }
  }

  // --- QUERY 6 CHECK: Comprehensive Gate Checklist Counters ---
  const q6Sql = `
    SELECT 
        (SELECT COUNT(*) FROM "Entity" WHERE "code" = 'DEMO-LAB') AS existing_demo_entities,
        (SELECT COUNT(*) FROM "Property" WHERE "domain" = 'bad-demo.unifinitylab.com') AS bad_properties_count,
        (SELECT COUNT(*) FROM "Property" WHERE "domain" = 'good-demo.unifinitylab.com') AS good_properties_count,
        (SELECT COUNT(*) FROM "Property" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND "entityId" IS NULL) AS unassigned_properties_count,
        (SELECT COUNT(*) FROM "Property" p JOIN "Entity" e ON p."entityId" = e."id" WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND e."code" <> 'DEMO-LAB') AS foreign_properties_count,
        (SELECT COUNT(*) FROM "Site" WHERE "domain" = 'bad-demo.unifinitylab.com') AS bad_sites_count,
        (SELECT COUNT(*) FROM "Site" WHERE "domain" = 'good-demo.unifinitylab.com') AS good_sites_count,
        (SELECT COUNT(*) FROM "Site" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND ("entityId" IS NULL OR "propertyId" IS NULL)) AS unassigned_sites_count,
        (SELECT COUNT(*) FROM "Site" s LEFT JOIN "Entity" e ON s."entityId" = e."id" WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND s."entityId" IS NOT NULL AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB')) AS foreign_sites_count,
        (SELECT COUNT(*) 
         FROM "Scan" sc
         LEFT JOIN "Property" p ON sc."propertyId" = p."id"
         LEFT JOIN "Entity" se ON sc."entityId" = se."id"
         LEFT JOIN "Entity" pe ON p."entityId" = pe."id"
         WHERE sc."hostname" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com')
           AND (
               (sc."entityId" IS NOT NULL AND (se."code" IS NULL OR se."code" <> 'DEMO-LAB')) OR
               (sc."propertyId" IS NOT NULL AND (p."domain" IS NULL OR p."domain" <> sc."hostname")) OR
               (p."entityId" IS NOT NULL AND (pe."code" IS NULL OR pe."code" <> 'DEMO-LAB'))
           )
        ) AS foreign_scans_count,
        (SELECT COUNT(*) FROM "Scan" WHERE "scanId" = 'scan_1795871303051_5etxpmd' AND "status" = 'completed') AS mandatory_reference_scan_found;
  `;
  const q6Res = runPsql(q6Sql, { args: ['-A', '-t', '-F', '|'] });
  if (q6Res.status !== 0) {
    preflightErrors.push(`Query 6 execution failed: ${q6Res.stderr || q6Res.stdout}`);
  } else {
    const [
      existing_demo_entities,
      bad_properties_count,
      good_properties_count,
      unassigned_properties_count,
      foreign_properties_count,
      bad_sites_count,
      good_sites_count,
      unassigned_sites_count,
      foreign_sites_count,
      foreign_scans_count,
      mandatory_reference_scan_found,
    ] = q6Res.stdout.trim().split('|').map(v => parseInt(v.trim(), 10));

    if (existing_demo_entities > 1) preflightErrors.push(`Gate 6: Duplicate DEMO-LAB entities found (${existing_demo_entities}).`);
    if (bad_properties_count > 1) preflightErrors.push(`Gate 6: Duplicate Bad DOM properties found (${bad_properties_count}).`);
    if (good_properties_count > 1) preflightErrors.push(`Gate 6: Duplicate Good DOM properties found (${good_properties_count}).`);
    if (unassigned_properties_count !== 0) preflightErrors.push(`Gate 6: Unassigned demo properties found (${unassigned_properties_count}).`);
    if (foreign_properties_count !== 0) preflightErrors.push(`Gate 6: Foreign demo properties found (${foreign_properties_count}).`);
    if (bad_sites_count !== 1) preflightErrors.push(`Gate 6: Bad DOM site count is ${bad_sites_count}, expected 1.`);
    if (good_sites_count > 1) preflightErrors.push(`Gate 6: Duplicate Good DOM sites found (${good_sites_count}).`);
    if (unassigned_sites_count > 2) preflightErrors.push(`Gate 6: Excessive unassigned sites found (${unassigned_sites_count}).`);
    if (foreign_sites_count !== 0) preflightErrors.push(`Gate 6: Foreign demo sites found (${foreign_sites_count}).`);
    if (foreign_scans_count !== 0) preflightErrors.push(`Gate 6: Foreign scans for demo hostnames found (${foreign_scans_count}).`);
    if (mandatory_reference_scan_found !== 1) preflightErrors.push(`Gate 6: Reference scan missing or not completed.`);
  }

  if (preflightErrors.length > 0) {
    console.error('[Staging Provision] FATAL: Preflight diagnostic checks FAILED on machine-evaluated conditions:');
    preflightErrors.forEach(err => console.error(`  - ${err}`));
    console.error('[Staging Provision] Terminating deployment before migrations or provisioning can begin.');
    process.exit(1);
  }

  console.log('[Staging Provision] [Preflight] All diagnostic checks for Queries 1–6 passed without deviation.');
}

// ------------------------------------------------------------------------------
// 6. Execute Atomic Provisioning Script
// ------------------------------------------------------------------------------
function executeProvisioning() {
  console.log('[Staging Provision] [Provisioning] Executing atomic provisioning script...');
  const provisionFile = locateSqlFile('RAAWI_DEMO_LAB_STAGING_PROVISION.sql');
  const provisionRes = runPsqlFile(provisionFile);

  if (provisionRes.status !== 0) {
    console.error('[Staging Provision] FATAL: Provisioning script failed and rolled back.');
    console.error(provisionRes.stderr || provisionRes.stdout);
    process.exit(1);
  }

  console.log(provisionRes.stderr.trim() || provisionRes.stdout.trim());
  console.log('[Staging Provision] Atomic provisioning committed successfully.');
}

// ------------------------------------------------------------------------------
// 7. Post-Provisioning Verification & Negative Anomaly Assertions
// ------------------------------------------------------------------------------
function executePostVerification() {
  console.log('[Staging Provision] [Verification] Executing post-provisioning verification suite...');
  const verifyFile = locateSqlFile('RAAWI_DEMO_LAB_STAGING_VERIFY.sql');
  const verifyRes = runPsqlFile(verifyFile);

  if (verifyRes.status !== 0) {
    console.error('[Staging Provision] FATAL: Post-provisioning verification script encountered an error.');
    console.error(verifyRes.stderr || verifyRes.stdout);
    process.exit(1);
  }

  console.log('[Staging Provision] Verification queries executed. Evaluating anomaly checks...');

  const anomalyQuery = `
    SELECT 
        GREATEST((SELECT COUNT(*) FROM "Entity" WHERE "code" = 'DEMO-LAB') - 1, 0) AS duplicate_entities,
        GREATEST((SELECT COUNT(*) FROM "Property" WHERE "domain" = 'bad-demo.unifinitylab.com') - 1, 0) AS duplicate_bad_properties,
        GREATEST((SELECT COUNT(*) FROM "Property" WHERE "domain" = 'good-demo.unifinitylab.com') - 1, 0) AS duplicate_good_properties,
        (SELECT COUNT(*) FROM "Property" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND "entityId" IS NULL) AS unassigned_properties,
        (SELECT COUNT(*) FROM "Property" p LEFT JOIN "Entity" e ON p."entityId" = e."id" WHERE p."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND p."entityId" IS NOT NULL AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB')) AS foreign_owned_properties,
        GREATEST((SELECT COUNT(*) FROM "Site" WHERE "domain" = 'bad-demo.unifinitylab.com') - 1, 0) AS duplicate_bad_sites,
        GREATEST((SELECT COUNT(*) FROM "Site" WHERE "domain" = 'good-demo.unifinitylab.com') - 1, 0) AS duplicate_good_sites,
        (SELECT COUNT(*) FROM "Site" 
         WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') 
           AND ("entityId" IS NULL OR "propertyId" IS NULL)) AS unassigned_sites,
        (SELECT COUNT(*) FROM "Site" s LEFT JOIN "Entity" e ON s."entityId" = e."id" LEFT JOIN "Property" p ON s."propertyId" = p."id" WHERE s."domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND (e."code" IS DISTINCT FROM 'DEMO-LAB' OR p."domain" IS DISTINCT FROM s."domain")) AS foreign_or_mismatched_sites,
        CASE WHEN (SELECT COUNT(*) FROM "Scan" WHERE "scanId" = 'scan_1795871303051_5etxpmd') = 1 THEN 0 ELSE 1 END AS missing_reference_scan,
        (SELECT COUNT(*) FROM "Scan" sc LEFT JOIN "Entity" e ON sc."entityId" = e."id" LEFT JOIN "Property" p ON sc."propertyId" = p."id" WHERE sc."scanId" = 'scan_1795871303051_5etxpmd' AND (e."code" IS DISTINCT FROM 'DEMO-LAB' OR p."domain" IS DISTINCT FROM 'bad-demo.unifinitylab.com')) AS scan_link_anomalies,
        (SELECT COUNT(*) FROM "Scan" sc LEFT JOIN "Entity" e ON sc."entityId" = e."id" LEFT JOIN "Property" p ON sc."propertyId" = p."id" WHERE sc."hostname" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND ((sc."entityId" IS NOT NULL AND (e."code" IS NULL OR e."code" <> 'DEMO-LAB')) OR (sc."propertyId" IS NOT NULL AND (p."domain" IS NULL OR p."domain" <> sc."hostname")))) AS foreign_demo_domain_scans;
  `;

  const anomalyRes = runPsql(anomalyQuery, { args: ['-A', '-t', '-F', '|'] });
  if (anomalyRes.status !== 0) {
    console.error('[Staging Provision] FATAL: Anomaly evaluation query failed.');
    console.error(anomalyRes.stderr || anomalyRes.stdout);
    process.exit(1);
  }

  const anomalyValues = anomalyRes.stdout.trim().split('|').map(v => parseInt(v.trim(), 10));
  const anomalyNames = [
    'duplicate_entities',
    'duplicate_bad_properties',
    'duplicate_good_properties',
    'unassigned_properties',
    'foreign_owned_properties',
    'duplicate_bad_sites',
    'duplicate_good_sites',
    'unassigned_sites',
    'foreign_or_mismatched_sites',
    'missing_reference_scan',
    'scan_link_anomalies',
    'foreign_demo_domain_scans',
  ];

  const foundAnomalies = [];
  anomalyValues.forEach((count, idx) => {
    const name = anomalyNames[idx];
    if (count !== 0) {
      foundAnomalies.push(`${name}: ${count}`);
    }
  });

  if (foundAnomalies.length > 0) {
    console.error('[Staging Provision] FATAL: Negative anomaly check detected anomalies:');
    foundAnomalies.forEach(a => console.error(`  - ${a}`));
    console.error('[Staging Provision] Deployment integrity compromised.');
    process.exit(1);
  }

  console.log('[Staging Provision] All 12 negative anomaly counters verified at 0.');

  // Create sentinel file to guard against accidental repeat on container restart
  try {
    writeFileSync(SENTINEL_FILE, `${new Date().toISOString()}\n`, { encoding: 'utf8' });
  } catch {
    // Non-fatal if /tmp is read-only
  }

  console.log('========================================================================');
  console.log('[Staging Provision] SUCCESS: DEMO-LAB provisioned and verified flawlessly!');
  console.log('Preconditions, atomic migrations, and invariants passed with 0 anomalies.');
  console.log('');
  console.log('IMPORTANT ACTION REQUIRED IN COOLIFY:');
  console.log('Set environment variable: RAAWI_STAGING_PROVISION_RUN=false');
  console.log('(or remove the variable) to prevent recurring execution on future redeployments.');
  console.log('========================================================================');
}

// ------------------------------------------------------------------------------
// Main Execution Flow Based on Mode
// ------------------------------------------------------------------------------
if (mode === 'pre-check') {
  assertDatabaseIdentity();
  executeCompletePreflightChecks();
  process.exit(0);
} else if (mode === 'provision') {
  assertDatabaseIdentity();
  executeProvisioning();
  executePostVerification();
  process.exit(0);
} else if (mode === 'verify-only') {
  assertDatabaseIdentity();
  executePostVerification();
  process.exit(0);
} else {
  // Mode: all
  assertDatabaseIdentity();
  executeCompletePreflightChecks();
  executeProvisioning();
  executePostVerification();
  process.exit(0);
}
