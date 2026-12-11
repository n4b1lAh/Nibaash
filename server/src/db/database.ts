import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = process.env.VAARA_DATA_DIR
  ? path.resolve(process.env.VAARA_DATA_DIR)
  : path.resolve(__dirname, '../../data');

export const BACKUP_DIR = process.env.VAARA_BACKUP_DIR
  ? path.resolve(process.env.VAARA_BACKUP_DIR)
  : path.join(DATA_DIR, 'backups');

export const CLOUD_BACKUP_DIR = process.env.VAARA_CLOUD_BACKUP_DIR
  ? path.resolve(process.env.VAARA_CLOUD_BACKUP_DIR)
  : path.join(DATA_DIR, 'cloud_backups');

export function ensureDirectories() {
  for (const dir of [DATA_DIR, BACKUP_DIR, CLOUD_BACKUP_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export class AppDatabase {
  public db: DatabaseSync;
  public dbPath: string;
  private inTransaction = false;

  constructor(dbPath?: string) {
    ensureDirectories();
    this.dbPath = dbPath ?? path.join(DATA_DIR, 'vaara.sqlite');
    this.db = new DatabaseSync(this.dbPath);
    this.configure();
  }

  private configure() {
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (this.dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = FULL;');
    }
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  public exec(sql: string): void {
    this.db.exec(sql);
  }

  public get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...(params as never[])) as T | undefined;
    return row ? ({ ...row } as T) : undefined;
  }

  public all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...(params as never[])) as T[];
    return rows.map((r) => ({ ...r } as T));
  }

  public run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number } {
    const stmt = this.db.prepare(sql);
    const res = stmt.run(...(params as never[]));
    return {
      changes: Number(res.changes),
      lastInsertRowid: Number(res.lastInsertRowid),
    };
  }

  public transaction<T>(fn: () => T): T {
    if (this.inTransaction) {
      return fn();
    }
    this.inTransaction = true;
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      this.inTransaction = false;
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      this.inTransaction = false;
      throw err;
    }
  }

  public vacuumInto(targetPath: string): void {
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    const escaped = targetPath.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}';`);
  }

  public checkIntegrity(): { ok: boolean; message: string } {
    const row = this.get<{ integrity_check: string }>('PRAGMA integrity_check;');
    const msg = row?.integrity_check ?? 'unknown';
    return { ok: msg.toLowerCase() === 'ok', message: msg };
  }

  public reopenFromFile(sourceBackupPath: string): void {
    if (this.dbPath === ':memory:') {
      throw new Error('Cannot restore file into in-memory database');
    }
    this.db.close();
    // Remove WAL/SHM files before replacing primary SQLite file
    for (const suffix of ['-wal', '-shm']) {
      const aux = `${this.dbPath}${suffix}`;
      if (fs.existsSync(aux)) {
        fs.unlinkSync(aux);
      }
    }
    fs.copyFileSync(sourceBackupPath, this.dbPath);
    this.db = new DatabaseSync(this.dbPath);
    this.configure();
  }

  public close(): void {
    this.db.close();
  }
}

export function getBangladeshDateTime(now: Date = new Date()): {
  date: string;
  time: string;
  month: string;
  iso: string;
  dayOfMonth: number;
} {
  // Format consistently in Asia/Dhaka (UTC+6)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = get('year');
  const monthNum = get('month');
  const day = get('day');
  const hour = get('hour') === '24' ? '00' : get('hour');
  const minute = get('minute');
  const second = get('second');
  return {
    date: `${year}-${monthNum}-${day}`,
    time: `${hour}:${minute}:${second}`,
    month: `${year}-${monthNum}`,
    iso: `${year}-${monthNum}-${day}T${hour}:${minute}:${second}+06:00`,
    dayOfMonth: Number(day),
  };
}

export function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

/**
 * Validates and normalizes a Bangladeshi mobile number (11 digits: 013-019 + 8 digits).
 * Accepts Bangla digits, optional +88/88 prefix, and spaces/hyphens, returning clean 11-digit 01XXXXXXXXX.
 */
export function validateAndNormalizeBdMobile(
  raw: string | undefined | null,
  fieldName = 'Mobile number'
): string {
  const input = String(raw ?? '')
    .trim()
    .replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] ?? d)
    .replace(/[\s\-()]/g, '');

  let normalized = input;
  if (normalized.startsWith('+880')) {
    normalized = normalized.slice(3);
  } else if (normalized.startsWith('880') && normalized.length === 13) {
    normalized = normalized.slice(2);
  }

  if (!/^01[3-9]\d{8}$/.test(normalized)) {
    throw new Error(
      `Invalid ${fieldName}. Please enter a valid 11-digit Bangladeshi mobile number starting with 013–019 (e.g. 01712345678).`
    );
  }
  return normalized;
}
