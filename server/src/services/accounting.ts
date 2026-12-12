import { AppDatabase, getBangladeshDateTime, roundMoney, validateAndNormalizeBdMobile } from '../db/database.js';
import { AuditActor, recordAuditLog } from './audit.js';

export type ElectricityMode = 'INCLUDED' | 'FIXED' | 'METER' | 'NONE';
export type PaymentMethod = string;

export function normalizePaymentMethod(db: AppDatabase, raw?: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return 'CASH';
  const upper = trimmed.toUpperCase();
  if (upper === 'CASH') return 'CASH';
  if (upper === 'BKASH' || upper === 'B-KASH') return 'BKASH';
  const clean = trimmed.slice(0, 60);
  db.run(
    `INSERT OR IGNORE INTO payment_methods (name, is_default, created_at) VALUES (?, 0, ?)`,
    clean,
    new Date().toISOString()
  );
  return clean;
}

export interface TenantRow {
  id: number;
  property_id: number;
  unit_id: number;
  name: string;
  mobile: string;
  move_in_date: string;
  move_out_date: string | null;
  monthly_rent: number;
  father_or_husband_name: string;
  nid_number: string;
  permanent_address: string;
  electricity_mode: ElectricityMode;
  fixed_electricity_amount: number;
  meter_rate_per_unit: number;
  status: 'ACTIVE' | 'INACTIVE';
  notes: string;
}

export interface MonthlyBillRow {
  id: number;
  property_id: number;
  unit_id: number;
  tenant_id: number;
  billing_month: string;
  due_date: string;
  base_rent: number;
  electricity_mode: ElectricityMode;
  electricity_amount: number;
  discount_amount: number;
  total_payable: number;
  amount_paid: number;
  remaining_amount: number;
  status: 'UNPAID' | 'PARTIAL' | 'PAID';
  generated_at: string;
  updated_at: string;
}

export interface AllocationPlanItem {
  monthlyBillId: number;
  billingMonth: string;
  isCurrentMonth: boolean;
  currentRemaining: number;
  allocatedAmount: number;
  billStatusAfter: 'PAID' | 'PARTIAL';
  remainingAfter: number;
}

export interface PaymentAllocationPreview {
  tenantId: number;
  amountReceived: number;
  currentMonth: string;
  allocations: AllocationPlanItem[];
  totalAllocatedToBills: number;
  excessToSecurityDeposit: number;
}

export function getEffectiveRentForMonth(
  db: AppDatabase,
  tenantId: number,
  billingMonth: string
): number {
  const latestApplicable = db.get<{ new_rent: number }>(
    `SELECT new_rent FROM rent_changes
     WHERE tenant_id = ? AND effective_month <= ?
     ORDER BY effective_month DESC, id DESC
     LIMIT 1`,
    tenantId,
    billingMonth
  );
  if (latestApplicable) {
    return roundMoney(latestApplicable.new_rent);
  }

  const earliestFuture = db.get<{ old_rent: number }>(
    `SELECT old_rent FROM rent_changes
     WHERE tenant_id = ? AND effective_month > ?
     ORDER BY effective_month ASC, id ASC
     LIMIT 1`,
    tenantId,
    billingMonth
  );
  if (earliestFuture) {
    return roundMoney(earliestFuture.old_rent);
  }

  const tenant = db.get<{ monthly_rent: number }>(
    `SELECT monthly_rent FROM tenants WHERE id = ?`,
    tenantId
  );
  if (!tenant) {
    throw new Error('Tenant not found');
  }
  return roundMoney(tenant.monthly_rent);
}

export function recalculateBillTotals(db: AppDatabase, billId: number, now?: Date): MonthlyBillRow {
  const dt = getBangladeshDateTime(now);
  const bill = db.get<MonthlyBillRow>(`SELECT * FROM monthly_bills WHERE id = ?`, billId);
  if (!bill) {
    throw new Error(`Monthly bill ${billId} not found`);
  }

  const discountRow = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM discounts
     WHERE monthly_bill_id = ? AND status = 'ACTIVE'`,
    billId
  );
  const discountAmount = roundMoney(discountRow?.total ?? 0);

  const paidRow = db.get<{ total: number }>(
    `SELECT COALESCE(SUM(allocated_amount), 0) AS total
     FROM payment_allocations
     WHERE monthly_bill_id = ? AND is_reversed = 0`,
    billId
  );
  const amountPaid = roundMoney(paidRow?.total ?? 0);

  const totalPayable = Math.max(
    0,
    roundMoney(bill.base_rent + bill.electricity_amount - discountAmount)
  );
  const remainingAmount = Math.max(0, roundMoney(totalPayable - amountPaid));

  let status: 'UNPAID' | 'PARTIAL' | 'PAID' = 'UNPAID';
  if (remainingAmount <= 0) {
    status = 'PAID';
  } else if (amountPaid > 0) {
    status = 'PARTIAL';
  }

  db.run(
    `UPDATE monthly_bills
     SET discount_amount = ?,
         total_payable = ?,
         amount_paid = ?,
         remaining_amount = ?,
         status = ?,
         updated_at = ?
     WHERE id = ?`,
    discountAmount,
    totalPayable,
    amountPaid,
    remainingAmount,
    status,
    dt.iso,
    billId
  );

  return db.get<MonthlyBillRow>(`SELECT * FROM monthly_bills WHERE id = ?`, billId)!;
}

export function ensureMonthlyBillForTenant(
  db: AppDatabase,
  tenantId: number,
  billingMonth: string,
  actor: AuditActor,
  now?: Date
): { bill: MonthlyBillRow; created: boolean } | null {
  const existing = db.get<MonthlyBillRow>(
    `SELECT * FROM monthly_bills WHERE tenant_id = ? AND billing_month = ?`,
    tenantId,
    billingMonth
  );
  if (existing) {
    return { bill: existing, created: false };
  }

  const tenant = db.get<TenantRow>(`SELECT * FROM tenants WHERE id = ?`, tenantId);
  if (!tenant || tenant.status !== 'ACTIVE') {
    return null;
  }

  // Verify unit is OCCUPIED (Rule 20: Vacant units must not generate monthly rent)
  const unit = db.get<{
    id: number;
    occupancy_status: string;
    current_tenant_id: number | null;
    last_meter_reading: number;
  }>(`SELECT id, occupancy_status, current_tenant_id, last_meter_reading FROM units WHERE id = ?`, tenant.unit_id);

  if (!unit || unit.occupancy_status !== 'OCCUPIED' || unit.current_tenant_id !== tenant.id) {
    return null;
  }

  // Rule 5: Mid-month move-in charges full monthly rent (no proration).
  // Only generate for billingMonth >= tenant move_in_month.
  const moveInMonth = tenant.move_in_date.slice(0, 7);
  if (billingMonth < moveInMonth) {
    return null;
  }

  const dt = getBangladeshDateTime(now);
  const baseRent = getEffectiveRentForMonth(db, tenant.id, billingMonth);
  const dueDate = `${billingMonth}-10`;

  let electricityAmount = 0;
  if (tenant.electricity_mode === 'FIXED') {
    electricityAmount = roundMoney(tenant.fixed_electricity_amount);
  }
  const totalPayable = roundMoney(baseRent + electricityAmount);

  const insertBill = db.run(
    `INSERT INTO monthly_bills (
      property_id, unit_id, tenant_id, billing_month, due_date,
      base_rent, electricity_mode, electricity_amount, discount_amount,
      total_payable, amount_paid, remaining_amount, status, generated_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
    tenant.property_id,
    tenant.unit_id,
    tenant.id,
    billingMonth,
    dueDate,
    baseRent,
    tenant.electricity_mode,
    electricityAmount,
    totalPayable,
    totalPayable,
    totalPayable === 0 ? 'PAID' : 'UNPAID',
    dt.iso,
    dt.iso
  );

  const billId = insertBill.lastInsertRowid;

  // Create immutable snapshot record in electricity_bills
  db.run(
    `INSERT INTO electricity_bills (
      monthly_bill_id, property_id, unit_id, tenant_id, billing_month,
      billing_mode, previous_reading, current_reading, units_consumed,
      rate_per_unit, total_bill, entered_by, entered_by_name, entered_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    billId,
    tenant.property_id,
    tenant.unit_id,
    tenant.id,
    billingMonth,
    tenant.electricity_mode,
    tenant.electricity_mode === 'METER' ? unit.last_meter_reading : null,
    null,
    tenant.electricity_mode === 'METER' ? 0 : null,
    tenant.electricity_mode === 'METER' ? tenant.meter_rate_per_unit : null,
    electricityAmount,
    actor.id,
    actor.fullName,
    dt.iso
  );

  const bill = db.get<MonthlyBillRow>(`SELECT * FROM monthly_bills WHERE id = ?`, billId)!;
  return { bill, created: true };
}

export function generateMonthlyRentForMonth(
  db: AppDatabase,
  billingMonth: string,
  actor: AuditActor,
  propertyId?: number,
  now?: Date
): { billingMonth: string; generatedCount: number; skippedCount: number; generatedBillIds: number[] } {
  return db.transaction(() => {
    const query = propertyId
      ? `SELECT t.id FROM tenants t
         INNER JOIN units u ON u.id = t.unit_id
         INNER JOIN properties p ON p.id = t.property_id
         WHERE t.status = 'ACTIVE'
           AND u.occupancy_status = 'OCCUPIED'
           AND u.current_tenant_id = t.id
           AND u.is_active = 1
           AND p.is_active = 1
           AND t.property_id = ?`
      : `SELECT t.id FROM tenants t
         INNER JOIN units u ON u.id = t.unit_id
         INNER JOIN properties p ON p.id = t.property_id
         WHERE t.status = 'ACTIVE'
           AND u.occupancy_status = 'OCCUPIED'
           AND u.current_tenant_id = t.id
           AND u.is_active = 1
           AND p.is_active = 1`;

    const activeTenants = propertyId
      ? db.all<{ id: number }>(query, propertyId)
      : db.all<{ id: number }>(query);

    let generatedCount = 0;
    let skippedCount = 0;
    const generatedBillIds: number[] = [];

    for (const row of activeTenants) {
      const res = ensureMonthlyBillForTenant(db, row.id, billingMonth, actor, now);
      if (res?.created) {
        generatedCount++;
        generatedBillIds.push(res.bill.id);
      } else {
        skippedCount++;
      }
    }

    if (generatedCount > 0) {
      recordAuditLog(db, {
        actor,
        action: 'GENERATE_MONTHLY_RENT',
        entityType: 'monthly_bills',
        propertyId: propertyId ?? null,
        newValue: { billingMonth, generatedCount, skippedCount },
        now,
      });
    }

    return { billingMonth, generatedCount, skippedCount, generatedBillIds };
  });
}

export function changeTenantRent(
  db: AppDatabase,
  input: {
    tenantId: number;
    newRent: number;
    effectiveMonth: string; // YYYY-MM
    effectiveDate?: string; // YYYY-MM-DD
    reason?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const tenant = db.get<TenantRow>(`SELECT * FROM tenants WHERE id = ?`, input.tenantId);
    if (!tenant) {
      throw new Error('Tenant not found');
    }
    if (input.newRent < 0) {
      throw new Error('Monthly rent cannot be negative');
    }

    const effectiveMonth = input.effectiveMonth;
    if (!/^\d{4}-\d{2}$/.test(effectiveMonth)) {
      throw new Error('effectiveMonth must be in YYYY-MM format');
    }
    const effectiveDate = input.effectiveDate ?? `${effectiveMonth}-01`;

    const oldRent = getEffectiveRentForMonth(db, tenant.id, effectiveMonth);
    const newRent = roundMoney(input.newRent);

    const changeInsert = db.run(
      `INSERT INTO rent_changes (
        property_id, unit_id, tenant_id, old_rent, new_rent,
        effective_month, effective_date, reason, changed_by, changed_by_name, changed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tenant.property_id,
      tenant.unit_id,
      tenant.id,
      oldRent,
      newRent,
      effectiveMonth,
      effectiveDate,
      input.reason ?? '',
      actor.id,
      actor.fullName,
      dt.iso
    );

    // Update current rent on tenant & unit ONLY if effectiveMonth <= current month
    // (Future scheduled rent changes will automatically apply when that month arrives!)
    if (effectiveMonth <= dt.month && tenant.status === 'ACTIVE') {
      db.run(
        `UPDATE tenants SET monthly_rent = ?, updated_at = ? WHERE id = ?`,
        newRent,
        dt.iso,
        tenant.id
      );
      db.run(
        `UPDATE units SET monthly_rent = ?, updated_at = ? WHERE id = ?`,
        newRent,
        dt.iso,
        tenant.unit_id
      );
    }

    // Rule 21: Previous months' (< effectiveMonth) rent records must NEVER change.
    // Only bills on or after effectiveMonth that already exist get updated to the new effective rent.
    const futureOrEffectiveBills = db.all<MonthlyBillRow>(
      `SELECT * FROM monthly_bills
       WHERE tenant_id = ? AND billing_month >= ?`,
      tenant.id,
      effectiveMonth
    );
    for (const bill of futureOrEffectiveBills) {
      db.run(
        `UPDATE monthly_bills SET base_rent = ?, updated_at = ? WHERE id = ?`,
        newRent,
        dt.iso,
        bill.id
      );
      recalculateBillTotals(db, bill.id, now);
    }

    recordAuditLog(db, {
      actor,
      action: 'RENT_CHANGE',
      entityType: 'rent_changes',
      entityId: changeInsert.lastInsertRowid,
      propertyId: tenant.property_id,
      tenantId: tenant.id,
      previousValue: { oldRent, effectiveMonth },
      newValue: { newRent, effectiveMonth, effectiveDate, reason: input.reason ?? '' },
      now,
    });

    return db.get(`SELECT * FROM rent_changes WHERE id = ?`, changeInsert.lastInsertRowid);
  });
}

export function setMonthlyElectricityBill(
  db: AppDatabase,
  input: {
    monthlyBillId: number;
    billingMode?: ElectricityMode;
    fixedAmount?: number;
    previousReading?: number;
    currentReading?: number;
    ratePerUnit?: number;
    notes?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const bill = db.get<MonthlyBillRow>(
      `SELECT * FROM monthly_bills WHERE id = ?`,
      input.monthlyBillId
    );
    if (!bill) {
      throw new Error('Monthly bill not found');
    }

    const existingElec = db.get<Record<string, unknown>>(
      `SELECT * FROM electricity_bills WHERE monthly_bill_id = ?`,
      bill.id
    );

    const mode: ElectricityMode = input.billingMode ?? bill.electricity_mode;
    let totalBill = 0;
    let prevReading: number | null = null;
    let currReading: number | null = null;
    let unitsConsumed: number | null = null;
    let ratePerUnit: number | null = null;

    if (mode === 'INCLUDED' || mode === 'NONE') {
      totalBill = 0;
    } else if (mode === 'FIXED') {
      const amt = roundMoney(input.fixedAmount ?? 0);
      if (amt < 0) throw new Error('Fixed electricity amount cannot be negative');
      totalBill = amt;
    } else if (mode === 'METER') {
      if (input.previousReading === undefined || input.currentReading === undefined) {
        throw new Error('Previous and current meter readings are required');
      }
      if (input.currentReading < input.previousReading) {
        throw new Error('Current meter reading cannot be less than previous reading');
      }
      const rate = roundMoney(input.ratePerUnit ?? 0);
      if (rate < 0) throw new Error('Per-unit rate cannot be negative');
      prevReading = roundMoney(input.previousReading);
      currReading = roundMoney(input.currentReading);
      unitsConsumed = roundMoney(currReading - prevReading);
      ratePerUnit = rate;
      totalBill = roundMoney(unitsConsumed * ratePerUnit);

      // Update unit's last_meter_reading for future months (does NOT alter historical bills!)
      db.run(
        `UPDATE units SET last_meter_reading = ?, updated_at = ? WHERE id = ?`,
        currReading,
        dt.iso,
        bill.unit_id
      );
    }

    if (existingElec) {
      db.run(
        `UPDATE electricity_bills
         SET billing_mode = ?,
             previous_reading = ?,
             current_reading = ?,
             units_consumed = ?,
             rate_per_unit = ?,
             total_bill = ?,
             notes = ?,
             entered_by = ?,
             entered_by_name = ?,
             entered_at = ?
         WHERE monthly_bill_id = ?`,
        mode,
        prevReading,
        currReading,
        unitsConsumed,
        ratePerUnit,
        totalBill,
        input.notes ?? '',
        actor.id,
        actor.fullName,
        dt.iso,
        bill.id
      );
    } else {
      db.run(
        `INSERT INTO electricity_bills (
          monthly_bill_id, property_id, unit_id, tenant_id, billing_month,
          billing_mode, previous_reading, current_reading, units_consumed,
          rate_per_unit, total_bill, notes, entered_by, entered_by_name, entered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bill.id,
        bill.property_id,
        bill.unit_id,
        bill.tenant_id,
        bill.billing_month,
        mode,
        prevReading,
        currReading,
        unitsConsumed,
        ratePerUnit,
        totalBill,
        input.notes ?? '',
        actor.id,
        actor.fullName,
        dt.iso
      );
    }

    db.run(
      `UPDATE monthly_bills
       SET electricity_mode = ?, electricity_amount = ?, updated_at = ?
       WHERE id = ?`,
      mode,
      totalBill,
      dt.iso,
      bill.id
    );

    const updatedBill = recalculateBillTotals(db, bill.id, now);
    const updatedElec = db.get(`SELECT * FROM electricity_bills WHERE monthly_bill_id = ?`, bill.id);

    recordAuditLog(db, {
      actor,
      action: 'ELECTRICITY_BILL_UPDATE',
      entityType: 'electricity_bills',
      entityId: bill.id,
      propertyId: bill.property_id,
      tenantId: bill.tenant_id,
      previousValue: existingElec ?? null,
      newValue: updatedElec,
      now,
    });

    return { bill: updatedBill, electricityBill: updatedElec };
  });
}

export function applyDiscountToBill(
  db: AppDatabase,
  input: {
    monthlyBillId: number;
    amount: number;
    reason: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const bill = db.get<MonthlyBillRow>(
      `SELECT * FROM monthly_bills WHERE id = ?`,
      input.monthlyBillId
    );
    if (!bill) {
      throw new Error('Monthly bill not found');
    }
    const amount = roundMoney(input.amount);
    if (amount <= 0) {
      throw new Error('Discount amount must be greater than zero');
    }
    const maxAllowed = roundMoney(bill.base_rent + bill.electricity_amount - bill.discount_amount);
    if (amount > maxAllowed) {
      throw new Error(`Discount cannot exceed remaining billable charges (${maxAllowed})`);
    }

    // Rule 13: Discount recorded separately; NEVER overwrites base_rent!
    const inserted = db.run(
      `INSERT INTO discounts (
        monthly_bill_id, property_id, unit_id, tenant_id, billing_month,
        amount, reason, status, applied_by, applied_by_name, applied_by_role, applied_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
      bill.id,
      bill.property_id,
      bill.unit_id,
      bill.tenant_id,
      bill.billing_month,
      amount,
      input.reason || 'Special discount',
      actor.id,
      actor.fullName,
      actor.role,
      dt.iso
    );

    const updatedBill = recalculateBillTotals(db, bill.id, now);

    recordAuditLog(db, {
      actor,
      action: 'DISCOUNT_APPLIED',
      entityType: 'discounts',
      entityId: inserted.lastInsertRowid,
      propertyId: bill.property_id,
      tenantId: bill.tenant_id,
      previousValue: { discountAmount: bill.discount_amount, totalPayable: bill.total_payable },
      newValue: {
        addedDiscount: amount,
        reason: input.reason || 'Special discount',
        baseRentUnchanged: updatedBill.base_rent,
        newDiscountTotal: updatedBill.discount_amount,
        newTotalPayable: updatedBill.total_payable,
      },
      now,
    });

    return {
      discount: db.get(`SELECT * FROM discounts WHERE id = ?`, inserted.lastInsertRowid),
      bill: updatedBill,
    };
  });
}

export function reverseDiscount(
  db: AppDatabase,
  input: {
    discountId: number;
    reason?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const existing = db.get<Record<string, unknown>>(
      `SELECT * FROM discounts WHERE id = ?`,
      input.discountId
    );
    if (!existing) {
      throw new Error('Discount record not found');
    }
    if (existing.status !== 'ACTIVE') {
      throw new Error('Discount is already reversed');
    }

    const billBefore = db.get<MonthlyBillRow>(
      `SELECT * FROM monthly_bills WHERE id = ?`,
      Number(existing.monthly_bill_id)
    )!;

    // Rule 18: Never permanently delete financial record — mark as REVERSED
    db.run(`UPDATE discounts SET status = 'REVERSED' WHERE id = ?`, input.discountId);

    const updatedBill = recalculateBillTotals(db, billBefore.id, now);

    recordAuditLog(db, {
      actor,
      action: 'DISCOUNT_REVERSED',
      entityType: 'discounts',
      entityId: input.discountId,
      propertyId: billBefore.property_id,
      tenantId: billBefore.tenant_id,
      previousValue: {
        discount: existing,
        totalPayable: billBefore.total_payable,
      },
      newValue: {
        status: 'REVERSED',
        reversalReason: input.reason?.trim() || 'Mistaken discount undone',
        newDiscountTotal: updatedBill.discount_amount,
        newTotalPayable: updatedBill.total_payable,
      },
      now,
    });

    return {
      reversedDiscount: db.get(`SELECT * FROM discounts WHERE id = ?`, input.discountId),
      bill: updatedBill,
    };
  });
}

export function editDiscount(
  db: AppDatabase,
  input: {
    discountId: number;
    newAmount: number;
    newReason?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const existing = db.get<Record<string, unknown>>(
      `SELECT * FROM discounts WHERE id = ?`,
      input.discountId
    );
    if (!existing) {
      throw new Error('Discount record not found');
    }
    if (existing.status !== 'ACTIVE') {
      throw new Error('Only active discounts can be edited');
    }

    const billBefore = db.get<MonthlyBillRow>(
      `SELECT * FROM monthly_bills WHERE id = ?`,
      Number(existing.monthly_bill_id)
    )!;

    const newAmount = roundMoney(input.newAmount);
    if (newAmount <= 0) {
      throw new Error('Discount amount must be greater than zero');
    }

    // Reverse old discount first (preserving original audit trail!)
    db.run(`UPDATE discounts SET status = 'REVERSED' WHERE id = ?`, input.discountId);
    const billAfterRev = recalculateBillTotals(db, billBefore.id, now);

    const maxAllowed = roundMoney(
      billAfterRev.base_rent + billAfterRev.electricity_amount - billAfterRev.discount_amount
    );
    if (newAmount > maxAllowed) {
      throw new Error(`Discount cannot exceed remaining billable charges (${maxAllowed})`);
    }

    const inserted = db.run(
      `INSERT INTO discounts (
        monthly_bill_id, property_id, unit_id, tenant_id, billing_month,
        amount, reason, status, applied_by, applied_by_name, applied_by_role, applied_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
      billBefore.id,
      billBefore.property_id,
      billBefore.unit_id,
      billBefore.tenant_id,
      billBefore.billing_month,
      newAmount,
      input.newReason?.trim() || String(existing.reason || 'Updated discount'),
      actor.id,
      actor.fullName,
      actor.role,
      dt.iso
    );

    const updatedBill = recalculateBillTotals(db, billBefore.id, now);

    recordAuditLog(db, {
      actor,
      action: 'DISCOUNT_EDITED',
      entityType: 'discounts',
      entityId: inserted.lastInsertRowid,
      propertyId: billBefore.property_id,
      tenantId: billBefore.tenant_id,
      previousValue: {
        oldDiscountId: input.discountId,
        oldAmount: existing.amount,
        oldReason: existing.reason,
        oldTotalPayable: billBefore.total_payable,
      },
      newValue: {
        newDiscountId: inserted.lastInsertRowid,
        newAmount,
        newReason: input.newReason?.trim() || String(existing.reason || ''),
        newDiscountTotal: updatedBill.discount_amount,
        newTotalPayable: updatedBill.total_payable,
      },
      now,
    });

    return {
      discount: db.get(`SELECT * FROM discounts WHERE id = ?`, inserted.lastInsertRowid),
      bill: updatedBill,
    };
  });
}

export function previewPaymentAllocation(
  db: AppDatabase,
  tenantId: number,
  amountReceived: number,
  currentMonthOverride?: string,
  now?: Date
): PaymentAllocationPreview {
  const dt = getBangladeshDateTime(now);
  const currentMonth = currentMonthOverride ?? dt.month;
  const amount = roundMoney(amountReceived);
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero');
  }

  // Fetch all open bills <= currentMonth (Rule 8: NO advance rent for future months)
  const openBills = db.all<MonthlyBillRow>(
    `SELECT * FROM monthly_bills
     WHERE tenant_id = ? AND remaining_amount > 0 AND billing_month <= ?
     ORDER BY billing_month ASC`,
    tenantId,
    currentMonth
  );

  // Rule 6 & 7: Current month's rent MUST be adjusted FIRST, followed by previous months' outstanding dues!
  const currentMonthBills = openBills.filter((b) => b.billing_month === currentMonth);
  const previousMonthBills = openBills
    .filter((b) => b.billing_month < currentMonth)
    .sort((a, b) => a.billing_month.localeCompare(b.billing_month));

  const orderedBills = [...currentMonthBills, ...previousMonthBills];

  let remainingMoney = amount;
  const allocations: AllocationPlanItem[] = [];

  for (const bill of orderedBills) {
    if (remainingMoney <= 0) break;
    const toAllocate = roundMoney(Math.min(remainingMoney, bill.remaining_amount));
    if (toAllocate <= 0) continue;
    const remainingAfter = roundMoney(bill.remaining_amount - toAllocate);
    const billStatusAfter: 'PAID' | 'PARTIAL' = remainingAfter <= 0 ? 'PAID' : 'PARTIAL';

    allocations.push({
      monthlyBillId: bill.id,
      billingMonth: bill.billing_month,
      isCurrentMonth: bill.billing_month === currentMonth,
      currentRemaining: bill.remaining_amount,
      allocatedAmount: toAllocate,
      billStatusAfter,
      remainingAfter,
    });
    remainingMoney = roundMoney(remainingMoney - toAllocate);
  }

  const totalAllocatedToBills = roundMoney(amount - remainingMoney);
  // Rule 9: Excess payment MUST be transferred to Security Deposit, NEVER advance rent
  const excessToSecurityDeposit = roundMoney(remainingMoney);

  return {
    tenantId,
    amountReceived: amount,
    currentMonth,
    allocations,
    totalAllocatedToBills,
    excessToSecurityDeposit,
  };
}

function generateSequenceCode(db: AppDatabase, prefix: 'NB' | 'TX'): string {
  const column = prefix === 'NB' ? 'receipt_number' : 'transaction_number';
  const row = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM payments`);
  let seq = (row?.cnt ?? 0) + 1;
  while (true) {
    const candidate = `${prefix}-${String(seq).padStart(4, '0')}`;
    const exists = db.get<{ id: number }>(
      `SELECT id FROM payments WHERE ${column} = ?`,
      candidate
    );
    if (!exists) return candidate;
    seq++;
  }
}

export function collectPayment(
  db: AppDatabase,
  input: {
    tenantId: number;
    amountReceived: number;
    paymentMethod: PaymentMethod;
    bkashTrxId?: string;
    bkashNumber?: string;
    remarks?: string;
    currentMonthOverride?: string;
    adjustedFromPaymentId?: number | null;
    adjustmentReason?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const currentMonth = input.currentMonthOverride ?? dt.month;

    const tenant = db.get<TenantRow>(`SELECT * FROM tenants WHERE id = ?`, input.tenantId);
    if (!tenant) {
      throw new Error('Tenant not found');
    }

    const amount = roundMoney(input.amountReceived);
    if (amount <= 0) {
      throw new Error('Amount received must be greater than zero');
    }

    const method = normalizePaymentMethod(db, input.paymentMethod);
    let normalizedBkashNum = '';
    let refTrxId = '';
    if (method === 'BKASH') {
      if (!input.bkashTrxId?.trim() || !input.bkashNumber?.trim()) {
        throw new Error('bKash Transaction ID and bKash Number are required for bKash payments');
      }
      normalizedBkashNum = validateAndNormalizeBdMobile(input.bkashNumber, 'bKash number');
      refTrxId = input.bkashTrxId.trim();
    } else if (method !== 'CASH') {
      normalizedBkashNum = (input.bkashNumber ?? '').trim();
      refTrxId = (input.bkashTrxId ?? '').trim();
    }

    // Ensure current month bill exists if tenant is active
    if (tenant.status === 'ACTIVE') {
      ensureMonthlyBillForTenant(db, tenant.id, currentMonth, actor, now);
    }

    const plan = previewPaymentAllocation(db, tenant.id, amount, currentMonth, now);
    const receiptNumber = generateSequenceCode(db, 'NB');
    const transactionNumber = generateSequenceCode(db, 'TX');

    const roleForPayment = actor.role === 'ADMIN' ? 'ADMIN' : 'CASHIER';

    const paymentInsert = db.run(
      `INSERT INTO payments (
        receipt_number, transaction_number, property_id, unit_id, tenant_id,
        amount_received, payment_method, bkash_trx_id, bkash_number,
        payment_date, payment_time, payment_timestamp,
        entered_by, entered_by_name, entered_by_role,
        remarks, status, adjusted_from_payment_id, adjustment_reason,
        excess_to_deposit, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
      receiptNumber,
      transactionNumber,
      tenant.property_id,
      tenant.unit_id,
      tenant.id,
      amount,
      method,
      refTrxId,
      normalizedBkashNum,
      dt.date,
      dt.time,
      dt.iso,
      actor.id,
      actor.fullName,
      roleForPayment,
      input.remarks ?? '',
      input.adjustedFromPaymentId ?? null,
      input.adjustmentReason ?? '',
      plan.excessToSecurityDeposit,
      dt.iso
    );

    const paymentId = paymentInsert.lastInsertRowid;

    // Persist payment allocations & update each bill
    let order = 1;
    for (const item of plan.allocations) {
      db.run(
        `INSERT INTO payment_allocations (
          payment_id, monthly_bill_id, billing_month, allocated_amount,
          bill_status_after, allocation_order, is_reversed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
        paymentId,
        item.monthlyBillId,
        item.billingMonth,
        item.allocatedAmount,
        item.billStatusAfter,
        order++,
        dt.iso
      );
      recalculateBillTotals(db, item.monthlyBillId, now);
    }

    // Rule 9: Any excess payment MUST be transferred to Security Deposit automatically
    let depositTxId: number | null = null;
    if (plan.excessToSecurityDeposit > 0) {
      const depInsert = db.run(
        `INSERT INTO security_deposit_transactions (
          property_id, unit_id, tenant_id, transaction_type, amount,
          payment_method, bkash_trx_id, bkash_number, reference_payment_id,
          transaction_date, transaction_time, notes,
          entered_by, entered_by_name, entered_by_role, created_at
        ) VALUES (?, ?, ?, 'OVERPAYMENT_TRANSFER', ?, 'SYSTEM', '', '', ?, ?, ?, ?, ?, ?, ?, ?)`,
        tenant.property_id,
        tenant.unit_id,
        tenant.id,
        plan.excessToSecurityDeposit,
        paymentId,
        dt.date,
        dt.time,
        `Auto-transferred excess from payment ${receiptNumber}`,
        actor.id,
        actor.fullName,
        roleForPayment,
        dt.iso
      );
      depositTxId = depInsert.lastInsertRowid;
    }

    const payment = db.get(`SELECT * FROM payments WHERE id = ?`, paymentId);

    recordAuditLog(db, {
      actor,
      action: input.adjustedFromPaymentId ? 'PAYMENT_ADJUSTED_ENTRY' : 'PAYMENT_COLLECTED',
      entityType: 'payments',
      entityId: paymentId,
      propertyId: tenant.property_id,
      tenantId: tenant.id,
      newValue: {
        receiptNumber,
        transactionNumber,
        amountReceived: amount,
        paymentMethod: input.paymentMethod,
        enteredByRole: roleForPayment,
        allocations: plan.allocations,
        excessToSecurityDeposit: plan.excessToSecurityDeposit,
        depositTxId,
      },
      now,
    });

    return {
      payment,
      allocations: plan.allocations,
      excessToSecurityDeposit: plan.excessToSecurityDeposit,
      receipt: getPosReceiptData(db, paymentId),
    };
  });
}

export function correctOrReversePayment(
  db: AppDatabase,
  input: {
    paymentId: number;
    reason: string;
    correctedAmount?: number;
    correctedPaymentMethod?: PaymentMethod;
    correctedBkashTrxId?: string;
    correctedBkashNumber?: string;
    correctedRemarks?: string;
    currentMonthOverride?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const original = db.get<Record<string, unknown>>(
      `SELECT * FROM payments WHERE id = ?`,
      input.paymentId
    );
    if (!original) {
      throw new Error('Payment not found');
    }
    if (original.status !== 'ACTIVE') {
      throw new Error('Only active payments can be corrected or reversed');
    }
    if (!input.reason?.trim()) {
      throw new Error('A reason is required for payment correction/reversal');
    }

    const isAdjustment = input.correctedAmount !== undefined && input.correctedAmount > 0;
    const newStatus = isAdjustment ? 'ADJUSTED' : 'REVERSED';

    // Rule 18: NEVER permanently delete original payment record!
    db.run(
      `UPDATE payments SET status = ?, adjustment_reason = ? WHERE id = ?`,
      newStatus,
      input.reason.trim(),
      input.paymentId
    );

    // Reverse allocations and recalculate affected bills
    const origAllocations = db.all<{ id: number; monthly_bill_id: number }>(
      `SELECT id, monthly_bill_id FROM payment_allocations WHERE payment_id = ? AND is_reversed = 0`,
      input.paymentId
    );
    db.run(
      `UPDATE payment_allocations SET is_reversed = 1 WHERE payment_id = ?`,
      input.paymentId
    );
    for (const alloc of origAllocations) {
      recalculateBillTotals(db, alloc.monthly_bill_id, now);
    }

    // Reverse any auto-transferred excess security deposit cleanly (append-only reversal row)
    const excessAmount = Number(original.excess_to_deposit ?? 0);
    if (excessAmount > 0) {
      db.run(
        `INSERT INTO security_deposit_transactions (
          property_id, unit_id, tenant_id, transaction_type, amount,
          payment_method, reference_payment_id, transaction_date, transaction_time,
          notes, entered_by, entered_by_name, entered_by_role, created_at
        ) VALUES (?, ?, ?, 'REVERSAL', ?, 'SYSTEM', ?, ?, ?, ?, ?, ?, ?, ?)`,
        original.property_id,
        original.unit_id,
        original.tenant_id,
        excessAmount,
        input.paymentId,
        dt.date,
        dt.time,
        `Reversal of overpayment transfer from ${original.receipt_number}: ${input.reason.trim()}`,
        actor.id,
        actor.fullName,
        actor.role,
        dt.iso
      );
    }

    let replacementResult = null;
    if (isAdjustment) {
      replacementResult = collectPayment(
        db,
        {
          tenantId: Number(original.tenant_id),
          amountReceived: input.correctedAmount!,
          paymentMethod:
            input.correctedPaymentMethod ?? (original.payment_method as PaymentMethod),
          bkashTrxId: input.correctedBkashTrxId ?? String(original.bkash_trx_id ?? ''),
          bkashNumber: input.correctedBkashNumber ?? String(original.bkash_number ?? ''),
          remarks: input.correctedRemarks ?? String(original.remarks ?? ''),
          currentMonthOverride: input.currentMonthOverride,
          adjustedFromPaymentId: input.paymentId,
          adjustmentReason: input.reason.trim(),
        },
        actor,
        now
      );
    }

    recordAuditLog(db, {
      actor,
      action: isAdjustment ? 'PAYMENT_ADJUSTED' : 'PAYMENT_REVERSED',
      entityType: 'payments',
      entityId: input.paymentId,
      propertyId: Number(original.property_id),
      tenantId: Number(original.tenant_id),
      previousValue: original,
      newValue: {
        status: newStatus,
        reason: input.reason.trim(),
        replacementPaymentId: replacementResult
          ? (replacementResult.payment as Record<string, unknown>).id
          : null,
      },
      now,
    });

    return {
      originalPayment: db.get(`SELECT * FROM payments WHERE id = ?`, input.paymentId),
      replacementPayment: replacementResult?.payment ?? null,
      receipt: replacementResult?.receipt ?? null,
    };
  });
}

export function getPosReceiptData(db: AppDatabase, paymentId: number) {
  const row = db.get<{
    id: number;
    receipt_number: string;
    property_id: number;
    property_name: string;
    property_address: string;
    unit_number: string;
    unit_type: string;
    tenant_id: number;
    tenant_name: string;
    payment_date: string;
    payment_time: string;
    remarks: string;
    status: string;
    excess_to_deposit: number;
  }>(
    `SELECT p.id, p.receipt_number, p.property_id,
            pr.name AS property_name, pr.address AS property_address,
            u.unit_number, u.unit_type,
            p.tenant_id, t.name AS tenant_name,
            p.payment_date, p.payment_time, p.remarks, p.status, p.excess_to_deposit
     FROM payments p
     INNER JOIN properties pr ON pr.id = p.property_id
     INNER JOIN units u ON u.id = p.unit_id
     INNER JOIN tenants t ON t.id = p.tenant_id
     WHERE p.id = ?`,
    paymentId
  );

  if (!row) {
    throw new Error('Payment receipt not found');
  }

  const allocations = db.all<{
    billing_month: string;
    bill_status_after: 'PAID' | 'PARTIAL';
  }>(
    `SELECT billing_month, bill_status_after
     FROM payment_allocations
     WHERE payment_id = ?
     ORDER BY allocation_order ASC`,
    paymentId
  );

  const printLogs = db.all<{
    id: number;
    print_type: string;
    paper_size: string;
    printed_by_name: string;
    printed_at: string;
  }>(
    `SELECT id, print_type, paper_size, printed_by_name, printed_at
     FROM receipt_print_logs
     WHERE payment_id = ?
     ORDER BY id DESC`,
    paymentId
  );

  const months = allocations.map((a) => ({
    billingMonth: a.billing_month,
    status: a.bill_status_after,
  }));

  const overallStatus: 'PAID' | 'PARTIAL' =
    months.length > 0 && months.every((m) => m.status === 'PAID') ? 'PAID' : months.length === 0 && row.excess_to_deposit > 0 ? 'PAID' : 'PARTIAL';

  // Rule 16 (CRITICAL): POS Receipt MUST NEVER contain ANY monetary figure!
  return {
    paymentId: row.id,
    receiptNumber: row.receipt_number,
    propertyName: row.property_name,
    propertyAddress: row.property_address,
    unitNumber: row.unit_number,
    unitType: row.unit_type,
    tenantName: row.tenant_name,
    paymentDate: row.payment_date,
    paymentTime: row.payment_time,
    paidMonths: months,
    paymentStatus: overallStatus,
    remarks: row.remarks,
    recordStatus: row.status,
    printCount: printLogs.length,
    printLogs,
  };
}

export function logReceiptPrint(
  db: AppDatabase,
  paymentId: number,
  paperSize: '58mm' | '80mm',
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const payment = db.get<{
      id: number;
      receipt_number: string;
      property_id: number;
      tenant_id: number;
    }>(`SELECT id, receipt_number, property_id, tenant_id FROM payments WHERE id = ?`, paymentId);
    if (!payment) {
      throw new Error('Payment not found');
    }

    const existingPrints = db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM receipt_print_logs WHERE payment_id = ?`,
      paymentId
    );
    const printType: 'ORIGINAL' | 'REPRINT' =
      (existingPrints?.cnt ?? 0) === 0 ? 'ORIGINAL' : 'REPRINT';

    const insert = db.run(
      `INSERT INTO receipt_print_logs (
        payment_id, receipt_number, property_id, tenant_id,
        print_type, paper_size, printed_by, printed_by_name, printed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      payment.id,
      payment.receipt_number,
      payment.property_id,
      payment.tenant_id,
      printType,
      paperSize,
      actor.id,
      actor.fullName,
      dt.iso
    );

    recordAuditLog(db, {
      actor,
      action: printType === 'ORIGINAL' ? 'RECEIPT_PRINTED' : 'RECEIPT_REPRINTED',
      entityType: 'receipt_print_logs',
      entityId: insert.lastInsertRowid,
      propertyId: payment.property_id,
      tenantId: payment.tenant_id,
      newValue: {
        receiptNumber: payment.receipt_number,
        printType,
        paperSize,
      },
      now,
    });

    return {
      printLogId: insert.lastInsertRowid,
      printType,
      receipt: getPosReceiptData(db, paymentId),
    };
  });
}

export function getTenantSecurityDepositSummary(db: AppDatabase, tenantId: number) {
  const rows = db.all<{
    id: number;
    transaction_type: string;
    amount: number;
    payment_method: string;
    bkash_trx_id: string;
    bkash_number: string;
    reference_payment_id: number | null;
    transaction_date: string;
    transaction_time: string;
    notes: string;
    entered_by_name: string;
    entered_by_role: string;
    created_at: string;
  }>(
    `SELECT * FROM security_deposit_transactions
     WHERE tenant_id = ?
     ORDER BY id ASC`,
    tenantId
  );

  let openingDeposit = 0;
  let additionalDeposit = 0;
  let overpaymentTransfers = 0;
  let totalRefunded = 0;
  let totalReversals = 0;

  for (const r of rows) {
    if (r.transaction_type === 'OPENING') openingDeposit += r.amount;
    else if (r.transaction_type === 'ADDITIONAL') additionalDeposit += r.amount;
    else if (r.transaction_type === 'OVERPAYMENT_TRANSFER') overpaymentTransfers += r.amount;
    else if (r.transaction_type === 'REFUND') totalRefunded += r.amount;
    else if (r.transaction_type === 'REVERSAL') totalReversals += r.amount;
  }

  const currentBalance = roundMoney(
    openingDeposit + additionalDeposit + overpaymentTransfers - totalRefunded - totalReversals
  );

  return {
    tenantId,
    openingDeposit: roundMoney(openingDeposit),
    additionalDeposit: roundMoney(additionalDeposit),
    overpaymentTransfers: roundMoney(overpaymentTransfers),
    totalRefunded: roundMoney(totalRefunded),
    totalReversals: roundMoney(totalReversals),
    currentBalance: Math.max(0, currentBalance),
    transactions: rows.reverse(),
  };
}

export function addSecurityDeposit(
  db: AppDatabase,
  input: {
    tenantId: number;
    amount: number;
    transactionType: 'OPENING' | 'ADDITIONAL';
    paymentMethod?: PaymentMethod;
    bkashTrxId?: string;
    bkashNumber?: string;
    notes?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const tenant = db.get<TenantRow>(`SELECT * FROM tenants WHERE id = ?`, input.tenantId);
    if (!tenant) throw new Error('Tenant not found');
    const amount = roundMoney(input.amount);
    if (amount <= 0) throw new Error('Deposit amount must be greater than zero');

    const method = normalizePaymentMethod(db, input.paymentMethod);
    let normalizedBkashNum = '';
    let refTrxId = '';
    if (method === 'BKASH') {
      if (!input.bkashTrxId?.trim() || !input.bkashNumber?.trim()) {
        throw new Error('bKash Transaction ID and Number are required');
      }
      normalizedBkashNum = validateAndNormalizeBdMobile(input.bkashNumber, 'bKash number');
      refTrxId = input.bkashTrxId.trim();
    } else if (method !== 'CASH') {
      normalizedBkashNum = (input.bkashNumber ?? '').trim();
      refTrxId = (input.bkashTrxId ?? '').trim();
    }

    const res = db.run(
      `INSERT INTO security_deposit_transactions (
        property_id, unit_id, tenant_id, transaction_type, amount,
        payment_method, bkash_trx_id, bkash_number,
        transaction_date, transaction_time, notes,
        entered_by, entered_by_name, entered_by_role, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tenant.property_id,
      tenant.unit_id,
      tenant.id,
      input.transactionType,
      amount,
      method,
      refTrxId,
      normalizedBkashNum,
      dt.date,
      dt.time,
      input.notes ?? '',
      actor.id,
      actor.fullName,
      actor.role,
      dt.iso
    );

    recordAuditLog(db, {
      actor,
      action:
        input.transactionType === 'OPENING'
          ? 'SECURITY_DEPOSIT_OPENING'
          : 'SECURITY_DEPOSIT_ADDED',
      entityType: 'security_deposit_transactions',
      entityId: res.lastInsertRowid,
      propertyId: tenant.property_id,
      tenantId: tenant.id,
      newValue: { amount, transactionType: input.transactionType, paymentMethod: method },
      now,
    });

    return getTenantSecurityDepositSummary(db, tenant.id);
  });
}

export function refundSecurityDeposit(
  db: AppDatabase,
  input: {
    tenantId: number;
    amount: number;
    paymentMethod?: PaymentMethod;
    bkashTrxId?: string;
    bkashNumber?: string;
    notes?: string;
  },
  actor: AuditActor,
  now?: Date
) {
  // Rule 12: Only Super Admin/Owner may refund a security deposit!
  if (actor.role !== 'ADMIN') {
    throw new Error('FORBIDDEN: Only Admin can refund security deposits');
  }

  return db.transaction(() => {
    const dt = getBangladeshDateTime(now);
    const tenant = db.get<TenantRow>(`SELECT * FROM tenants WHERE id = ?`, input.tenantId);
    if (!tenant) throw new Error('Tenant not found');

    const summaryBefore = getTenantSecurityDepositSummary(db, tenant.id);
    const amount = roundMoney(input.amount);
    if (amount <= 0) throw new Error('Refund amount must be greater than zero');
    if (amount > summaryBefore.currentBalance) {
      throw new Error(
        `Refund amount (${amount}) cannot exceed current security deposit balance (${summaryBefore.currentBalance})`
      );
    }

    const method = normalizePaymentMethod(db, input.paymentMethod);
    let normalizedRefundBkash = '';
    let refundTrx = '';
    if (method === 'BKASH') {
      if (input.bkashNumber?.trim()) {
        normalizedRefundBkash = validateAndNormalizeBdMobile(input.bkashNumber, 'bKash number');
      }
      refundTrx = (input.bkashTrxId ?? '').trim();
    } else if (method !== 'CASH') {
      normalizedRefundBkash = (input.bkashNumber ?? '').trim();
      refundTrx = (input.bkashTrxId ?? '').trim();
    }
    const res = db.run(
      `INSERT INTO security_deposit_transactions (
        property_id, unit_id, tenant_id, transaction_type, amount,
        payment_method, bkash_trx_id, bkash_number,
        transaction_date, transaction_time, notes,
        entered_by, entered_by_name, entered_by_role, created_at
      ) VALUES (?, ?, ?, 'REFUND', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tenant.property_id,
      tenant.unit_id,
      tenant.id,
      amount,
      method,
      refundTrx,
      normalizedRefundBkash,
      dt.date,
      dt.time,
      input.notes ?? 'Manual deposit refund by Admin',
      actor.id,
      actor.fullName,
      actor.role,
      dt.iso
    );

    const summaryAfter = getTenantSecurityDepositSummary(db, tenant.id);

    recordAuditLog(db, {
      actor,
      action: 'SECURITY_DEPOSIT_REFUNDED',
      entityType: 'security_deposit_transactions',
      entityId: res.lastInsertRowid,
      propertyId: tenant.property_id,
      tenantId: tenant.id,
      previousValue: { depositBalance: summaryBefore.currentBalance },
      newValue: {
        refundAmount: amount,
        depositBalance: summaryAfter.currentBalance,
        notes: input.notes ?? '',
      },
      now,
    });

    return summaryAfter;
  });
}

export function getTenantLedger(db: AppDatabase, tenantId: number, now?: Date) {
  const dt = getBangladeshDateTime(now);
  const tenant = db.get<Record<string, unknown>>(
    `SELECT t.*, p.name AS property_name, u.unit_number, u.unit_type, u.last_meter_reading
     FROM tenants t
     INNER JOIN properties p ON p.id = t.property_id
     INNER JOIN units u ON u.id = t.unit_id
     WHERE t.id = ?`,
    tenantId
  );
  if (!tenant) {
    throw new Error('Tenant not found');
  }

  const bills = db.all<MonthlyBillRow & {
    previous_reading: number | null;
    current_reading: number | null;
    units_consumed: number | null;
    rate_per_unit: number | null;
  }>(
    `SELECT mb.*, eb.previous_reading, eb.current_reading, eb.units_consumed, eb.rate_per_unit
     FROM monthly_bills mb
     LEFT JOIN electricity_bills eb ON eb.monthly_bill_id = mb.id
     WHERE mb.tenant_id = ?
     ORDER BY mb.billing_month DESC`,
    tenantId
  );

  const payments = db.all<Record<string, unknown>>(
    `SELECT * FROM payments
     WHERE tenant_id = ?
     ORDER BY id DESC`,
    tenantId
  );

  const rentChanges = db.all<Record<string, unknown>>(
    `SELECT * FROM rent_changes
     WHERE tenant_id = ?
     ORDER BY effective_month DESC, id DESC`,
    tenantId
  );

  const discounts = db.all<Record<string, unknown>>(
    `SELECT * FROM discounts
     WHERE tenant_id = ?
     ORDER BY id DESC`,
    tenantId
  );

  const electricityBills = db.all<Record<string, unknown>>(
    `SELECT * FROM electricity_bills
     WHERE tenant_id = ?
     ORDER BY billing_month DESC, id DESC`,
    tenantId
  );

  const deposit = getTenantSecurityDepositSummary(db, tenantId);

  let totalOutstanding = 0;
  let previousMonthsDue = 0;
  let currentMonthDue = 0;
  let overdueMonthsCount = 0;

  const enrichedBills = bills.map((b) => {
    const isOverdue = b.remaining_amount > 0 && dt.date > b.due_date;
    if (b.remaining_amount > 0) {
      totalOutstanding += b.remaining_amount;
      if (b.billing_month < dt.month) {
        previousMonthsDue += b.remaining_amount;
      } else if (b.billing_month === dt.month) {
        currentMonthDue += b.remaining_amount;
      }
      if (isOverdue) {
        overdueMonthsCount++;
      }
    }
    return {
      ...b,
      isOverdue,
    };
  });

  const lastActivePayment = payments.find((p) => p.status === 'ACTIVE') ?? null;

  return {
    tenant,
    summary: {
      currentMonth: dt.month,
      currentMonthDue: roundMoney(currentMonthDue),
      previousMonthsDue: roundMoney(previousMonthsDue),
      totalOutstanding: roundMoney(totalOutstanding),
      overdueMonthsCount,
      lastPaymentDate: lastActivePayment ? String(lastActivePayment.payment_date) : null,
      securityDepositBalance: deposit.currentBalance,
    },
    bills: enrichedBills,
    electricityBills,
    payments,
    rentChanges,
    discounts,
    deposit,
  };
}

export function getUnitVisualStatus(
  db: AppDatabase,
  unitId: number,
  now?: Date
): {
  visualStatus: 'GREEN' | 'BLUE' | 'RED' | 'GREY';
  isOverdue: boolean;
  isWithinGracePeriod: boolean;
  currentMonthDue: number;
  previousMonthsDue: number;
  totalOutstanding: number;
  currentMonthBillStatus: 'PAID' | 'PARTIAL' | 'UNPAID' | null;
} {
  const dt = getBangladeshDateTime(now);
  const unit = db.get<{
    id: number;
    occupancy_status: 'OCCUPIED' | 'VACANT';
    current_tenant_id: number | null;
  }>(`SELECT id, occupancy_status, current_tenant_id FROM units WHERE id = ?`, unitId);

  if (!unit || unit.occupancy_status === 'VACANT' || !unit.current_tenant_id) {
    return {
      visualStatus: 'GREY',
      isOverdue: false,
      isWithinGracePeriod: false,
      currentMonthDue: 0,
      previousMonthsDue: 0,
      totalOutstanding: 0,
      currentMonthBillStatus: null,
    };
  }

  const bills = db.all<MonthlyBillRow>(
    `SELECT * FROM monthly_bills WHERE tenant_id = ? AND billing_month <= ? ORDER BY billing_month DESC`,
    unit.current_tenant_id,
    dt.month
  );

  const currentBill = bills.find((b) => b.billing_month === dt.month) ?? null;
  const previousDue = roundMoney(
    bills
      .filter((b) => b.billing_month < dt.month && b.remaining_amount > 0)
      .reduce((sum, b) => sum + b.remaining_amount, 0)
  );
  const currentDue = roundMoney(currentBill?.remaining_amount ?? 0);
  const totalOutstanding = roundMoney(currentDue + previousDue);

  const currentOverdue = currentBill ? currentBill.remaining_amount > 0 && dt.date > currentBill.due_date : false;
  const hasPreviousDue = previousDue > 0;
  const isOverdue = currentOverdue || hasPreviousDue;

  // Determine strict SRS visual color:
  // Green: Occupied and fully paid
  // Blue: Partially paid (remains Blue even after 10th, WITH overdue warning!)
  // Red: Unpaid and overdue (or unpaid)
  let visualStatus: 'GREEN' | 'BLUE' | 'RED' = 'GREEN';
  let isWithinGracePeriod = false;

  if (totalOutstanding <= 0) {
    visualStatus = 'GREEN';
  } else if (
    currentBill?.status === 'PARTIAL' ||
    (currentBill?.status === 'PAID' && hasPreviousDue) ||
    bills.some((b) => b.status === 'PARTIAL')
  ) {
    // Partially paid -> ALWAYS BLUE (with isOverdue flag if past due date!)
    visualStatus = 'BLUE';
  } else {
    // Unpaid
    visualStatus = 'RED';
    if (!isOverdue && dt.dayOfMonth <= 10) {
      isWithinGracePeriod = true;
    }
  }

  return {
    visualStatus,
    isOverdue,
    isWithinGracePeriod,
    currentMonthDue: currentDue,
    previousMonthsDue: previousDue,
    totalOutstanding,
    currentMonthBillStatus: currentBill?.status ?? null,
  };
}
