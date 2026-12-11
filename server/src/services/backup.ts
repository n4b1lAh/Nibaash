import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  AppDatabase,
  BACKUP_DIR,
  CLOUD_BACKUP_DIR,
  ensureDirectories,
  getBangladeshDateTime,
} from '../db/database.js';
import { AuditActor, recordAuditLog } from './audit.js';

export interface BackupRecord {
  id: number;
  filename: string;
  file_path: string;
  cloud_sync_path: string;
  cloud_synced: number;
  backup_type: 'AUTO' | 'MANUAL' | 'PRE_RESTORE';
  size_bytes: number;
  sha256_checksum: string;
  verified: number;
  status: 'SUCCESS' | 'FAILED';
  error_message: string;
  created_by: number | null;
  created_by_name: string;
  created_at: string;
}

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

export function verifyBackupFile(filePath: string, expectedSha256?: string): {
  valid: boolean;
  integrityMessage: string;
  checksumMatch: boolean;
  actualSha256: string;
  sizeBytes: number;
} {
  if (!fs.existsSync(filePath)) {
    return {
      valid: false,
      integrityMessage: 'Backup file does not exist on disk',
      checksumMatch: false,
      actualSha256: '',
      sizeBytes: 0,
    };
  }
  const stat = fs.statSync(filePath);
  const actualSha256 = computeFileSha256(filePath);
  const checksumMatch = expectedSha256 ? actualSha256 === expectedSha256 : true;

  let integrityMessage = 'unknown';
  let integrityOk = false;
  let tempDb: DatabaseSync | null = null;
  try {
    tempDb = new DatabaseSync(filePath, { readOnly: true });
    const row = tempDb.prepare('PRAGMA integrity_check;').get() as
      | { integrity_check: string }
      | undefined;
    integrityMessage = row?.integrity_check ?? 'failed';
    integrityOk = integrityMessage.toLowerCase() === 'ok';
  } catch (err) {
    integrityMessage = err instanceof Error ? err.message : String(err);
    integrityOk = false;
  } finally {
    if (tempDb) {
      try {
        tempDb.close();
      } catch {
        // ignore close error
      }
    }
  }

  return {
    valid: integrityOk && checksumMatch,
    integrityMessage,
    checksumMatch,
    actualSha256,
    sizeBytes: stat.size,
  };
}

export function getCloudBackupSettings(db: AppDatabase): {
  cloudBackupEnabled: boolean;
  cloudBackupPath: string;
  autoBackupEnabled: boolean;
  autoBackupTime: string;
  lastFailureAlert: string | null;
} {
  const getSetting = (key: string, fallback: string) => {
    const row = db.get<{ value: string }>(`SELECT value FROM system_settings WHERE key = ?`, key);
    return row?.value ?? fallback;
  };
  const failure = getSetting('backup_last_failure_alert', '');
  return {
    cloudBackupEnabled: getSetting('cloud_backup_enabled', 'true') === 'true',
    cloudBackupPath: getSetting('cloud_backup_path', CLOUD_BACKUP_DIR),
    autoBackupEnabled: getSetting('auto_backup_enabled', 'true') === 'true',
    autoBackupTime: getSetting('auto_backup_time', '02:00'),
    lastFailureAlert: failure ? failure : null,
  };
}

export function updateCloudBackupSettings(
  db: AppDatabase,
  settings: {
    cloudBackupEnabled?: boolean;
    cloudBackupPath?: string;
    autoBackupEnabled?: boolean;
    autoBackupTime?: string;
    clearFailureAlert?: boolean;
  },
  actor: AuditActor
) {
  const dt = getBangladeshDateTime();
  const upsert = (key: string, value: string) => {
    db.run(
      `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      dt.iso
    );
  };

  if (settings.cloudBackupEnabled !== undefined) {
    upsert('cloud_backup_enabled', String(settings.cloudBackupEnabled));
  }
  if (settings.cloudBackupPath !== undefined && settings.cloudBackupPath.trim()) {
    upsert('cloud_backup_path', settings.cloudBackupPath.trim());
  }
  if (settings.autoBackupEnabled !== undefined) {
    upsert('auto_backup_enabled', String(settings.autoBackupEnabled));
  }
  if (settings.autoBackupTime !== undefined) {
    upsert('auto_backup_time', settings.autoBackupTime);
  }
  if (settings.clearFailureAlert) {
    upsert('backup_last_failure_alert', '');
  }

  recordAuditLog(db, {
    actor,
    action: 'BACKUP_SETTINGS_UPDATED',
    entityType: 'system_settings',
    newValue: settings,
  });

  return getCloudBackupSettings(db);
}

export function createDatabaseBackup(
  db: AppDatabase,
  backupType: 'AUTO' | 'MANUAL' | 'PRE_RESTORE',
  actor: AuditActor,
  targetDirOverride?: string
): BackupRecord {
  ensureDirectories();
  const dt = getBangladeshDateTime();
  const stamp = `${dt.date}_${dt.time.replace(/:/g, '-')}_${Math.floor(Math.random() * 1000)}`;
  const filename = `vaara_${backupType.toLowerCase()}_${stamp}.sqlite`;
  const backupDir = targetDirOverride ?? BACKUP_DIR;
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const filePath = path.join(backupDir, filename);

  try {
    db.vacuumInto(filePath);
    const verification = verifyBackupFile(filePath);
    if (!verification.valid) {
      throw new Error(`Backup verification failed: ${verification.integrityMessage}`);
    }

    // Cloud backup mirror (writes verified copy to configured secure cloud sync folder)
    const settings = getCloudBackupSettings(db);
    let cloudSyncPath = '';
    let cloudSynced = 0;
    if (settings.cloudBackupEnabled) {
      try {
        const cloudDir = settings.cloudBackupPath || CLOUD_BACKUP_DIR;
        if (!fs.existsSync(cloudDir)) {
          fs.mkdirSync(cloudDir, { recursive: true });
        }
        cloudSyncPath = path.join(cloudDir, filename);
        fs.copyFileSync(filePath, cloudSyncPath);
        cloudSynced = 1;
      } catch (cloudErr) {
        // Record cloud sync issue as warning/alert while preserving local verified backup
        const msg = `Cloud backup sync failed: ${
          cloudErr instanceof Error ? cloudErr.message : String(cloudErr)
        }`;
        db.run(
          `INSERT INTO system_settings (key, value, updated_at) VALUES ('backup_last_failure_alert', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          msg,
          dt.iso
        );
      }
    }

    const inserted = db.run(
      `INSERT INTO backups (
        filename, file_path, cloud_sync_path, cloud_synced, backup_type,
        size_bytes, sha256_checksum, verified, status, error_message,
        created_by, created_by_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'SUCCESS', '', ?, ?, ?)`,
      filename,
      filePath,
      cloudSyncPath,
      cloudSynced,
      backupType,
      verification.sizeBytes,
      verification.actualSha256,
      actor.id,
      actor.fullName,
      dt.iso
    );

    recordAuditLog(db, {
      actor,
      action: `BACKUP_${backupType}`,
      entityType: 'backups',
      entityId: inserted.lastInsertRowid,
      newValue: {
        filename,
        sizeBytes: verification.sizeBytes,
        verified: true,
        cloudSynced: Boolean(cloudSynced),
      },
    });

    return db.get<BackupRecord>(`SELECT * FROM backups WHERE id = ?`, inserted.lastInsertRowid)!;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const inserted = db.run(
      `INSERT INTO backups (
        filename, file_path, cloud_sync_path, cloud_synced, backup_type,
        size_bytes, sha256_checksum, verified, status, error_message,
        created_by, created_by_name, created_at
      ) VALUES (?, ?, '', 0, ?, 0, '', 0, 'FAILED', ?, ?, ?, ?)`,
      filename,
      filePath,
      backupType,
      errorMsg,
      actor.id,
      actor.fullName,
      dt.iso
    );

    db.run(
      `INSERT INTO system_settings (key, value, updated_at) VALUES ('backup_last_failure_alert', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      `[${dt.date} ${dt.time}] Backup failed: ${errorMsg}`,
      dt.iso
    );

    recordAuditLog(db, {
      actor,
      action: 'BACKUP_FAILED',
      entityType: 'backups',
      entityId: inserted.lastInsertRowid,
      newValue: { filename, error: errorMsg },
    });

    return db.get<BackupRecord>(`SELECT * FROM backups WHERE id = ?`, inserted.lastInsertRowid)!;
  }
}

export function restoreDatabaseFromBackup(
  db: AppDatabase,
  backupId: number,
  actor: AuditActor
): { restoredFrom: string; preRestoreSnapshot: string } {
  const backup = db.get<BackupRecord>(`SELECT * FROM backups WHERE id = ?`, backupId);
  if (!backup) {
    throw new Error('Backup record not found');
  }
  const sourcePath = fs.existsSync(backup.file_path)
    ? backup.file_path
    : backup.cloud_sync_path && fs.existsSync(backup.cloud_sync_path)
      ? backup.cloud_sync_path
      : '';

  if (!sourcePath) {
    throw new Error('Backup file is missing from local and cloud locations');
  }

  const verification = verifyBackupFile(sourcePath, backup.sha256_checksum || undefined);
  if (!verification.valid) {
    throw new Error(
      `Cannot restore: backup verification failed (${verification.integrityMessage})`
    );
  }

  // Create a safety pre-restore backup first!
  const safetyBackup = createDatabaseBackup(db, 'PRE_RESTORE', actor);

  // Swap the live database file and reopen cleanly
  db.reopenFromFile(sourcePath);

  recordAuditLog(db, {
    actor,
    action: 'DATABASE_RESTORED',
    entityType: 'backups',
    entityId: backupId,
    newValue: {
      restoredFrom: backup.filename,
      preRestoreSnapshot: safetyBackup.filename,
    },
  });

  return {
    restoredFrom: backup.filename,
    preRestoreSnapshot: safetyBackup.filename,
  };
}
