import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  DatabaseBackup,
  Download,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, downloadFileFromApi } from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';

interface BackupItem {
  id: number;
  filename: string;
  cloud_synced: number;
  backup_type: string;
  size_bytes: number;
  sha256_checksum: string;
  verified: number;
  status: string;
  error_message: string;
  created_by_name: string;
  created_at: string;
}

interface BackupSettings {
  cloudBackupEnabled: boolean;
  cloudBackupPath: string;
  autoBackupEnabled: boolean;
  autoBackupTime: string;
  lastFailureAlert: string | null;
}

export function BackupsPage() {
  const { lang, t } = useLanguage();
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [settings, setSettings] = useState<BackupSettings | null>(null);
  const [dbHealth, setDbHealth] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadBackups = useCallback(async () => {
    const res = await apiRequest<{
      backups: BackupItem[];
      settings: BackupSettings;
      dbHealth: { ok: boolean; message: string };
    }>('/backups');
    setBackups(res.backups);
    setSettings(res.settings);
    setDbHealth(res.dbHealth);
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    setBusy(true);
    try {
      await apiRequest('/backups/create', { method: 'POST' });
      await loadBackups();
      alert(lang === 'bn' ? 'ব্যাকআপ সফলভাবে সম্পন্ন ও যাচাই হয়েছে!' : 'Backup created & verified!');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Backup failed');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (id: number) => {
    const res = await apiRequest<{ verification: { valid: boolean; integrityMessage: string } }>(
      `/backups/${id}/verify`,
      { method: 'POST' }
    );
    alert(
      res.verification.valid
        ? `Verified OK (SQLite integrity: ${res.verification.integrityMessage})`
        : `Verification FAILED: ${res.verification.integrityMessage}`
    );
    await loadBackups();
  };

  const handleRestore = async (b: BackupItem) => {
    const confirmed = window.confirm(
      lang === 'bn'
        ? `আপনি কি নিশ্চিতভাবে "${b.filename}" ব্যাকআপ থেকে ডাটাবেস রিস্টোর করতে চান? (রিস্টোরের আগে বর্তমান ডাটার একটি সেফটি ব্যাকআপ রাখা হবে)`
        : `Are you sure you want to restore database from "${b.filename}"? A safety pre-restore snapshot will be created automatically first.`
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ restoredFrom: string; preRestoreSnapshot: string }>(
        `/backups/${b.id}/restore`,
        { method: 'POST' }
      );
      alert(`Database restored from ${res.restoredFrom}. Safety snapshot: ${res.preRestoreSnapshot}`);
      await loadBackups();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (patch: Partial<BackupSettings> & { clearFailureAlert?: boolean }) => {
    await apiRequest('/backups/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    await loadBackups();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <DatabaseBackup className="w-7 h-7 text-teal-700" />
          {t('navBackups')}
        </h1>
        <button
          onClick={handleCreateBackup}
          disabled={busy}
          className="h-12 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold flex items-center gap-2 shadow"
        >
          <DatabaseBackup className="w-5 h-5" />
          <span>{t('createManualBackup')}</span>
        </button>
      </div>

      {/* Failure Alert Banner if any */}
      {settings?.lastFailureAlert && (
        <div className="p-4 rounded-2xl bg-rose-100 border-2 border-rose-400 text-rose-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-rose-700" />
            <span className="font-bold text-sm">{settings.lastFailureAlert}</span>
          </div>
          <button
            onClick={() => handleSaveSettings({ clearFailureAlert: true })}
            className="px-3 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Health & Settings Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-emerald-50 border-2 border-emerald-200 rounded-2xl p-4 flex items-center gap-3">
          <ShieldCheck className="w-9 h-9 text-emerald-700 shrink-0" />
          <div>
            <div className="font-extrabold text-emerald-950">{t('backupHealthy')}</div>
            <div className="text-xs text-emerald-800">
              SQLite PRAGMA integrity_check: <strong>{dbHealth?.message || 'ok'}</strong> • Daily auto
              backup scheduled at 02:00 Asia/Dhaka
            </div>
          </div>
        </div>

        {settings && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <Cloud className="w-5 h-5 text-sky-600" />
                Cloud & Daily Automatic Backup
              </div>
              <label className="flex items-center gap-2 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={settings.autoBackupEnabled}
                  onChange={(e) => handleSaveSettings({ autoBackupEnabled: e.target.checked })}
                />
                Auto Daily
              </label>
            </div>
            <div className="text-xs text-slate-600 break-all">
              Cloud Sync Path: <code>{settings.cloudBackupPath}</code>
            </div>
          </div>
        )}
      </div>

      {/* Backups Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-sm text-left min-w-[860px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">Backup File</th>
              <th className="p-3">Type</th>
              <th className="p-3 text-right">Size</th>
              <th className="p-3 text-center">Verified</th>
              <th className="p-3 text-center">Cloud Sync</th>
              <th className="p-3">Created</th>
              <th className="p-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {backups.map((b) => (
              <tr key={b.id} className="hover:bg-slate-50">
                <td className="p-3">
                  <div className="font-mono font-bold text-xs">{b.filename}</div>
                  {b.sha256_checksum && (
                    <div className="text-[10px] text-slate-400 font-mono">
                      SHA256: {b.sha256_checksum.slice(0, 16)}...
                    </div>
                  )}
                </td>
                <td className="p-3">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-xs font-bold">
                    {b.backup_type}
                  </span>
                </td>
                <td className="p-3 text-right font-mono text-xs">
                  {(b.size_bytes / 1024).toFixed(1)} KB
                </td>
                <td className="p-3 text-center">
                  {b.verified ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-xs">
                      <CheckCircle2 className="w-4 h-4" /> OK
                    </span>
                  ) : (
                    <span className="text-rose-700 font-bold text-xs">{b.status}</span>
                  )}
                </td>
                <td className="p-3 text-center">
                  {b.cloud_synced ? (
                    <span className="text-sky-700 font-bold text-xs">Synced</span>
                  ) : (
                    <span className="text-slate-400 text-xs">Local only</span>
                  )}
                </td>
                <td className="p-3 text-xs">
                  <div>{b.created_at.slice(0, 19).replace('T', ' ')}</div>
                  <div className="text-slate-500">{b.created_by_name}</div>
                </td>
                <td className="p-3">
                  <div className="flex items-center justify-center gap-1.5">
                    <button
                      onClick={() => handleVerify(b.id)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold"
                    >
                      {t('verifyBackup')}
                    </button>
                    <button
                      onClick={() => downloadFileFromApi(`/backups/${b.id}/download`, b.filename)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleRestore(b)}
                      disabled={busy}
                      className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-950 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {t('restoreBackup')}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
