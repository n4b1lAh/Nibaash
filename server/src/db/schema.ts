import { AppDatabase } from './database.js';

export function initializeSchema(database: AppDatabase): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_encrypted TEXT DEFAULT '',
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'CASHIER')),
      assigned_property_id INTEGER REFERENCES properties(id),
      phone TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_number TEXT NOT NULL,
      unit_type TEXT NOT NULL CHECK (unit_type IN ('RESIDENTIAL', 'COMMERCIAL')),
      floor TEXT DEFAULT '',
      monthly_rent REAL NOT NULL DEFAULT 0 CHECK (monthly_rent >= 0),
      electricity_mode TEXT NOT NULL DEFAULT 'NONE' CHECK (electricity_mode IN ('INCLUDED', 'FIXED', 'METER', 'NONE')),
      fixed_electricity_amount REAL NOT NULL DEFAULT 0 CHECK (fixed_electricity_amount >= 0),
      meter_rate_per_unit REAL NOT NULL DEFAULT 0 CHECK (meter_rate_per_unit >= 0),
      last_meter_reading REAL NOT NULL DEFAULT 0 CHECK (last_meter_reading >= 0),
      occupancy_status TEXT NOT NULL DEFAULT 'VACANT' CHECK (occupancy_status IN ('OCCUPIED', 'VACANT')),
      current_tenant_id INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(property_id, unit_number)
    );

    CREATE TABLE IF NOT EXISTS tenants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      move_in_date TEXT NOT NULL,
      move_out_date TEXT,
      monthly_rent REAL NOT NULL CHECK (monthly_rent >= 0),
      father_or_husband_name TEXT DEFAULT '',
      nid_number TEXT DEFAULT '',
      permanent_address TEXT DEFAULT '',
      electricity_mode TEXT NOT NULL DEFAULT 'NONE' CHECK (electricity_mode IN ('INCLUDED', 'FIXED', 'METER', 'NONE')),
      fixed_electricity_amount REAL NOT NULL DEFAULT 0 CHECK (fixed_electricity_amount >= 0),
      meter_rate_per_unit REAL NOT NULL DEFAULT 0 CHECK (meter_rate_per_unit >= 0),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vacancy_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      previous_tenant_id INTEGER REFERENCES tenants(id),
      move_out_date TEXT,
      new_tenant_id INTEGER REFERENCES tenants(id),
      move_in_date TEXT,
      vacancy_days INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rent_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      old_rent REAL NOT NULL,
      new_rent REAL NOT NULL,
      effective_month TEXT NOT NULL,
      effective_date TEXT NOT NULL,
      reason TEXT DEFAULT '',
      changed_by INTEGER NOT NULL REFERENCES users(id),
      changed_by_name TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monthly_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      billing_month TEXT NOT NULL,
      due_date TEXT NOT NULL,
      base_rent REAL NOT NULL CHECK (base_rent >= 0),
      electricity_mode TEXT NOT NULL DEFAULT 'NONE' CHECK (electricity_mode IN ('INCLUDED', 'FIXED', 'METER', 'NONE')),
      electricity_amount REAL NOT NULL DEFAULT 0 CHECK (electricity_amount >= 0),
      discount_amount REAL NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      total_payable REAL NOT NULL CHECK (total_payable >= 0),
      amount_paid REAL NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
      remaining_amount REAL NOT NULL CHECK (remaining_amount >= 0),
      status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PARTIAL', 'PAID')),
      generated_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(tenant_id, billing_month)
    );

    CREATE TABLE IF NOT EXISTS electricity_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthly_bill_id INTEGER NOT NULL REFERENCES monthly_bills(id),
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      billing_month TEXT NOT NULL,
      billing_mode TEXT NOT NULL CHECK (billing_mode IN ('INCLUDED', 'FIXED', 'METER', 'NONE')),
      previous_reading REAL,
      current_reading REAL,
      units_consumed REAL,
      rate_per_unit REAL,
      total_bill REAL NOT NULL DEFAULT 0 CHECK (total_bill >= 0),
      notes TEXT DEFAULT '',
      entered_by INTEGER REFERENCES users(id),
      entered_by_name TEXT DEFAULT 'System',
      entered_at TEXT NOT NULL,
      UNIQUE(monthly_bill_id)
    );

    CREATE TABLE IF NOT EXISTS discounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthly_bill_id INTEGER NOT NULL REFERENCES monthly_bills(id),
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      billing_month TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED')),
      applied_by INTEGER NOT NULL REFERENCES users(id),
      applied_by_name TEXT NOT NULL,
      applied_by_role TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number TEXT NOT NULL UNIQUE,
      transaction_number TEXT NOT NULL UNIQUE,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      amount_received REAL NOT NULL CHECK (amount_received > 0),
      payment_method TEXT NOT NULL,
      bkash_trx_id TEXT DEFAULT '',
      bkash_number TEXT DEFAULT '',
      payment_date TEXT NOT NULL,
      payment_time TEXT NOT NULL,
      payment_timestamp TEXT NOT NULL,
      entered_by INTEGER NOT NULL REFERENCES users(id),
      entered_by_name TEXT NOT NULL,
      entered_by_role TEXT NOT NULL CHECK (entered_by_role IN ('ADMIN', 'CASHIER')),
      remarks TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED', 'ADJUSTED')),
      adjusted_from_payment_id INTEGER REFERENCES payments(id),
      adjustment_reason TEXT DEFAULT '',
      excess_to_deposit REAL NOT NULL DEFAULT 0 CHECK (excess_to_deposit >= 0),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES payments(id),
      monthly_bill_id INTEGER NOT NULL REFERENCES monthly_bills(id),
      billing_month TEXT NOT NULL,
      allocated_amount REAL NOT NULL CHECK (allocated_amount > 0),
      bill_status_after TEXT NOT NULL CHECK (bill_status_after IN ('PAID', 'PARTIAL')),
      allocation_order INTEGER NOT NULL DEFAULT 1,
      is_reversed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS receipt_print_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER NOT NULL REFERENCES payments(id),
      receipt_number TEXT NOT NULL,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      print_type TEXT NOT NULL CHECK (print_type IN ('ORIGINAL', 'REPRINT')),
      paper_size TEXT NOT NULL DEFAULT '80mm' CHECK (paper_size IN ('58mm', '80mm')),
      printed_by INTEGER NOT NULL REFERENCES users(id),
      printed_by_name TEXT NOT NULL,
      printed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_deposit_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      tenant_id INTEGER NOT NULL REFERENCES tenants(id),
      transaction_type TEXT NOT NULL CHECK (transaction_type IN ('OPENING', 'ADDITIONAL', 'OVERPAYMENT_TRANSFER', 'REFUND', 'REVERSAL')),
      amount REAL NOT NULL CHECK (amount > 0),
      payment_method TEXT NOT NULL DEFAULT 'CASH',
      bkash_trx_id TEXT DEFAULT '',
      bkash_number TEXT DEFAULT '',
      reference_payment_id INTEGER REFERENCES payments(id),
      transaction_date TEXT NOT NULL,
      transaction_time TEXT NOT NULL,
      notes TEXT DEFAULT '',
      entered_by INTEGER NOT NULL REFERENCES users(id),
      entered_by_name TEXT NOT NULL,
      entered_by_role TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      staff_name TEXT DEFAULT '',
      amount REAL NOT NULL CHECK (amount > 0),
      expense_date TEXT NOT NULL,
      expense_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
      entered_by INTEGER NOT NULL REFERENCES users(id),
      entered_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_cash_closings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      cashier_id INTEGER NOT NULL REFERENCES users(id),
      cashier_name TEXT NOT NULL,
      closing_date TEXT NOT NULL,
      opening_cash_balance REAL NOT NULL DEFAULT 0,
      total_cash_collection REAL NOT NULL DEFAULT 0,
      total_bkash_collection REAL NOT NULL DEFAULT 0,
      total_collection REAL NOT NULL DEFAULT 0,
      expected_cash_balance REAL NOT NULL DEFAULT 0,
      actual_cash_in_hand REAL NOT NULL DEFAULT 0,
      cash_difference REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CORRECTED')),
      notes TEXT DEFAULT '',
      closed_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      property_id INTEGER REFERENCES properties(id),
      tenant_id INTEGER REFERENCES tenants(id),
      previous_value TEXT,
      new_value TEXT,
      audit_date TEXT NOT NULL,
      audit_time TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      file_path TEXT NOT NULL,
      cloud_sync_path TEXT DEFAULT '',
      cloud_synced INTEGER NOT NULL DEFAULT 0,
      backup_type TEXT NOT NULL CHECK (backup_type IN ('AUTO', 'MANUAL', 'PRE_RESTORE')),
      size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256_checksum TEXT DEFAULT '',
      verified INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILED')),
      error_message TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_by_name TEXT NOT NULL DEFAULT 'System',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_units_property ON units(property_id);
    CREATE INDEX IF NOT EXISTS idx_tenants_property_status ON tenants(property_id, status);
    CREATE INDEX IF NOT EXISTS idx_bills_tenant_month ON monthly_bills(tenant_id, billing_month);
    CREATE INDEX IF NOT EXISTS idx_bills_property_month ON monthly_bills(property_id, billing_month);
    CREATE INDEX IF NOT EXISTS idx_payments_property_date ON payments(property_id, payment_date);
    CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_allocations_payment ON payment_allocations(payment_id);
    CREATE INDEX IF NOT EXISTS idx_allocations_bill ON payment_allocations(monthly_bill_id);
    CREATE INDEX IF NOT EXISTS idx_deposits_tenant ON security_deposit_transactions(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_property_date ON expenses(property_id, expense_date);
    CREATE INDEX IF NOT EXISTS idx_audit_property_date ON audit_logs(property_id, audit_date);
  `);

  // Safe migration for existing databases created before password_encrypted column
  const userCols = database.all<{ name: string }>(`PRAGMA table_info(users)`);
  if (!userCols.some((c) => c.name === 'password_encrypted')) {
    database.exec(`ALTER TABLE users ADD COLUMN password_encrypted TEXT DEFAULT '';`);
  }

  // Seed default expense categories if missing
  const defaultCats = ['SALARY', 'MAINTENANCE', 'REPAIR', 'CLEANING', 'PLUMBING', 'OTHER'];
  const nowIso = new Date().toISOString();
  for (const cat of defaultCats) {
    database.run(
      `INSERT OR IGNORE INTO expense_categories (name, is_default, created_at) VALUES (?, 1, ?)`,
      cat,
      nowIso
    );
  }

  // Safe migration: remove hardcoded category CHECK constraint on existing expenses table to allow custom categories
  const expTableMeta = database.get<{ sql: string }>(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'expenses'`
  );
  if (expTableMeta?.sql && expTableMeta.sql.includes("CHECK (category IN")) {
    database.exec('PRAGMA foreign_keys = OFF;');
    database.transaction(() => {
      database.exec(`
        CREATE TABLE expenses_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          property_id INTEGER NOT NULL REFERENCES properties(id),
          category TEXT NOT NULL,
          description TEXT NOT NULL,
          staff_name TEXT DEFAULT '',
          amount REAL NOT NULL CHECK (amount > 0),
          expense_date TEXT NOT NULL,
          expense_time TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
          entered_by INTEGER NOT NULL REFERENCES users(id),
          entered_by_name TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO expenses_new SELECT * FROM expenses;
        DROP TABLE expenses;
        ALTER TABLE expenses_new RENAME TO expenses;
        CREATE INDEX IF NOT EXISTS idx_expenses_property_date ON expenses(property_id, expense_date);
      `);
    });
    database.exec('PRAGMA foreign_keys = ON;');
  }

  // Seed default payment methods if missing
  const defaultMethods = ['CASH', 'BKASH'];
  for (const pm of defaultMethods) {
    database.run(
      `INSERT OR IGNORE INTO payment_methods (name, is_default, created_at) VALUES (?, 1, ?)`,
      pm,
      nowIso
    );
  }

  // Safe migration: remove hardcoded payment_method CHECK constraint on payments table
  const payTableMeta = database.get<{ sql: string }>(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payments'`
  );
  if (payTableMeta?.sql && payTableMeta.sql.includes('CHECK (payment_method IN')) {
    database.exec('PRAGMA foreign_keys = OFF;');
    database.transaction(() => {
      database.exec(`
        CREATE TABLE payments_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          receipt_number TEXT NOT NULL UNIQUE,
          transaction_number TEXT NOT NULL UNIQUE,
          property_id INTEGER NOT NULL REFERENCES properties(id),
          unit_id INTEGER NOT NULL REFERENCES units(id),
          tenant_id INTEGER NOT NULL REFERENCES tenants(id),
          amount_received REAL NOT NULL CHECK (amount_received > 0),
          payment_method TEXT NOT NULL,
          bkash_trx_id TEXT DEFAULT '',
          bkash_number TEXT DEFAULT '',
          payment_date TEXT NOT NULL,
          payment_time TEXT NOT NULL,
          payment_timestamp TEXT NOT NULL,
          entered_by INTEGER NOT NULL REFERENCES users(id),
          entered_by_name TEXT NOT NULL,
          entered_by_role TEXT NOT NULL CHECK (entered_by_role IN ('ADMIN', 'CASHIER')),
          remarks TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVERSED', 'ADJUSTED')),
          adjusted_from_payment_id INTEGER REFERENCES payments(id),
          adjustment_reason TEXT DEFAULT '',
          excess_to_deposit REAL NOT NULL DEFAULT 0 CHECK (excess_to_deposit >= 0),
          created_at TEXT NOT NULL
        );
        INSERT INTO payments_new SELECT * FROM payments;
        DROP TABLE payments;
        ALTER TABLE payments_new RENAME TO payments;
        CREATE INDEX IF NOT EXISTS idx_payments_property_date ON payments(property_id, payment_date);
        CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id);
      `);
    });
    database.exec('PRAGMA foreign_keys = ON;');
  }

  // Safe migration: remove hardcoded payment_method CHECK constraint on security_deposit_transactions table
  const depTableMeta = database.get<{ sql: string }>(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'security_deposit_transactions'`
  );
  if (depTableMeta?.sql && depTableMeta.sql.includes('CHECK (payment_method IN')) {
    database.exec('PRAGMA foreign_keys = OFF;');
    database.transaction(() => {
      database.exec(`
        CREATE TABLE security_deposit_transactions_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          property_id INTEGER NOT NULL REFERENCES properties(id),
          unit_id INTEGER NOT NULL REFERENCES units(id),
          tenant_id INTEGER NOT NULL REFERENCES tenants(id),
          transaction_type TEXT NOT NULL CHECK (transaction_type IN ('OPENING', 'ADDITIONAL', 'OVERPAYMENT_TRANSFER', 'REFUND', 'REVERSAL')),
          amount REAL NOT NULL CHECK (amount > 0),
          payment_method TEXT NOT NULL DEFAULT 'CASH',
          bkash_trx_id TEXT DEFAULT '',
          bkash_number TEXT DEFAULT '',
          reference_payment_id INTEGER REFERENCES payments(id),
          transaction_date TEXT NOT NULL,
          transaction_time TEXT NOT NULL,
          notes TEXT DEFAULT '',
          entered_by INTEGER NOT NULL REFERENCES users(id),
          entered_by_name TEXT NOT NULL,
          entered_by_role TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        INSERT INTO security_deposit_transactions_new SELECT * FROM security_deposit_transactions;
        DROP TABLE security_deposit_transactions;
        ALTER TABLE security_deposit_transactions_new RENAME TO security_deposit_transactions;
        CREATE INDEX IF NOT EXISTS idx_deposits_tenant ON security_deposit_transactions(tenant_id);
      `);
    });
    database.exec('PRAGMA foreign_keys = ON;');
  }
}
