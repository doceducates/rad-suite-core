import 'dotenv/config';
import Database from 'better-sqlite3';
import { drainSyncOutbox, getSyncStatusSummary, backfillExistingCasesToOutbox } from '../src/services/sync/case-sync-outbox.service';
import { pushBundlesToVps, pullBundlesFromVps, testVpsSyncConnection } from '../src/services/sync/case-sync-client.service';

async function main() {
  console.log('=== Rad Suite VPS Case Sync Runner ===');
  console.log('VPS Target URL:', process.env.VPS_SYNC_URL);
  
  // 1. Check VPS Health
  console.log('\n[1/4] Checking VPS Health...');
  const health = await testVpsSyncConnection();
  console.log('VPS Health Status:', health);
  if (!health.success) {
    console.error('ERROR: VPS is not reachable! Aborting.');
    process.exit(1);
  }

  // 2. Refresh Outbox for all cases in local DB
  console.log('\n[2/4] Refreshing & backfilling all cases into outbox...');
  const backfillRes = await backfillExistingCasesToOutbox();
  console.log(`Enqueued / refreshed ${backfillRes.enqueued} cases into outbox.`);

  const sqlite = new Database('./radsuite.db');
  const resetRes = sqlite.prepare("UPDATE case_sync_outbox SET status = 'pending', error_message = null WHERE status = 'failed'").run();
  if (resetRes.changes > 0) {
    console.log(`Reset ${resetRes.changes} failed items back to 'pending'.`);
  }

  // 3. Drain the outbox in batches
  console.log('\n[3/4] Draining local sync outbox to VPS...');
  let totalDrained = 0;
  let batchNum = 1;
  const BATCH_SIZE = 20;

  while (true) {
    const summary = await getSyncStatusSummary();
    console.log(`\nState before batch ${batchNum}: Pending=${summary.pendingCount}, Failed=${summary.failedCount}, Synced=${summary.syncedCount}`);
    
    if (summary.pendingCount === 0 && summary.failedCount === 0) {
      console.log('All outbox items processed!');
      break;
    }

    try {
      const res = await drainSyncOutbox(BATCH_SIZE);
      console.log(`Batch ${batchNum} completed: Attempted=${res.attempted}, Synced=${res.synced}, Failed=${res.failed}, Conflicts=${res.conflicts}`);
      totalDrained += res.synced;
      batchNum++;

      if (res.attempted === 0) {
        console.log('No more items to attempt.');
        break;
      }

      if (res.synced === 0 && res.failed > 0) {
        console.warn('Batch could not make progress. Checking single item failure...');
        const failedSample = sqlite.prepare("SELECT entity_id, error_message FROM case_sync_outbox WHERE status = 'failed' LIMIT 1").get() as any;
        console.warn('Failed sample:', failedSample);
        break;
      }
    } catch (err: any) {
      console.error(`Batch ${batchNum} threw error:`, err.message);
      break;
    }

    await new Promise((r) => setTimeout(r, 200));
  }

  // 4. Verify on VPS
  console.log('\n[4/4] Verifying remote database cases on VPS...');
  const pull = await pullBundlesFromVps();
  console.log(`VPS Verification: Pulled ${pull.bundles?.length ?? 0} cases from ${process.env.VPS_SYNC_URL}`);
  
  const finalSummary = await getSyncStatusSummary();
  console.log('\n=== Final Sync Summary ===');
  console.log('Local Synced:', finalSummary.syncedCount);
  console.log('Local Pending:', finalSummary.pendingCount);
  console.log('Local Failed:', finalSummary.failedCount);
  console.log('VPS Total Cases:', pull.bundles?.length ?? 0);
  console.log('Done!');
  process.exit(0);
}

main().catch((err) => {
  console.error('Sync failed with error:', err);
  process.exit(1);
});
