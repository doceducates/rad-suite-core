#!/usr/bin/env tsx
/**
 * Rad Suite Multi-Environment Database & Settings Synchronizer
 * Syncs cases, PACS index, and settings between Local Workstation and Remote VPS
 * Usage:
 *   npx tsx scripts/sync-database.ts pull
 *   npx tsx scripts/sync-database.ts push
 */

import 'dotenv/config';
import { db } from '../src/db';
import { studies, hospitalPacsStudies } from '../src/db/schema';
import {
  testVpsSyncConnection,
  pullBundlesFromVps,
  pushBundlesToVps,
  pullSettingsFromVps,
  pushSettingsToVps,
  getVpsSyncEndpoint,
} from '../src/services/sync/case-sync-client.service';
import { applyCaseBundle, buildCaseBundle } from '../src/services/sync/case-sync-bundle.service';
import { exportSettingsBundle, applySettingsBundle } from '../src/services/sync/settings-sync.service';
import { indexHospitalPacsStudies } from '../src/services/hospital-pacs-index.service';

async function runPull() {
  console.log(`[SYNC:PULL] Connecting to remote VPS: ${getVpsSyncEndpoint()}...`);
  const conn = await testVpsSyncConnection();
  if (!conn.success) {
    console.error(`[SYNC:PULL] Connection failed: ${conn.message}`);
    process.exit(1);
  }
  console.log(`[SYNC:PULL] VPS Connected (${conn.latencyMs}ms).`);

  // 1. Pull & Apply Settings
  console.log('[SYNC:PULL] Pulling universal settings (templates, PACS sources, edge config)...');
  const settingsRes = await pullSettingsFromVps();
  if (settingsRes.success && settingsRes.settings) {
    const applied = await applySettingsBundle(settingsRes.settings);
    console.log(
      `[SYNC:PULL] Settings synced: ${applied.appliedCounts.templates} templates, ${applied.appliedCounts.pacsServers} PACS servers.`
    );
  } else {
    console.log(`[SYNC:PULL] Settings pull note: ${settingsRes.error || 'No settings returned'}`);
  }

  // 2. Pull & Apply Cases and PACS Studies
  console.log('[SYNC:PULL] Pulling cases and PACS studies...');
  const dataRes = await pullBundlesFromVps();
  if (!dataRes.success) {
    console.error(`[SYNC:PULL] Failed pulling data: ${dataRes.error}`);
    process.exit(1);
  }

  let appliedCases = 0;
  for (const b of dataRes.bundles || []) {
    try {
      const res = await applyCaseBundle(b);
      if (res.success) appliedCases++;
    } catch (e: any) {
      console.warn(`[SYNC:PULL] Failed case ${b.accessionNumber}: ${e.message}`);
    }
  }

  let appliedPacs = 0;
  if (Array.isArray(dataRes.pacsStudies) && dataRes.pacsStudies.length > 0) {
    const res = await indexHospitalPacsStudies(dataRes.pacsStudies);
    appliedPacs = (res.upserted || 0) + (res.updated || 0);
  }

  console.log(`[SYNC:PULL] COMPLETED! Ingested ${appliedCases} cases and ${appliedPacs} PACS studies.`);
}

async function runPush() {
  console.log(`[SYNC:PUSH] Connecting to remote VPS: ${getVpsSyncEndpoint()}...`);
  const conn = await testVpsSyncConnection();
  if (!conn.success) {
    console.error(`[SYNC:PUSH] Connection failed: ${conn.message}`);
    process.exit(1);
  }
  console.log(`[SYNC:PUSH] VPS Connected (${conn.latencyMs}ms).`);

  // 1. Export & Push Settings
  console.log('[SYNC:PUSH] Exporting local settings...');
  const settingsBundle = await exportSettingsBundle();
  const pushSettingsRes = await pushSettingsToVps(settingsBundle);
  console.log(`[SYNC:PUSH] Settings push status: ${pushSettingsRes.success ? 'SUCCESS' : pushSettingsRes.error}`);

  // 2. Export & Push Cases
  console.log('[SYNC:PUSH] Exporting local cases and PACS studies...');
  const allStudies = await db.select({ accession: studies.accessionNumber }).from(studies).limit(100);
  const bundles: any[] = [];
  for (const s of allStudies) {
    if (s.accession) {
      const b = await buildCaseBundle(s.accession);
      if (b) bundles.push(b);
    }
  }

  let pacsList: any[] = [];
  try {
    pacsList = await db.select().from(hospitalPacsStudies).limit(100);
  } catch {}

  console.log(`[SYNC:PUSH] Pushing ${bundles.length} cases and ${pacsList.length} PACS studies to VPS...`);
  const pushDataRes = await pushBundlesToVps(bundles, pacsList);
  console.log(
    `[SYNC:PUSH] COMPLETED! Synced ${pushDataRes.processedCount} cases, ${pushDataRes.syncedPacsStudiesCount || 0} PACS studies.`
  );
}

async function main() {
  const mode = (process.argv[2] || 'pull').toLowerCase();
  try {
    if (mode === 'push') {
      await runPush();
    } else if (mode === 'pull') {
      await runPull();
    } else {
      console.log('Usage: tsx scripts/sync-database.ts [pull|push]');
      process.exit(1);
    }
  } catch (err: any) {
    console.error(`[SYNC_FATAL] ${err.message}`);
    process.exit(1);
  }
}

main();
