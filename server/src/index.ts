import cron from 'node-cron';
import { AppDatabase, getBangladeshDateTime } from './db/database.js';
import { initializeSchema } from './db/schema.js';
import { seedDatabaseIfEmpty, syncAdminPasswordFromEnv } from './db/seed.js';
import { createApp } from './app.js';
import { generateMonthlyRentForMonth } from './services/accounting.js';
import { createDatabaseBackup, getCloudBackupSettings } from './services/backup.js';

const PORT = Number(process.env.PORT || 4000);

const db = new AppDatabase();
initializeSchema(db);
const seeded = seedDatabaseIfEmpty(db);
if (seeded) {
  console.log('[Vaara] Seeded initial demo properties, users, tenants, bills, and backup.');
}
syncAdminPasswordFromEnv(db);

// Startup catch-up: ensure current month rent is generated on/after the 1st for all occupied units
const systemActor = { id: null, fullName: 'System Scheduler', role: 'SYSTEM' as const };
const dt = getBangladeshDateTime();
const catchUp = generateMonthlyRentForMonth(db, dt.month, systemActor);
if (catchUp.generatedCount > 0) {
  console.log(
    `[Vaara] Generated ${catchUp.generatedCount} monthly rent bills for ${catchUp.billingMonth}.`
  );
}

// Scheduled Task 1: Auto-generate monthly rent on the 1st of every month at 00:05 Asia/Dhaka
cron.schedule(
  '5 0 1 * *',
  () => {
    const nowDt = getBangladeshDateTime();
    const res = generateMonthlyRentForMonth(db, nowDt.month, systemActor);
    console.log(
      `[Vaara Cron] Auto-generated ${res.generatedCount} bills for ${res.billingMonth}.`
    );
  },
  { timezone: 'Asia/Dhaka' }
);

// Scheduled Task 2: Automatic daily verified database & cloud backup at 02:00 Asia/Dhaka
cron.schedule(
  '0 2 * * *',
  () => {
    const settings = getCloudBackupSettings(db);
    if (!settings.autoBackupEnabled) return;
    const backup = createDatabaseBackup(db, 'AUTO', systemActor);
    console.log(`[Vaara Cron] Daily automatic backup ${backup.status}: ${backup.filename}`);
  },
  { timezone: 'Asia/Dhaka' }
);

const app = createApp(db);

app.listen(PORT, () => {
  console.log(`[Vaara] Property Accounting API running at http://localhost:${PORT}`);
});
