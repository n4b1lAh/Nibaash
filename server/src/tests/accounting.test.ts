import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { AppDatabase } from '../db/database.js';
import { initializeSchema } from '../db/schema.js';
import { createApp } from '../app.js';
import {
  addSecurityDeposit,
  applyDiscountToBill,
  changeTenantRent,
  collectPayment,
  correctOrReversePayment,
  ensureMonthlyBillForTenant,
  generateMonthlyRentForMonth,
  getPosReceiptData,
  getTenantLedger,
  getTenantSecurityDepositSummary,
  getUnitVisualStatus,
  logReceiptPrint,
  refundSecurityDeposit,
  setMonthlyElectricityBill,
} from '../services/accounting.js';
import {
  exportReportToExcelBuffer,
  generateReport,
  ReportType,
} from '../services/reports.js';
import {
  createDatabaseBackup,
  restoreDatabaseFromBackup,
  verifyBackupFile,
} from '../services/backup.js';

function createTempDb() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaara-test-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const db = new AppDatabase(dbPath);
  initializeSchema(db);
  return { db, tmpDir, dbPath };
}

test('End-to-end SRS Business Rules (1-21) & Financial Accounting Accuracy', async (t) => {
  const { db, tmpDir } = createTempDb();

  t.after(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // Setup Admin, 2 Properties, 2 Cashiers, and Units
  const nowIso = '2026-01-01T10:00:00+06:00';
  const prop1Id = db.run(
    `INSERT INTO properties (name, address, description, is_active, created_at, updated_at)
     VALUES ('Dhanmondi House', 'Dhanmondi', '', 1, ?, ?)`,
    nowIso,
    nowIso
  ).lastInsertRowid;
  const prop2Id = db.run(
    `INSERT INTO properties (name, address, description, is_active, created_at, updated_at)
     VALUES ('Mirpur Plaza', 'Mirpur', '', 1, ?, ?)`,
    nowIso,
    nowIso
  ).lastInsertRowid;

  const passHash = bcrypt.hashSync('secret123', 6);
  const adminId = db.run(
    `INSERT INTO users (username, password_hash, full_name, role, assigned_property_id, is_active, created_at, updated_at)
     VALUES ('admin', ?, 'Owner Admin', 'ADMIN', NULL, 1, ?, ?)`,
    passHash,
    nowIso,
    nowIso
  ).lastInsertRowid;
  const cashier1Id = db.run(
    `INSERT INTO users (username, password_hash, full_name, role, assigned_property_id, is_active, created_at, updated_at)
     VALUES ('cashier1', ?, 'Cashier One', 'CASHIER', ?, 1, ?, ?)`,
    passHash,
    prop1Id,
    nowIso,
    nowIso
  ).lastInsertRowid;

  const adminActor = { id: adminId, fullName: 'Owner Admin', role: 'ADMIN' as const };
  const cashier1Actor = { id: cashier1Id, fullName: 'Cashier One', role: 'CASHIER' as const };

  // Create 3 units in Prop 1 (1 occupied residential, 1 commercial shop, 1 vacant) + 1 unit in Prop 2
  const unit1Id = db.run(
    `INSERT INTO units (property_id, unit_number, unit_type, monthly_rent, electricity_mode, meter_rate_per_unit, last_meter_reading, occupancy_status, is_active, created_at, updated_at)
     VALUES (?, 'Flat-1A', 'RESIDENTIAL', 15000, 'METER', 10, 100, 'VACANT', 1, ?, ?)`,
    prop1Id,
    nowIso,
    nowIso
  ).lastInsertRowid;

  const unitVacantId = db.run(
    `INSERT INTO units (property_id, unit_number, unit_type, monthly_rent, electricity_mode, occupancy_status, is_active, created_at, updated_at)
     VALUES (?, 'Flat-1B', 'RESIDENTIAL', 12000, 'NONE', 'VACANT', 1, ?, ?)`,
    prop1Id,
    nowIso,
    nowIso
  ).lastInsertRowid;

  const unit2Id = db.run(
    `INSERT INTO units (property_id, unit_number, unit_type, monthly_rent, electricity_mode, fixed_electricity_amount, occupancy_status, is_active, created_at, updated_at)
     VALUES (?, 'Shop-01', 'COMMERCIAL', 12000, 'FIXED', 1000, 'VACANT', 1, ?, ?)`,
    prop1Id,
    nowIso,
    nowIso
  ).lastInsertRowid;

  db.run(
    `INSERT INTO units (property_id, unit_number, unit_type, monthly_rent, electricity_mode, occupancy_status, is_active, created_at, updated_at)
     VALUES (?, 'Mirpur-Shop-1', 'COMMERCIAL', 20000, 'INCLUDED', 'VACANT', 1, ?, ?)`,
    prop2Id,
    nowIso,
    nowIso
  );

  // Register Tenant 1 on Flat-1A moving in MID-MONTH (Jan 18) -> Rule 5: full monthly rent (no proration)
  const tenant1Id = db.run(
    `INSERT INTO tenants (property_id, unit_id, name, mobile, move_in_date, monthly_rent, electricity_mode, meter_rate_per_unit, status, created_by, created_at, updated_at)
     VALUES (?, ?, 'কামরুল ইসলাম', '01711000000', '2026-01-18', 15000, 'METER', 10, 'ACTIVE', ?, ?, ?)`,
    prop1Id,
    unit1Id,
    cashier1Id,
    nowIso,
    nowIso
  ).lastInsertRowid;
  db.run(
    `UPDATE units SET occupancy_status = 'OCCUPIED', current_tenant_id = ? WHERE id = ?`,
    tenant1Id,
    unit1Id
  );

  // Register Tenant 2 on Shop-01 for rent-change testing (12,000 Jan-Jun -> 15,000 Jul onward)
  const tenant2Id = db.run(
    `INSERT INTO tenants (property_id, unit_id, name, mobile, move_in_date, monthly_rent, electricity_mode, fixed_electricity_amount, status, created_by, created_at, updated_at)
     VALUES (?, ?, 'Haji Store', '01811000000', '2026-01-01', 12000, 'FIXED', 1000, 'ACTIVE', ?, ?, ?)`,
    prop1Id,
    unit2Id,
    adminId,
    nowIso,
    nowIso
  ).lastInsertRowid;
  db.run(
    `UPDATE units SET occupancy_status = 'OCCUPIED', current_tenant_id = ? WHERE id = ?`,
    tenant2Id,
    unit2Id
  );

  // RULE 4, 5, 20: Generate Jan 2026 rent -> occupied units get FULL rent, vacant unit gets NOTHING
  const genJan = generateMonthlyRentForMonth(db, '2026-01', adminActor);
  assert.equal(genJan.generatedCount, 2);

  const vacantBills = db.all(`SELECT * FROM monthly_bills WHERE unit_id = ?`, unitVacantId);
  assert.equal(vacantBills.length, 0, 'Vacant unit must NOT generate monthly rent');

  const t1JanBill = db.get<{ id: number; base_rent: number; remaining_amount: number }>(
    `SELECT * FROM monthly_bills WHERE tenant_id = ? AND billing_month = '2026-01'`,
    tenant1Id
  )!;
  assert.equal(t1JanBill.base_rent, 15000, 'Mid-month move-in must charge FULL monthly rent');

  // SRS SECTION 6 EXACT PAYMENT ALLOCATION RULE (Rules 6, 7, 8, 9):
  // Jan partial payment of 10,000 leaves 5,000 outstanding for January
  collectPayment(
    db,
    {
      tenantId: tenant1Id,
      amountReceived: 10000,
      paymentMethod: 'CASH',
      currentMonthOverride: '2026-01',
    },
    cashier1Actor,
    new Date('2026-01-08T12:00:00+06:00')
  );
  const janAfterPartial = db.get<{ remaining_amount: number; status: string }>(
    `SELECT remaining_amount, status FROM monthly_bills WHERE id = ?`,
    t1JanBill.id
  )!;
  assert.equal(janAfterPartial.remaining_amount, 5000);
  assert.equal(janAfterPartial.status, 'PARTIAL');

  // Visual status check: Partially paid AFTER Jan 10th MUST remain BLUE with isOverdue = true!
  const visualAfterJan10 = getUnitVisualStatus(
    db,
    unit1Id,
    new Date('2026-01-15T12:00:00+06:00')
  );
  assert.equal(visualAfterJan10.visualStatus, 'BLUE');
  assert.equal(visualAfterJan10.isOverdue, true);

  // Generate Feb 2026 rent (15,000)
  generateMonthlyRentForMonth(db, '2026-02', adminActor);

  // Tenant pays 15,000 in Feb -> MUST mark Feb PAID and retain Jan's 5,000 as outstanding!
  const febPay = collectPayment(
    db,
    {
      tenantId: tenant1Id,
      amountReceived: 15000,
      paymentMethod: 'BKASH',
      bkashNumber: '01711000000',
      bkashTrxId: 'TRX998877',
      currentMonthOverride: '2026-02',
    },
    cashier1Actor,
    new Date('2026-02-05T12:00:00+06:00')
  );

  const t1FebBill = db.get<{ status: string; remaining_amount: number }>(
    `SELECT status, remaining_amount FROM monthly_bills WHERE tenant_id = ? AND billing_month = '2026-02'`,
    tenant1Id
  )!;
  const t1JanStillDue = db.get<{ status: string; remaining_amount: number }>(
    `SELECT status, remaining_amount FROM monthly_bills WHERE tenant_id = ? AND billing_month = '2026-01'`,
    tenant1Id
  )!;
  assert.equal(t1FebBill.status, 'PAID', 'Current month (Feb) must be settled FIRST');
  assert.equal(t1FebBill.remaining_amount, 0);
  assert.equal(t1JanStillDue.remaining_amount, 5000, 'January 5,000 due must remain untouched');
  assert.equal(febPay.excessToSecurityDeposit, 0);

  // RULE 16 & 17: POS Receipt MUST NEVER contain ANY monetary amount & reprint must keep receipt number
  const receiptJson = JSON.stringify(febPay.receipt);
  assert.equal(receiptJson.includes('15000'), false, 'Receipt must NEVER include monetary amount');
  assert.equal(receiptJson.includes('amount_received'), false);
  assert.equal(receiptJson.includes('base_rent'), false);
  assert.equal(febPay.receipt.paidMonths[0].billingMonth, '2026-02');
  assert.equal(febPay.receipt.paidMonths[0].status, 'PAID');

  const paymentId = Number((febPay.payment as Record<string, unknown>).id);
  const origReceiptNo = febPay.receipt.receiptNumber;
  const pCountBefore = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM payments`)!.cnt;
  const print1 = logReceiptPrint(db, paymentId, '58mm', cashier1Actor);
  const print2 = logReceiptPrint(db, paymentId, '80mm', cashier1Actor);
  const pCountAfter = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM payments`)!.cnt;
  assert.equal(print1.printType, 'ORIGINAL');
  assert.equal(print2.printType, 'REPRINT');
  assert.equal(print2.receipt.receiptNumber, origReceiptNo);
  assert.equal(pCountAfter, pCountBefore, 'Reprint must NOT create a new payment');

  // SRS SECTION 8 EXACT DISCOUNT + ELECTRICITY SCENARIO (Rules 13, 14):
  // Generate March 2026: Rent 15,000 + Meter Electricity (120 units * 10 = 1,200) + Prev Due (Jan 5,000) - Discount 1,000 = 20,200
  const marBillRes = ensureMonthlyBillForTenant(db, tenant1Id, '2026-03', adminActor)!;
  setMonthlyElectricityBill(
    db,
    {
      monthlyBillId: marBillRes.bill.id,
      billingMode: 'METER',
      previousReading: 100,
      currentReading: 220,
      ratePerUnit: 10,
    },
    cashier1Actor
  );
  applyDiscountToBill(
    db,
    {
      monthlyBillId: marBillRes.bill.id,
      amount: 1000,
      reason: 'Special discount',
    },
    cashier1Actor
  );

  const marBillAfter = db.get<{
    base_rent: number;
    electricity_amount: number;
    discount_amount: number;
    total_payable: number;
  }>(`SELECT * FROM monthly_bills WHERE id = ?`, marBillRes.bill.id)!;
  assert.equal(marBillAfter.base_rent, 15000, 'Discount must NEVER overwrite original rent');
  assert.equal(marBillAfter.electricity_amount, 1200);
  assert.equal(marBillAfter.discount_amount, 1000);
  assert.equal(marBillAfter.total_payable, 15200); // + 5,000 Jan due = 20,200 total payable!

  // Tenant pays 10,000 in March -> Remaining across March + Jan MUST be 10,200!
  collectPayment(
    db,
    {
      tenantId: tenant1Id,
      amountReceived: 10000,
      paymentMethod: 'CASH',
      currentMonthOverride: '2026-03',
    },
    adminActor,
    new Date('2026-03-04T12:00:00+06:00')
  );
  const ledgerMidMar = getTenantLedger(db, tenant1Id, new Date('2026-03-04T12:00:00+06:00'));
  assert.equal(ledgerMidMar.summary.totalOutstanding, 10200);

  // RULE 8 & 9: Excess Payment -> Automatically transferred to Security Deposit (NO advance rent!)
  // Tenant pays 15,000 when total remaining is 10,200 -> 10,200 settles March (5,200) + Jan (5,000), excess 4,800 goes to Security Deposit!
  const overPay = collectPayment(
    db,
    {
      tenantId: tenant1Id,
      amountReceived: 15000,
      paymentMethod: 'CASH',
      currentMonthOverride: '2026-03',
    },
    adminActor,
    new Date('2026-03-06T12:00:00+06:00')
  );
  assert.equal(overPay.excessToSecurityDeposit, 4800);
  const depositAfterOverpay = getTenantSecurityDepositSummary(db, tenant1Id);
  assert.equal(depositAfterOverpay.currentBalance, 4800);
  assert.equal(depositAfterOverpay.overpaymentTransfers, 4800);
  const aprilBillExists = db.get(
    `SELECT id FROM monthly_bills WHERE tenant_id = ? AND billing_month = '2026-04'`,
    tenant1Id
  );
  assert.equal(aprilBillExists, undefined, 'Excess payment must NOT create advance rent');

  // RULE 18 & 19: Payment Correction / Reversal without permanent deletion
  const overPayId = Number((overPay.payment as Record<string, unknown>).id);
  correctOrReversePayment(
    db,
    {
      paymentId: overPayId,
      reason: 'Entered wrong amount, reversing overpayment',
      correctedAmount: 10200,
      currentMonthOverride: '2026-03',
    },
    cashier1Actor,
    new Date('2026-03-06T13:00:00+06:00')
  );
  const origOverPay = db.get<{ status: string }>(`SELECT status FROM payments WHERE id = ?`, overPayId)!;
  assert.equal(origOverPay.status, 'ADJUSTED', 'Original payment must remain in DB as ADJUSTED');
  const depositAfterRev = getTenantSecurityDepositSummary(db, tenant1Id);
  assert.equal(depositAfterRev.currentBalance, 0, 'Overpayment transfer must be cleanly reversed');

  // RULE 21 & SECTION 5: Rent Change with Effective Date preserves previous months
  ensureMonthlyBillForTenant(db, tenant2Id, '2026-06', adminActor);
  changeTenantRent(
    db,
    {
      tenantId: tenant2Id,
      newRent: 15000,
      effectiveMonth: '2026-07',
      reason: 'Mid-year revision',
    },
    adminActor,
    new Date('2026-06-20T12:00:00+06:00')
  );
  const t2JunBill = db.get<{ base_rent: number }>(
    `SELECT base_rent FROM monthly_bills WHERE tenant_id = ? AND billing_month = '2026-06'`,
    tenant2Id
  )!;
  assert.equal(t2JunBill.base_rent, 12000, 'June rent MUST remain 12,000');
  const t2JulBill = ensureMonthlyBillForTenant(db, tenant2Id, '2026-07', adminActor)!;
  assert.equal(t2JulBill.bill.base_rent, 15000, 'July rent MUST be 15,000');

  // RULE 10, 11, 12: Security Deposit Separate Ledger & Admin-Only Refund
  addSecurityDeposit(
    db,
    { tenantId: tenant2Id, amount: 20000, transactionType: 'OPENING', paymentMethod: 'CASH' },
    adminActor
  );
  assert.throws(
    () =>
      refundSecurityDeposit(
        db,
        { tenantId: tenant2Id, amount: 5000 },
        cashier1Actor
      ),
    /FORBIDDEN/,
    'Cashier must NOT be allowed to refund security deposit'
  );
  const afterRefund = refundSecurityDeposit(
    db,
    { tenantId: tenant2Id, amount: 5000, notes: 'Partial manual refund' },
    adminActor
  );
  assert.equal(afterRefund.currentBalance, 15000);
  // Verify Tenant 2 outstanding dues were NEVER auto-deducted from Security Deposit!
  const t2Ledger = getTenantLedger(db, tenant2Id, new Date('2026-07-15T12:00:00+06:00'));
  assert.ok(t2Ledger.summary.totalOutstanding > 0);
  assert.equal(t2Ledger.summary.securityDepositBalance, 15000);

  // ALL 15 REPORTS + EXCEL EXPORT VERIFICATION
  const allReportTypes: ReportType[] = [
    'daily_collection',
    'monthly_collection',
    'total_outstanding_due',
    'previous_month_due',
    'property_wise_income',
    'cash_collection',
    'bkash_collection',
    'security_deposit',
    'expense',
    'salary_expense',
    'discount',
    'profit_loss',
    'tenant_due_history',
    'payment_receipt_history',
    'cashier_wise_collection',
  ];
  for (const rt of allReportTypes) {
    const rep = generateReport(db, rt, {
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    assert.equal(rep.reportType, rt);
    assert.ok(Array.isArray(rep.columns) && rep.columns.length > 0);
  }
  const discountReport = generateReport(db, 'discount', {
    startDate: '2026-01-01',
    endDate: '2026-12-31',
  });
  const excelBuf = await exportReportToExcelBuffer(discountReport);
  assert.ok(excelBuf.byteLength > 1000, 'Excel export buffer must be valid non-empty xlsx');

  // HTTP RBAC ENFORCEMENT TEST (Cashier strict isolation!)
  const app = createApp(db);
  const server = app.listen(0);
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'cashier1', password: 'secret123' }),
    });
    assert.equal(loginRes.status, 200);
    const { token: cashierToken } = (await loginRes.json()) as { token: string };

    // Cashier accessing Prop 2 MUST fail with 403
    const otherPropUnits = await fetch(`${baseUrl}/units?propertyId=${prop2Id}`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(otherPropUnits.status, 403, 'Cashier MUST be blocked from accessing other property');

    // Cashier accessing Expenses MUST fail with 403
    const expRes = await fetch(`${baseUrl}/expenses`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(expRes.status, 403, 'Cashier MUST be blocked from Expenses');

    // Cashier accessing Backups MUST fail with 403
    const bkpRes = await fetch(`${baseUrl}/backups`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(bkpRes.status, 403, 'Cashier MUST be blocked from Backups');

    // Cashier accessing Profit & Loss MUST fail with 403
    const plRes = await fetch(`${baseUrl}/reports/profit_loss`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(plRes.status, 403, 'Cashier MUST be blocked from Combined P&L Report');
  } finally {
    server.close();
  }

  // BACKUP, VERIFICATION & RESTORATION TEST (Section 16)
  const backupDir = path.join(tmpDir, 'bkp');
  const backupRec = createDatabaseBackup(db, 'MANUAL', adminActor, backupDir);
  assert.equal(backupRec.status, 'SUCCESS');
  assert.equal(backupRec.verified, 1);

  const verify = verifyBackupFile(backupRec.file_path, backupRec.sha256_checksum);
  assert.equal(verify.valid, true);
  assert.equal(verify.checksumMatch, true);

  // Add a post-backup property, then restore from backup and verify rollback!
  db.run(
    `INSERT INTO properties (name, address, is_active, created_at, updated_at) VALUES ('Temp Prop', 'Temp', 1, ?, ?)`,
    nowIso,
    nowIso
  );
  assert.equal(
    db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM properties`)!.cnt,
    3
  );

  restoreDatabaseFromBackup(db, backupRec.id, adminActor);
  assert.equal(
    db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM properties`)!.cnt,
    2,
    'Restore must accurately roll back database to backup snapshot'
  );
});
