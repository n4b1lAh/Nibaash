import fs from 'node:fs';
import { Router } from 'express';
import { requireAdmin, requireAuth, toAuditActor } from '../middleware/auth.js';
import {
  BackupRecord,
  createDatabaseBackup,
  getCloudBackupSettings,
  restoreDatabaseFromBackup,
  updateCloudBackupSettings,
  verifyBackupFile,
} from '../services/backup.js';

const router = Router();
// SRS Section 16: Admin-only backup & recovery controls!
router.use(requireAuth, requireAdmin);

router.get('/', (req, res) => {
  const backups = req.db.all<BackupRecord>(`SELECT * FROM backups ORDER BY id DESC LIMIT 100`);
  const settings = getCloudBackupSettings(req.db);
  const dbHealth = req.db.checkIntegrity();
  res.json({ backups, settings, dbHealth });
});

router.post('/create', (req, res) => {
  const backup = createDatabaseBackup(req.db, 'MANUAL', toAuditActor(req.user!));
  if (backup.status === 'FAILED') {
    res.status(500).json({ error: backup.error_message, backup });
    return;
  }
  res.status(201).json({ backup });
});

router.post('/:id/verify', (req, res) => {
  const id = Number(req.params.id);
  const backup = req.db.get<BackupRecord>(`SELECT * FROM backups WHERE id = ?`, id);
  if (!backup) {
    res.status(404).json({ error: 'Backup not found' });
    return;
  }
  const verification = verifyBackupFile(
    backup.file_path,
    backup.sha256_checksum || undefined
  );
  req.db.run(
    `UPDATE backups SET verified = ? WHERE id = ?`,
    verification.valid ? 1 : 0,
    id
  );
  res.json({ backupId: id, verification });
});

router.get('/:id/download', (req, res) => {
  const id = Number(req.params.id);
  const backup = req.db.get<BackupRecord>(`SELECT * FROM backups WHERE id = ?`, id);
  if (!backup || !fs.existsSync(backup.file_path)) {
    res.status(404).json({ error: 'Backup file not found on disk' });
    return;
  }
  res.download(backup.file_path, backup.filename);
});

router.post('/:id/restore', (req, res) => {
  try {
    const id = Number(req.params.id);
    const result = restoreDatabaseFromBackup(req.db, id, toAuditActor(req.user!));
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.put('/settings', (req, res) => {
  const settings = updateCloudBackupSettings(req.db, req.body, toAuditActor(req.user!));
  res.json({ settings });
});

export default router;
