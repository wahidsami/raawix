#!/usr/bin/env node
// ==============================================================================
// RAAWI X — CONTROLLED STAGING DATABASE PROVISIONING RUNNER
// Script: apps/scanner/scripts/staging-demo-lab-runner.mjs
// Purpose: Explicit, staging-only, one-time database provisioning hook for Coolify
// ==============================================================================

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ------------------------------------------------------------------------------
// 1. One-Time Execution Gate Check
// ------------------------------------------------------------------------------
const isEnabled = process.env.RAAWI_STAGING_PROVISION_RUN === 'true';

if (!isEnabled) {
  console.log('[Staging Provision] Hook disabled (RAAWI_STAGING_PROVISION_RUN !== "true"). Skipping.');
  process.exit(0);
}

console.log('========================================================================');
console.log('[Staging Provision] ACTIVATING CONTROLLED STAGING PROVISIONING HOOK');
console.log('========================================================================');

// ------------------------------------------------------------------------------
// 2. Strict Environment & Staging Target Validation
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

console.log(`[Staging Provision] Target Database Endpoint: ${maskDatabaseUrl(rawDbUrl)}`);

// Helper to run queries via psql
function runPsql(sqlCommand, { expectJson = false, args = [] } = {}) {
  const psqlArgs = ['-X', '-v', 'ON_ERROR_STOP=1', ...args, rawDbUrl];
  if (sqlCommand) {
    psqlArgs.push('-c', sqlCommand);
  }

  const res = spawnSync('psql', psqlArgs, {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  return res;
}

function runPsqlFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`SQL file not found at expected path: ${filePath}`);
  }

  console.log(`[Staging Provision] Executing SQL script: ${filePath}`);
  const res = spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', rawDbUrl, '-f', filePath], {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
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
// 3. Database Identity & Staging Fingerprint Verification
// ------------------------------------------------------------------------------
console.log('[Staging Provision] [Step 1/4] Verifying database connection and identity...');

const identityCheck = runPsql('SELECT current_database(), current_user, version();', {
  args: ['-A', '-t', '-F', '|'],
});

if (identityCheck.status !== 0) {
  console.error('[Staging Provision] FATAL: Unable to connect to PostgreSQL database.');
  console.error(identityCheck.stderr || identityCheck.stdout);
  process.exit(1);
}

const [currentDb, currentUser, serverVersion] = identityCheck.stdout.trim().split('|');
console.log(`[Staging Provision] Connected Database: "${currentDb}" | User: "${currentUser}"`);
console.log(`[Staging Provision] Engine Version: ${serverVersion ? serverVersion.split(' on ')[0] : 'PostgreSQL'}`);

// Staging Fingerprint: Validate mandatory reference scan exists
const fingerprintCheck = runPsql(
  `SELECT COUNT(*) FROM "Scan" WHERE "scanId" = 'scan_1795871303051_5etxpmd' AND "hostname" = 'bad-demo.unifinitylab.com';`,
  { args: ['-A', '-t'] }
);

if (fingerprintCheck.status !== 0) {
  console.error('[Staging Provision] FATAL: Failed to query reference scan in database.');
  console.error(fingerprintCheck.stderr || fingerprintCheck.stdout);
  process.exit(1);
}

const referenceScanCount = parseInt(fingerprintCheck.stdout.trim(), 10);
if (referenceScanCount !== 1) {
  console.error('[Staging Provision] FATAL: Staging environment identity mismatch.');
  console.error(`[Staging Provision] Expected reference scan "scan_1795871303051_5etxpmd" for "bad-demo.unifinitylab.com" was not found (count: ${referenceScanCount}).`);
  console.error('[Staging Provision] Refusing to execute provisioning on an unverified database.');
  process.exit(1);
}

console.log('[Staging Provision] Staging reference scan fingerprint verified (scan_1795871303051_5etxpmd confirmed).');

// ------------------------------------------------------------------------------
// 4. Preflight Diagnostic & Machine-Checkable Gate Evaluation
// ------------------------------------------------------------------------------
console.log('[Staging Provision] [Step 2/4] Executing read-only preflight diagnostic suite...');
const preflightFile = locateSqlFile('RAAWI_DEMO_LAB_STAGING_PREFLIGHT.sql');
const preflightRes = runPsqlFile(preflightFile);

if (preflightRes.status !== 0) {
  console.error('[Staging Provision] FATAL: Preflight diagnostic execution encountered an error.');
  console.error(preflightRes.stderr || preflightRes.stdout);
  process.exit(1);
}

console.log('[Staging Provision] Preflight SQL script executed successfully. Evaluating gate conditions...');

// Execute machine-checkable gate conditions query
const gateQuery = `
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

const gateRes = runPsql(gateQuery, { args: ['-A', '-t', '-F', '|'] });
if (gateRes.status !== 0) {
  console.error('[Staging Provision] FATAL: Gate checklist query failed.');
  console.error(gateRes.stderr || gateRes.stdout);
  process.exit(1);
}

const gateValues = gateRes.stdout.trim().split('|').map(v => parseInt(v.trim(), 10));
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
] = gateValues;

console.log('[Staging Provision] Gate Checklist Results:');
console.log(`  - existing_demo_entities: ${existing_demo_entities} (Allowed: 0..1)`);
console.log(`  - bad_properties_count: ${bad_properties_count} (Allowed: <= 1)`);
console.log(`  - good_properties_count: ${good_properties_count} (Allowed: <= 1)`);
console.log(`  - unassigned_properties_count: ${unassigned_properties_count} (Must be: 0)`);
console.log(`  - foreign_properties_count: ${foreign_properties_count} (Must be: 0)`);
console.log(`  - bad_sites_count: ${bad_sites_count} (Must be: 1)`);
console.log(`  - good_sites_count: ${good_sites_count} (Allowed: 0..1)`);
console.log(`  - unassigned_sites_count: ${unassigned_sites_count} (Allowed: <= 2)`);
console.log(`  - foreign_sites_count: ${foreign_sites_count} (Must be: 0)`);
console.log(`  - foreign_scans_count: ${foreign_scans_count} (Must be: 0)`);
console.log(`  - mandatory_reference_scan_found: ${mandatory_reference_scan_found} (Must be: 1)`);

const gateErrors = [];
if (existing_demo_entities > 1) gateErrors.push(`Duplicate DEMO-LAB entities found (${existing_demo_entities}).`);
if (bad_properties_count > 1) gateErrors.push(`Duplicate Bad DOM properties found (${bad_properties_count}).`);
if (good_properties_count > 1) gateErrors.push(`Duplicate Good DOM properties found (${good_properties_count}).`);
if (unassigned_properties_count !== 0) gateErrors.push(`Unassigned demo properties found (${unassigned_properties_count}).`);
if (foreign_properties_count !== 0) gateErrors.push(`Foreign demo properties found (${foreign_properties_count}).`);
if (bad_sites_count !== 1) gateErrors.push(`Expected exactly 1 Bad DOM site, found ${bad_sites_count}.`);
if (good_sites_count > 1) gateErrors.push(`Duplicate Good DOM sites found (${good_sites_count}).`);
if (unassigned_sites_count > 2) gateErrors.push(`Excessive unassigned sites found (${unassigned_sites_count}).`);
if (foreign_sites_count !== 0) gateErrors.push(`Foreign demo sites found (${foreign_sites_count}).`);
if (foreign_scans_count !== 0) gateErrors.push(`Foreign scans for demo hostnames found (${foreign_scans_count}).`);
if (mandatory_reference_scan_found !== 1) gateErrors.push(`Mandatory reference scan not found or not completed.`);

if (gateErrors.length > 0) {
  console.error('[Staging Provision] FATAL: Preflight Gate Conditions FAILED.');
  gateErrors.forEach(err => console.error(`  - ${err}`));
  console.error('[Staging Provision] Execution aborted. Provisioning script will NOT be executed.');
  process.exit(1);
}

console.log('[Staging Provision] All Preflight Gate Conditions PASSED.');

// ------------------------------------------------------------------------------
// 5. Atomic Provisioning Execution
// ------------------------------------------------------------------------------
console.log('[Staging Provision] [Step 3/4] Executing atomic provisioning script...');
const provisionFile = locateSqlFile('RAAWI_DEMO_LAB_STAGING_PROVISION.sql');
const provisionRes = runPsqlFile(provisionFile);

if (provisionRes.status !== 0) {
  console.error('[Staging Provision] FATAL: Provisioning script failed and rolled back.');
  console.error(provisionRes.stderr || provisionRes.stdout);
  process.exit(1);
}

console.log(provisionRes.stderr.trim() || provisionRes.stdout.trim());
console.log('[Staging Provision] Atomic provisioning committed successfully.');

// ------------------------------------------------------------------------------
// 6. Verification Suite & Negative Anomaly Check
// ------------------------------------------------------------------------------
console.log('[Staging Provision] [Step 4/4] Executing post-provisioning verification suite...');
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
    (SELECT COUNT(*) FROM "Site" WHERE "domain" IN ('bad-demo.unifinitylab.com', 'good-demo.unifinitylab.com') AND ("entityId" IS NULL OR "propertyId" IS NULL)) AS unassigned_sites,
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
console.log('========================================================================');
console.log('[Staging Provision] SUCCESS: DEMO-LAB provisioned and verified flawlessly!');
console.log('Preconditions, atomic migrations, and invariants passed with 0 anomalies.');
console.log('');
console.log('IMPORTANT ACTION REQUIRED IN COOLIFY:');
console.log('Set environment variable: RAAWI_STAGING_PROVISION_RUN=false');
console.log('(or remove the variable) to prevent recurring execution on future redeployments.');
console.log('========================================================================');

process.exit(0);
