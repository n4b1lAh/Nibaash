import ExcelJS from 'exceljs';
import { AppDatabase, getBangladeshDateTime, roundMoney } from '../db/database.js';
import { compareByFloorAndUnit } from '../utils/unitSort.js';

export type ReportType =
  | 'daily_collection'
  | 'monthly_collection'
  | 'total_outstanding_due'
  | 'previous_month_due'
  | 'property_wise_income'
  | 'cash_collection'
  | 'bkash_collection'
  | 'security_deposit'
  | 'expense'
  | 'salary_expense'
  | 'discount'
  | 'profit_loss'
  | 'tenant_due_history'
  | 'payment_receipt_history'
  | 'cashier_wise_collection';

export interface ReportFilter {
  propertyId?: number;
  startDate?: string;
  endDate?: string;
  month?: string;
  search?: string;
}

export interface ReportResult {
  reportType: ReportType;
  title: string;
  generatedAt: string;
  filters: ReportFilter;
  columns: Array<{ key: string; label: string; isCurrency?: boolean }>;
  rows: Array<Record<string, unknown>>;
  summary: Record<string, number | string>;
}

export function getDashboardOverview(
  db: AppDatabase,
  propertyId?: number,
  now?: Date
) {
  const dt = getBangladeshDateTime(now);
  const currentMonth = dt.month;
  const propClause = propertyId ? ` AND property_id = ?` : '';
  const propParams = propertyId ? [propertyId] : [];

  const totalProperties = propertyId
    ? 1
    : (db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM properties WHERE is_active = 1`)?.cnt ?? 0);

  const unitCounts = db.get<{ occupied: number; vacant: number; total: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN occupancy_status = 'OCCUPIED' THEN 1 ELSE 0 END), 0) AS occupied,
       COALESCE(SUM(CASE WHEN occupancy_status = 'VACANT' THEN 1 ELSE 0 END), 0) AS vacant,
       COUNT(*) AS total
     FROM units
     WHERE is_active = 1${propClause}`,
    ...propParams
  ) ?? { occupied: 0, vacant: 0, total: 0 };

  const currentMonthRentRow = db.get<{
    base_rent: number;
    electricity: number;
    discount: number;
    total_payable: number;
    collected_for_month: number;
    remaining_for_month: number;
  }>(
    `SELECT
       COALESCE(SUM(base_rent), 0) AS base_rent,
       COALESCE(SUM(electricity_amount), 0) AS electricity,
       COALESCE(SUM(discount_amount), 0) AS discount,
       COALESCE(SUM(total_payable), 0) AS total_payable,
       COALESCE(SUM(amount_paid), 0) AS collected_for_month,
       COALESCE(SUM(remaining_amount), 0) AS remaining_for_month
     FROM monthly_bills
     WHERE billing_month = ?${propClause}`,
    currentMonth,
    ...propParams
  );

  // Total Collection this month (rental payments collected, EXCLUDING excess transferred to Security Deposit!)
  const monthCollectionRow = db.get<{
    gross_received: number;
    rental_collection: number;
    cash_collection: number;
    bkash_collection: number;
    excess_to_deposit: number;
  }>(
    `SELECT
       COALESCE(SUM(amount_received), 0) AS gross_received,
       COALESCE(SUM(amount_received - excess_to_deposit), 0) AS rental_collection,
       COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount_received ELSE 0 END), 0) AS cash_collection,
       COALESCE(SUM(CASE WHEN payment_method = 'BKASH' THEN amount_received ELSE 0 END), 0) AS bkash_collection,
       COALESCE(SUM(excess_to_deposit), 0) AS excess_to_deposit
     FROM payments
     WHERE status = 'ACTIVE' AND substr(payment_date, 1, 7) = ?${propClause}`,
    currentMonth,
    ...propParams
  );

  const todayCollectionRow = db.get<{
    today_total: number;
    today_cash: number;
    today_bkash: number;
  }>(
    `SELECT
       COALESCE(SUM(amount_received), 0) AS today_total,
       COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount_received ELSE 0 END), 0) AS today_cash,
       COALESCE(SUM(CASE WHEN payment_method = 'BKASH' THEN amount_received ELSE 0 END), 0) AS today_bkash
     FROM payments
     WHERE status = 'ACTIVE' AND payment_date = ?${propClause}`,
    dt.date,
    ...propParams
  );

  const totalDueRow = db.get<{ total_due: number; prev_due: number }>(
    `SELECT
       COALESCE(SUM(remaining_amount), 0) AS total_due,
       COALESCE(SUM(CASE WHEN billing_month < ? THEN remaining_amount ELSE 0 END), 0) AS prev_due
     FROM monthly_bills
     WHERE remaining_amount > 0 AND billing_month <= ?${propClause}`,
    currentMonth,
    currentMonth,
    ...propParams
  );

  // Security Deposit Held (completely separate from rental income!)
  const depositRow = db.get<{ held: number }>(
    `SELECT COALESCE(SUM(
       CASE
         WHEN transaction_type IN ('OPENING', 'ADDITIONAL', 'OVERPAYMENT_TRANSFER') THEN amount
         WHEN transaction_type IN ('REFUND', 'REVERSAL') THEN -amount
         ELSE 0
       END
     ), 0) AS held
     FROM security_deposit_transactions
     WHERE 1=1${propClause}`,
    ...propParams
  );

  const expenseRow = db.get<{
    month_expenses: number;
    month_salary: number;
    total_expenses: number;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN substr(expense_date, 1, 7) = ? THEN amount ELSE 0 END), 0) AS month_expenses,
       COALESCE(SUM(CASE WHEN substr(expense_date, 1, 7) = ? AND category = 'SALARY' THEN amount ELSE 0 END), 0) AS month_salary,
       COALESCE(SUM(amount), 0) AS total_expenses
     FROM expenses
     WHERE status = 'ACTIVE'${propClause}`,
    currentMonth,
    currentMonth,
    ...propParams
  );

  // Property-wise breakdown for Admin combined overview
  const propertyBreakdown = db.all<Record<string, unknown>>(
    `SELECT
       p.id, p.name, p.address,
       (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1 AND u.occupancy_status = 'OCCUPIED') AS occupied_units,
       (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1 AND u.occupancy_status = 'VACANT') AS vacant_units,
       COALESCE((SELECT SUM(mb.total_payable) FROM monthly_bills mb WHERE mb.property_id = p.id AND mb.billing_month = ?), 0) AS current_month_rent,
       COALESCE((SELECT SUM(pay.amount_received - pay.excess_to_deposit) FROM payments pay WHERE pay.property_id = p.id AND pay.status = 'ACTIVE' AND substr(pay.payment_date, 1, 7) = ?), 0) AS current_month_collection,
       COALESCE((SELECT SUM(mb.remaining_amount) FROM monthly_bills mb WHERE mb.property_id = p.id AND mb.remaining_amount > 0 AND mb.billing_month <= ?), 0) AS total_outstanding_due,
       COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.property_id = p.id AND e.status = 'ACTIVE' AND substr(e.expense_date, 1, 7) = ?), 0) AS current_month_expenses
     FROM properties p
     WHERE p.is_active = 1 ${propertyId ? 'AND p.id = ?' : ''}
     ORDER BY p.id ASC`,
    ...(propertyId
      ? [currentMonth, currentMonth, currentMonth, currentMonth, propertyId]
      : [currentMonth, currentMonth, currentMonth, currentMonth])
  );

  const backupAlert = db.get<{ value: string }>(
    `SELECT value FROM system_settings WHERE key = 'backup_last_failure_alert'`
  )?.value;

  return {
    currentMonth,
    todayDate: dt.date,
    kpis: {
      totalProperties,
      occupiedUnits: unitCounts.occupied,
      vacantUnits: unitCounts.vacant,
      totalUnits: unitCounts.total,
      currentMonthOriginalRent: roundMoney(currentMonthRentRow?.base_rent ?? 0),
      currentMonthElectricity: roundMoney(currentMonthRentRow?.electricity ?? 0),
      currentMonthDiscounts: roundMoney(currentMonthRentRow?.discount ?? 0),
      currentMonthTotalRent: roundMoney(currentMonthRentRow?.total_payable ?? 0),
      totalCollection: roundMoney(monthCollectionRow?.rental_collection ?? 0),
      grossCollectionReceived: roundMoney(monthCollectionRow?.gross_received ?? 0),
      monthCashCollection: roundMoney(monthCollectionRow?.cash_collection ?? 0),
      monthBkashCollection: roundMoney(monthCollectionRow?.bkash_collection ?? 0),
      todayCollection: roundMoney(todayCollectionRow?.today_total ?? 0),
      todayCashCollection: roundMoney(todayCollectionRow?.today_cash ?? 0),
      todayBkashCollection: roundMoney(todayCollectionRow?.today_bkash ?? 0),
      totalOutstandingDue: roundMoney(totalDueRow?.total_due ?? 0),
      previousMonthOutstandingDue: roundMoney(totalDueRow?.prev_due ?? 0),
      totalSecurityDepositHeld: Math.max(0, roundMoney(depositRow?.held ?? 0)),
      totalExpenses: roundMoney(expenseRow?.month_expenses ?? 0),
      salaryExpenses: roundMoney(expenseRow?.month_salary ?? 0),
      allTimeExpenses: roundMoney(expenseRow?.total_expenses ?? 0),
    },
    propertyBreakdown,
    backupFailureAlert: backupAlert || null,
  };
}

export function getDueReminders(
  db: AppDatabase,
  filter: { propertyId?: number; search?: string },
  now?: Date
) {
  const dt = getBangladeshDateTime(now);
  const params: unknown[] = [dt.month];
  let where = `WHERE mb.remaining_amount > 0 AND mb.billing_month <= ?`;

  if (filter.propertyId) {
    where += ` AND mb.property_id = ?`;
    params.push(filter.propertyId);
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim().toLowerCase()}%`;
    where += ` AND (LOWER(t.name) LIKE ? OR LOWER(t.mobile) LIKE ? OR LOWER(p.name) LIKE ? OR LOWER(u.unit_number) LIKE ?)`;
    params.push(q, q, q, q);
  }

  const rows = db.all<{
    tenant_id: number;
    tenant_name: string;
    mobile: string;
    tenant_status: string;
    property_id: number;
    property_name: string;
    floor: string;
    unit_number: string;
    outstanding_months_csv: string;
    outstanding_months_count: number;
    total_due: number;
    oldest_due_date: string;
    last_payment_date: string | null;
  }>(
    `SELECT
       t.id AS tenant_id,
       t.name AS tenant_name,
       t.mobile,
       t.status AS tenant_status,
       p.id AS property_id,
       p.name AS property_name,
       u.floor AS floor,
       u.unit_number,
       GROUP_CONCAT(mb.billing_month, ', ') AS outstanding_months_csv,
       COUNT(mb.id) AS outstanding_months_count,
       ROUND(SUM(mb.remaining_amount), 2) AS total_due,
       MIN(mb.due_date) AS oldest_due_date,
       (SELECT MAX(pay.payment_date) FROM payments pay WHERE pay.tenant_id = t.id AND pay.status = 'ACTIVE') AS last_payment_date
     FROM monthly_bills mb
     INNER JOIN tenants t ON t.id = mb.tenant_id
     INNER JOIN properties p ON p.id = mb.property_id
     INNER JOIN units u ON u.id = mb.unit_id
     ${where}
     GROUP BY t.id
     ORDER BY total_due DESC`,
    ...params
  );

  const todayMs = new Date(`${dt.date}T00:00:00+06:00`).getTime();
  return rows
    .map((r) => {
      const oldestDueMs = new Date(`${r.oldest_due_date}T00:00:00+06:00`).getTime();
      const diffDays = Math.max(0, Math.floor((todayMs - oldestDueMs) / (1000 * 60 * 60 * 24)));
      return {
        ...r,
        overdue_days: diffDays,
        is_overdue: dt.date > r.oldest_due_date,
      };
    })
    .sort(compareByFloorAndUnit);
}

export function generateReport(
  db: AppDatabase,
  reportType: ReportType,
  filter: ReportFilter,
  now?: Date
): ReportResult {
  const dt = getBangladeshDateTime(now);
  const startDate = filter.startDate || `${dt.month}-01`;
  const endDate = filter.endDate || dt.date;
  const targetMonth = filter.month || startDate.slice(0, 7);
  const search = filter.search?.trim().toLowerCase() || '';

  const applySearch = <T extends Record<string, unknown>>(rows: T[]): T[] => {
    if (!search) return rows;
    return rows.filter((row) =>
      Object.values(row).some((val) => String(val ?? '').toLowerCase().includes(search))
    );
  };

  switch (reportType) {
    case 'daily_collection': {
      const params: unknown[] = [startDate, endDate];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND pay.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT pay.id AS payment_id, pay.property_id, pay.payment_date, pay.payment_time, pay.receipt_number,
                p.name AS property_name, u.floor AS floor, u.unit_number, t.name AS tenant_name, t.mobile,
                pay.payment_method, pay.bkash_trx_id, pay.amount_received,
                pay.excess_to_deposit,
                ROUND(pay.amount_received - pay.excess_to_deposit, 2) AS rental_applied,
                pay.entered_by_name, pay.entered_by_role
         FROM payments pay
         INNER JOIN properties p ON p.id = pay.property_id
         INNER JOIN units u ON u.id = pay.unit_id
         INNER JOIN tenants t ON t.id = pay.tenant_id
         WHERE pay.status = 'ACTIVE' AND pay.payment_date BETWEEN ? AND ?${propSql}
         ORDER BY pay.payment_date ASC, pay.id ASC`,
        ...params
      );
      const rows = applySearch(raw).sort((a, b) => {
        const cmp = compareByFloorAndUnit(a, b);
        if (cmp !== 0) return cmp;
        return Number(a.payment_id ?? 0) - Number(b.payment_id ?? 0);
      });
      const totalReceived = roundMoney(rows.reduce((s, r) => s + Number(r.amount_received), 0));
      const totalCash = roundMoney(
        rows
          .filter((r) => r.payment_method === 'CASH')
          .reduce((s, r) => s + Number(r.amount_received), 0)
      );
      const totalBkash = roundMoney(
        rows
          .filter((r) => r.payment_method === 'BKASH')
          .reduce((s, r) => s + Number(r.amount_received), 0)
      );
      const totalExcess = roundMoney(rows.reduce((s, r) => s + Number(r.excess_to_deposit), 0));
      return {
        reportType,
        title: 'Daily Collection Report',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'property_name', label: 'Property' },
          { key: 'floor', label: 'Floor' },
          { key: 'unit_number', label: 'Unit' },
          { key: 'tenant_name', label: 'Tenant' },
          { key: 'payment_date', label: 'Date' },
          { key: 'payment_time', label: 'Time' },
          { key: 'receipt_number', label: 'Receipt #' },
          { key: 'payment_method', label: 'Method' },
          { key: 'rental_applied', label: 'Rent Applied', isCurrency: true },
          { key: 'excess_to_deposit', label: 'To Deposit', isCurrency: true },
          { key: 'amount_received', label: 'Total Received', isCurrency: true },
          { key: 'entered_by_name', label: 'Entered By' },
          { key: 'entered_by_role', label: 'Role' },
        ],
        rows,
        summary: {
          transactionCount: rows.length,
          totalReceived,
          totalCash,
          totalBkash,
          totalExcessToDeposit: totalExcess,
        },
      };
    }

    case 'monthly_collection': {
      const params: unknown[] = [startDate, endDate];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND pay.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT substr(pay.payment_date, 1, 7) AS collection_month,
                p.name AS property_name,
                COUNT(pay.id) AS payment_count,
                ROUND(SUM(CASE WHEN pay.payment_method = 'CASH' THEN pay.amount_received ELSE 0 END), 2) AS cash_total,
                ROUND(SUM(CASE WHEN pay.payment_method = 'BKASH' THEN pay.amount_received ELSE 0 END), 2) AS bkash_total,
                ROUND(SUM(pay.excess_to_deposit), 2) AS excess_to_deposit,
                ROUND(SUM(pay.amount_received - pay.excess_to_deposit), 2) AS net_rental_collection,
                ROUND(SUM(pay.amount_received), 2) AS gross_received
         FROM payments pay
         INNER JOIN properties p ON p.id = pay.property_id
         WHERE pay.status = 'ACTIVE' AND pay.payment_date BETWEEN ? AND ?${propSql}
         GROUP BY substr(pay.payment_date, 1, 7), p.id
         ORDER BY collection_month DESC, p.name ASC`,
        ...params
      );
      const rows = applySearch(raw);
      return {
        reportType,
        title: 'Monthly Collection Report',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'collection_month', label: 'Month' },
          { key: 'property_name', label: 'Property' },
          { key: 'payment_count', label: 'Payments' },
          { key: 'cash_total', label: 'Cash', isCurrency: true },
          { key: 'bkash_total', label: 'bKash', isCurrency: true },
          { key: 'net_rental_collection', label: 'Net Rental Income', isCurrency: true },
          { key: 'excess_to_deposit', label: 'Excess to Deposit', isCurrency: true },
          { key: 'gross_received', label: 'Gross Received', isCurrency: true },
        ],
        rows,
        summary: {
          totalNetRental: roundMoney(rows.reduce((s, r) => s + Number(r.net_rental_collection), 0)),
          totalGross: roundMoney(rows.reduce((s, r) => s + Number(r.gross_received), 0)),
          totalCash: roundMoney(rows.reduce((s, r) => s + Number(r.cash_total), 0)),
          totalBkash: roundMoney(rows.reduce((s, r) => s + Number(r.bkash_total), 0)),
        },
      };
    }

    case 'total_outstanding_due': {
      const hasSpecificMonth = Boolean(filter.month && /^\d{4}-\d{2}$/.test(filter.month));
      const params: unknown[] = [hasSpecificMonth ? filter.month : dt.month];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND mb.property_id = ?';
        params.push(filter.propertyId);
      }
      const monthClause = hasSpecificMonth ? 'mb.billing_month = ?' : 'mb.billing_month <= ?';
      const raw = db.all<Record<string, unknown>>(
        `SELECT mb.property_id, p.name AS property_name, u.floor AS floor, u.unit_number, t.name AS tenant_name, t.mobile,
                mb.billing_month, mb.base_rent, mb.electricity_amount, mb.discount_amount,
                mb.total_payable, mb.amount_paid, mb.remaining_amount, mb.status, mb.due_date
         FROM monthly_bills mb
         INNER JOIN properties p ON p.id = mb.property_id
         INNER JOIN units u ON u.id = mb.unit_id
         INNER JOIN tenants t ON t.id = mb.tenant_id
         WHERE mb.remaining_amount > 0 AND ${monthClause}${propSql}
         ORDER BY mb.billing_month ASC, p.name ASC, u.unit_number ASC`,
        ...params
      );
      const rows = applySearch(raw).sort((a, b) => {
        const cmp = compareByFloorAndUnit(a, b);
        if (cmp !== 0) return cmp;
        return String(a.billing_month ?? '').localeCompare(String(b.billing_month ?? ''));
      });
      return {
        reportType,
        title: 'Total Outstanding Due Report',
        generatedAt: dt.iso,
        filters: filter,
        columns: [
          { key: 'property_name', label: 'Property' },
          { key: 'floor', label: 'Floor' },
          { key: 'unit_number', label: 'Unit' },
          { key: 'tenant_name', label: 'Tenant' },
          { key: 'mobile', label: 'Mobile' },
          { key: 'billing_month', label: 'Month' },
          { key: 'base_rent', label: 'Original Rent', isCurrency: true },
          { key: 'electricity_amount', label: 'Electricity', isCurrency: true },
          { key: 'discount_amount', label: 'Discount', isCurrency: true },
          { key: 'amount_paid', label: 'Paid', isCurrency: true },
          { key: 'remaining_amount', label: 'Remaining Due', isCurrency: true },
          { key: 'status', label: 'Status' },
        ],
        rows,
        summary: {
          unpaidBillsCount: rows.length,
          totalOutstandingDue: roundMoney(rows.reduce((s, r) => s + Number(r.remaining_amount), 0)),
        },
      };
    }

    case 'previous_month_due': {
      const params: unknown[] = [dt.month];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND mb.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT mb.property_id, p.name AS property_name, u.floor AS floor, u.unit_number, t.name AS tenant_name, t.mobile,
                mb.billing_month, mb.total_payable, mb.amount_paid, mb.remaining_amount, mb.status
         FROM monthly_bills mb
         INNER JOIN properties p ON p.id = mb.property_id
         INNER JOIN units u ON u.id = mb.unit_id
         INNER JOIN tenants t ON t.id = mb.tenant_id
         WHERE mb.remaining_amount > 0 AND mb.billing_month < ?${propSql}
         ORDER BY mb.billing_month ASC, p.name ASC`,
        ...params
      );
      const rows = applySearch(raw).sort((a, b) => {
        const cmp = compareByFloorAndUnit(a, b);
        if (cmp !== 0) return cmp;
        return String(a.billing_month ?? '').localeCompare(String(b.billing_month ?? ''));
      });
      return {
        reportType,
        title: 'Previous Month Due Report',
        generatedAt: dt.iso,
        filters: filter,
        columns: [
          { key: 'property_name', label: 'Property' },
          { key: 'floor', label: 'Floor' },
          { key: 'unit_number', label: 'Unit' },
          { key: 'tenant_name', label: 'Tenant' },
          { key: 'mobile', label: 'Mobile' },
          { key: 'billing_month', label: 'Month' },
          { key: 'total_payable', label: 'Total Payable', isCurrency: true },
          { key: 'amount_paid', label: 'Paid', isCurrency: true },
          { key: 'remaining_amount', label: 'Previous Due', isCurrency: true },
          { key: 'status', label: 'Status' },
        ],
        rows,
        summary: {
          previousBillsCount: rows.length,
          totalPreviousDue: roundMoney(rows.reduce((s, r) => s + Number(r.remaining_amount), 0)),
        },
      };
    }

    case 'property_wise_income': {
      const params: unknown[] = [startDate, endDate, startDate, endDate, startDate, endDate];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND p.id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT p.name AS property_name,
                COALESCE((SELECT ROUND(SUM(mb.base_rent), 2) FROM monthly_bills mb WHERE mb.property_id = p.id AND mb.billing_month BETWEEN substr(?, 1, 7) AND substr(?, 1, 7)), 0) AS original_rent_billed,
                COALESCE((SELECT ROUND(SUM(mb.electricity_amount), 2) FROM monthly_bills mb WHERE mb.property_id = p.id AND mb.billing_month BETWEEN substr(?, 1, 7) AND substr(?, 1, 7)), 0) AS electricity_billed,
                COALESCE((SELECT ROUND(SUM(mb.discount_amount), 2) FROM monthly_bills mb WHERE mb.property_id = p.id AND mb.billing_month BETWEEN substr(?, 1, 7) AND substr(?, 1, 7)), 0) AS total_discounts,
                COALESCE((SELECT ROUND(SUM(pay.amount_received - pay.excess_to_deposit), 2) FROM payments pay WHERE pay.property_id = p.id AND pay.status = 'ACTIVE' AND pay.payment_date BETWEEN '${startDate}' AND '${endDate}'), 0) AS rental_income_collected,
                COALESCE((SELECT ROUND(SUM(e.amount), 2) FROM expenses e WHERE e.property_id = p.id AND e.status = 'ACTIVE' AND e.expense_date BETWEEN '${startDate}' AND '${endDate}'), 0) AS total_expenses
         FROM properties p
         WHERE p.is_active = 1${propSql}
         ORDER BY p.id ASC`,
        ...params
      );
      const rows: Array<Record<string, unknown>> = applySearch(
        raw.map((r) => ({
          ...r,
          net_income: roundMoney(Number(r.rental_income_collected) - Number(r.total_expenses)),
        }) as Record<string, unknown>)
      );
      return {
        reportType,
        title: 'Property-wise Income Report',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'property_name', label: 'Property' },
          { key: 'original_rent_billed', label: 'Original Rent', isCurrency: true },
          { key: 'electricity_billed', label: 'Electricity', isCurrency: true },
          { key: 'total_discounts', label: 'Discounts', isCurrency: true },
          { key: 'rental_income_collected', label: 'Rental Income', isCurrency: true },
          { key: 'total_expenses', label: 'Expenses', isCurrency: true },
          { key: 'net_income', label: 'Net Income', isCurrency: true },
        ],
        rows,
        summary: {
          totalRentalIncome: roundMoney(
            rows.reduce((s, r) => s + Number(r.rental_income_collected), 0)
          ),
          totalExpenses: roundMoney(rows.reduce((s, r) => s + Number(r.total_expenses), 0)),
          totalNetIncome: roundMoney(rows.reduce((s, r) => s + Number(r.net_income), 0)),
        },
      };
    }

    case 'cash_collection':
    case 'bkash_collection': {
      const method = reportType === 'cash_collection' ? 'CASH' : 'BKASH';
      const params: unknown[] = [method, startDate, endDate];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND pay.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT pay.id AS payment_id, pay.property_id, pay.payment_date, pay.payment_time, pay.receipt_number,
                p.name AS property_name, u.floor AS floor, u.unit_number, t.name AS tenant_name, t.mobile,
                pay.bkash_number, pay.bkash_trx_id, pay.amount_received,
                pay.entered_by_name, pay.entered_by_role
         FROM payments pay
         INNER JOIN properties p ON p.id = pay.property_id
         INNER JOIN units u ON u.id = pay.unit_id
         INNER JOIN tenants t ON t.id = pay.tenant_id
         WHERE pay.status = 'ACTIVE' AND pay.payment_method = ? AND pay.payment_date BETWEEN ? AND ?${propSql}
         ORDER BY pay.payment_date ASC, pay.id ASC`,
        ...params
      );
      const rows = applySearch(raw).sort((a, b) => {
        const cmp = compareByFloorAndUnit(a, b);
        if (cmp !== 0) return cmp;
        return Number(a.payment_id ?? 0) - Number(b.payment_id ?? 0);
      });
      return {
        reportType,
        title: method === 'CASH' ? 'Cash Collection Report' : 'bKash Collection Report',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns:
          method === 'CASH'
            ? [
                { key: 'payment_date', label: 'Date' },
                { key: 'payment_time', label: 'Time' },
                { key: 'receipt_number', label: 'Receipt #' },
                { key: 'property_name', label: 'Property' },
                { key: 'unit_number', label: 'Unit' },
                { key: 'tenant_name', label: 'Tenant' },
                { key: 'amount_received', label: 'Cash Received', isCurrency: true },
                { key: 'entered_by_name', label: 'Collected By' },
              ]
            : [
                { key: 'payment_date', label: 'Date' },
                { key: 'payment_time', label: 'Time' },
                { key: 'receipt_number', label: 'Receipt #' },
                { key: 'property_name', label: 'Property' },
                { key: 'unit_number', label: 'Unit' },
                { key: 'tenant_name', label: 'Tenant' },
                { key: 'bkash_number', label: 'bKash Number' },
                { key: 'bkash_trx_id', label: 'bKash TrxID' },
                { key: 'amount_received', label: 'bKash Received', isCurrency: true },
                { key: 'entered_by_name', label: 'Collected By' },
              ],
        rows,
        summary: {
          count: rows.length,
          totalAmount: roundMoney(rows.reduce((s, r) => s + Number(r.amount_received), 0)),
        },
      };
    }

    case 'security_deposit': {
      const params: unknown[] = [];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND t.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT t.property_id, p.name AS property_name, u.floor AS floor, u.unit_number, t.name AS tenant_name, t.mobile, t.status AS tenant_status,
                ROUND(COALESCE(SUM(CASE WHEN sd.transaction_type = 'OPENING' THEN sd.amount ELSE 0 END), 0), 2) AS opening_deposit,
                ROUND(COALESCE(SUM(CASE WHEN sd.transaction_type = 'ADDITIONAL' THEN sd.amount ELSE 0 END), 0), 2) AS additional_deposit,
                ROUND(COALESCE(SUM(CASE WHEN sd.transaction_type = 'OVERPAYMENT_TRANSFER' THEN sd.amount ELSE 0 END), 0), 2) AS overpayment_transfer,
                ROUND(COALESCE(SUM(CASE WHEN sd.transaction_type = 'REFUND' THEN sd.amount ELSE 0 END), 0), 2) AS refunded_amount,
                ROUND(COALESCE(SUM(CASE
                  WHEN sd.transaction_type IN ('OPENING', 'ADDITIONAL', 'OVERPAYMENT_TRANSFER') THEN sd.amount
                  WHEN sd.transaction_type IN ('REFUND', 'REVERSAL') THEN -sd.amount
                  ELSE 0 END), 0), 2) AS current_balance,
                COALESCE((SELECT ROUND(SUM(mb.remaining_amount), 2) FROM monthly_bills mb WHERE mb.tenant_id = t.id AND mb.remaining_amount > 0), 0) AS separate_rent_due
         FROM tenants t
         INNER JOIN properties p ON p.id = t.property_id
         INNER JOIN units u ON u.id = t.unit_id
         INNER JOIN security_deposit_transactions sd ON sd.tenant_id = t.id
         WHERE 1=1${propSql}
         GROUP BY t.id
         ORDER BY p.name ASC, u.unit_number ASC`,
        ...params
      );
      const rows = applySearch(raw).sort(compareByFloorAndUnit);
      return {
        reportType,
        title: 'Security Deposit Report (Separate Ledger)',
        generatedAt: dt.iso,
        filters: filter,
        columns: [
          { key: 'property_name', label: 'Property' },
          { key: 'unit_number', label: 'Unit' },
          { key: 'tenant_name', label: 'Tenant' },
          { key: 'tenant_status', label: 'Status' },
          { key: 'opening_deposit', label: 'Opening', isCurrency: true },
          { key: 'additional_deposit', label: 'Additional', isCurrency: true },
          { key: 'overpayment_transfer', label: 'Excess Transfers', isCurrency: true },
          { key: 'refunded_amount', label: 'Refunded', isCurrency: true },
          { key: 'current_balance', label: 'Current Balance', isCurrency: true },
          { key: 'separate_rent_due', label: 'Rent Due (Separate)', isCurrency: true },
        ],
        rows,
        summary: {
          totalDepositHeld: roundMoney(rows.reduce((s, r) => s + Number(r.current_balance), 0)),
          totalRefunded: roundMoney(rows.reduce((s, r) => s + Number(r.refunded_amount), 0)),
        },
      };
    }

    case 'expense':
    case 'salary_expense': {
      const salaryOnly = reportType === 'salary_expense';
      const params: unknown[] = [startDate, endDate];
      let extraSql = salaryOnly ? " AND e.category = 'SALARY'" : '';
      if (filter.propertyId) {
        extraSql += ' AND e.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT e.expense_date, e.expense_time, p.name AS property_name,
                e.category, e.staff_name, e.description, e.amount, e.entered_by_name
         FROM expenses e
         INNER JOIN properties p ON p.id = e.property_id
         WHERE e.status = 'ACTIVE' AND e.expense_date BETWEEN ? AND ?${extraSql}
         ORDER BY e.expense_date DESC, e.id DESC`,
        ...params
      );
      const rows = applySearch(raw);
      return {
        reportType,
        title: salaryOnly ? 'Salary Expense Report' : 'Expense Report',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'expense_date', label: 'Date' },
          { key: 'expense_time', label: 'Time' },
          { key: 'property_name', label: 'Property' },
          { key: 'category', label: 'Category' },
          { key: 'staff_name', label: 'Staff Name' },
          { key: 'description', label: 'Description' },
          { key: 'amount', label: 'Amount', isCurrency: true },
          { key: 'entered_by_name', label: 'Entered By' },
        ],
        rows,
        summary: {
          expenseCount: rows.length,
          totalExpenses: roundMoney(rows.reduce((s, r) => s + Number(r.amount), 0)),
        },
      };
    }

    case 'discount': {
      const params: unknown[] = [startDate, endDate];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND d.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT d.property_id, substr(d.applied_at, 1, 10) AS discount_date,
                p.name AS property_name, u.floor AS floor, u.unit_number, t.name AS tenant_name,
                d.billing_month, mb.base_rent AS original_rent,
                mb.electricity_amount, d.amount AS discount_amount,
                mb.total_payable AS net_payable, d.reason, d.applied_by_name, d.applied_by_role
         FROM discounts d
         INNER JOIN monthly_bills mb ON mb.id = d.monthly_bill_id
         INNER JOIN properties p ON p.id = d.property_id
         INNER JOIN units u ON u.id = d.unit_id
         INNER JOIN tenants t ON t.id = d.tenant_id
         WHERE d.status = 'ACTIVE' AND substr(d.applied_at, 1, 10) BETWEEN ? AND ?${propSql}
         ORDER BY d.id DESC`,
        ...params
      );
      const rows = applySearch(raw).sort(compareByFloorAndUnit);
      return {
        reportType,
        title: 'Discount Report (Original Rent vs Discount)',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'discount_date', label: 'Date' },
          { key: 'property_name', label: 'Property' },
          { key: 'unit_number', label: 'Unit' },
          { key: 'tenant_name', label: 'Tenant' },
          { key: 'billing_month', label: 'Month' },
          { key: 'original_rent', label: 'Original Rent', isCurrency: true },
          { key: 'discount_amount', label: 'Discount Given', isCurrency: true },
          { key: 'net_payable', label: 'Net Payable', isCurrency: true },
          { key: 'reason', label: 'Reason' },
          { key: 'applied_by_name', label: 'Applied By' },
        ],
        rows,
        summary: {
          discountCount: rows.length,
          totalOriginalRent: roundMoney(rows.reduce((s, r) => s + Number(r.original_rent), 0)),
          totalDiscountGiven: roundMoney(rows.reduce((s, r) => s + Number(r.discount_amount), 0)),
          totalNetPayable: roundMoney(rows.reduce((s, r) => s + Number(r.net_payable), 0)),
        },
      };
    }

    case 'profit_loss': {
      const params: unknown[] = [];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND p.id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT p.name AS property_name,
                COALESCE((SELECT ROUND(SUM(pay.amount_received - pay.excess_to_deposit), 2)
                          FROM payments pay
                          WHERE pay.property_id = p.id AND pay.status = 'ACTIVE'
                            AND pay.payment_date BETWEEN '${startDate}' AND '${endDate}'), 0) AS rental_income,
                COALESCE((SELECT ROUND(SUM(e.amount), 2)
                          FROM expenses e
                          WHERE e.property_id = p.id AND e.status = 'ACTIVE' AND e.category = 'SALARY'
                            AND e.expense_date BETWEEN '${startDate}' AND '${endDate}'), 0) AS salary_expenses,
                COALESCE((SELECT ROUND(SUM(e.amount), 2)
                          FROM expenses e
                          WHERE e.property_id = p.id AND e.status = 'ACTIVE' AND e.category != 'SALARY'
                            AND e.expense_date BETWEEN '${startDate}' AND '${endDate}'), 0) AS other_expenses,
                COALESCE((SELECT ROUND(SUM(e.amount), 2)
                          FROM expenses e
                          WHERE e.property_id = p.id AND e.status = 'ACTIVE'
                            AND e.expense_date BETWEEN '${startDate}' AND '${endDate}'), 0) AS total_expenses
         FROM properties p
         WHERE p.is_active = 1${propSql}
         ORDER BY p.id ASC`,
        ...params
      );
      const rows: Array<Record<string, unknown>> = applySearch(
        raw.map((r) => ({
          ...r,
          net_profit: roundMoney(Number(r.rental_income) - Number(r.total_expenses)),
        }) as Record<string, unknown>)
      );
      const totalIncome = roundMoney(rows.reduce((s, r) => s + Number(r.rental_income), 0));
      const totalExpenses = roundMoney(rows.reduce((s, r) => s + Number(r.total_expenses), 0));
      return {
        reportType,
        title: 'Profit and Loss Summary (Excludes Security Deposits)',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'property_name', label: 'Property' },
          { key: 'rental_income', label: 'Rental Income', isCurrency: true },
          { key: 'salary_expenses', label: 'Salary Expenses', isCurrency: true },
          { key: 'other_expenses', label: 'Operating Expenses', isCurrency: true },
          { key: 'total_expenses', label: 'Total Expenses', isCurrency: true },
          { key: 'net_profit', label: 'Net Profit / Loss', isCurrency: true },
        ],
        rows,
        summary: {
          totalRentalIncome: totalIncome,
          totalExpenses,
          netProfitLoss: roundMoney(totalIncome - totalExpenses),
        },
      };
    }

    case 'tenant_due_history': {
      const reminders = getDueReminders(db, filter, now);
      return {
        reportType,
        title: 'Tenant-wise Due History',
        generatedAt: dt.iso,
        filters: filter,
        columns: [
          { key: 'property_name', label: 'Property' },
          { key: 'floor', label: 'Floor' },
          { key: 'unit_number', label: 'Unit' },
          { key: 'tenant_name', label: 'Tenant' },
          { key: 'mobile', label: 'Mobile' },
          { key: 'outstanding_months_csv', label: 'Due Months' },
          { key: 'outstanding_months_count', label: 'Months Count' },
          { key: 'total_due', label: 'Total Due', isCurrency: true },
          { key: 'last_payment_date', label: 'Last Payment' },
          { key: 'overdue_days', label: 'Overdue Days' },
        ],
        rows: reminders,
        summary: {
          tenantsWithDue: reminders.length,
          totalDueAmount: roundMoney(reminders.reduce((s, r) => s + Number(r.total_due), 0)),
        },
      };
    }

    case 'payment_receipt_history': {
      const params: unknown[] = [startDate, endDate];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND pay.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT pay.id AS payment_id, pay.property_id, pay.receipt_number, pay.transaction_number, pay.payment_date, pay.payment_time,
                p.name AS property_name, u.floor AS floor, u.unit_number, t.name AS tenant_name, t.mobile,
                pay.payment_method, pay.amount_received, pay.status,
                pay.entered_by_name, pay.entered_by_role,
                (SELECT COUNT(*) FROM receipt_print_logs rpl WHERE rpl.payment_id = pay.id) AS print_count
         FROM payments pay
         INNER JOIN properties p ON p.id = pay.property_id
         INNER JOIN units u ON u.id = pay.unit_id
         INNER JOIN tenants t ON t.id = pay.tenant_id
         WHERE pay.payment_date BETWEEN ? AND ?${propSql}
         ORDER BY pay.id ASC`,
        ...params
      );
      const rows = applySearch(raw).sort((a, b) => {
        const cmp = compareByFloorAndUnit(a, b);
        if (cmp !== 0) return cmp;
        return Number(a.payment_id ?? 0) - Number(b.payment_id ?? 0);
      });
      return {
        reportType,
        title: 'Payment and Receipt History',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'receipt_number', label: 'Receipt #' },
          { key: 'payment_date', label: 'Date' },
          { key: 'payment_time', label: 'Time' },
          { key: 'property_name', label: 'Property' },
          { key: 'unit_number', label: 'Unit' },
          { key: 'tenant_name', label: 'Tenant' },
          { key: 'payment_method', label: 'Method' },
          { key: 'amount_received', label: 'Amount', isCurrency: true },
          { key: 'status', label: 'Status' },
          { key: 'entered_by_name', label: 'Entered By' },
          { key: 'print_count', label: 'Prints' },
        ],
        rows,
        summary: {
          totalRecords: rows.length,
          activeTotal: roundMoney(
            rows
              .filter((r) => r.status === 'ACTIVE')
              .reduce((s, r) => s + Number(r.amount_received), 0)
          ),
        },
      };
    }

    case 'cashier_wise_collection': {
      const params: unknown[] = [startDate, endDate];
      let propSql = '';
      if (filter.propertyId) {
        propSql = ' AND pay.property_id = ?';
        params.push(filter.propertyId);
      }
      const raw = db.all<Record<string, unknown>>(
        `SELECT pay.entered_by_name AS collector_name,
                pay.entered_by_role AS collector_role,
                p.name AS property_name,
                COUNT(pay.id) AS payment_count,
                ROUND(SUM(CASE WHEN pay.payment_method = 'CASH' THEN pay.amount_received ELSE 0 END), 2) AS cash_collected,
                ROUND(SUM(CASE WHEN pay.payment_method = 'BKASH' THEN pay.amount_received ELSE 0 END), 2) AS bkash_collected,
                ROUND(SUM(pay.amount_received), 2) AS total_collected
         FROM payments pay
         INNER JOIN properties p ON p.id = pay.property_id
         WHERE pay.status = 'ACTIVE' AND pay.payment_date BETWEEN ? AND ?${propSql}
         GROUP BY pay.entered_by, pay.property_id
         ORDER BY total_collected DESC`,
        ...params
      );
      const rows = applySearch(raw);
      return {
        reportType,
        title: 'Cashier-wise Collection Report',
        generatedAt: dt.iso,
        filters: { ...filter, startDate, endDate },
        columns: [
          { key: 'collector_name', label: 'User / Cashier' },
          { key: 'collector_role', label: 'Role' },
          { key: 'property_name', label: 'Property' },
          { key: 'payment_count', label: 'Payments' },
          { key: 'cash_collected', label: 'Cash', isCurrency: true },
          { key: 'bkash_collected', label: 'bKash', isCurrency: true },
          { key: 'total_collected', label: 'Total Collected', isCurrency: true },
        ],
        rows,
        summary: {
          totalCollectors: rows.length,
          grandTotalCollected: roundMoney(
            rows.reduce((s, r) => s + Number(r.total_collected), 0)
          ),
        },
      };
    }
  }
}

export async function exportReportToExcelBuffer(report: ReportResult): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'নিবাস (Nibash) Property Accounting System';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(report.title.slice(0, 31));

  // Title Row
  sheet.addRow([report.title]);
  sheet.getRow(1).font = { bold: true, size: 14 };
  sheet.addRow([`Generated: ${report.generatedAt}`]);
  sheet.addRow([]);

  // Headers
  const headerRow = sheet.addRow(report.columns.map((c) => c.label));
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F766E' },
  };

  // Data rows
  for (const row of report.rows) {
    sheet.addRow(report.columns.map((c) => row[c.key] ?? ''));
  }

  sheet.addRow([]);
  sheet.addRow(['SUMMARY']);
  sheet.lastRow!.font = { bold: true };
  for (const [k, v] of Object.entries(report.summary)) {
    sheet.addRow([k, v]);
  }

  // Auto-size columns cleanly
  sheet.columns.forEach((col) => {
    col.width = 20;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
