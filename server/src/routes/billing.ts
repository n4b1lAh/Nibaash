import { Router } from 'express';
import {
  assertCanAccessProperty,
  requireAdmin,
  requireAuth,
  resolveScopedPropertyId,
  toAuditActor,
} from '../middleware/auth.js';
import { getBangladeshDateTime } from '../db/database.js';
import {
  applyDiscountToBill,
  changeTenantRent,
  editDiscount,
  ElectricityMode,
  generateMonthlyRentForMonth,
  reverseDiscount,
  setMonthlyElectricityBill,
} from '../services/accounting.js';

const router = Router();
router.use(requireAuth);

router.get('/bills', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const month = String(req.query.month ?? getBangladeshDateTime().month);
    const status = String(req.query.status ?? '').toUpperCase();
    const search = String(req.query.search ?? '').trim().toLowerCase();

    const params: unknown[] = [];
    let where = `WHERE 1=1`;
    if (propertyId) {
      where += ` AND mb.property_id = ?`;
      params.push(propertyId);
    }
    if (month && month !== 'ALL') {
      where += ` AND mb.billing_month = ?`;
      params.push(month);
    }
    if (status === 'UNPAID' || status === 'PARTIAL' || status === 'PAID') {
      where += ` AND mb.status = ?`;
      params.push(status);
    }
    if (search) {
      const q = `%${search}%`;
      where += ` AND (LOWER(t.name) LIKE ? OR LOWER(t.mobile) LIKE ? OR LOWER(p.name) LIKE ? OR LOWER(u.unit_number) LIKE ?)`;
      params.push(q, q, q, q);
    }

    const dt = getBangladeshDateTime();
    const bills = req.db.all<Record<string, unknown>>(
      `SELECT mb.*, p.name AS property_name, u.unit_number, u.unit_type, u.last_meter_reading,
              t.name AS tenant_name, t.mobile AS tenant_mobile, t.status AS tenant_status,
              t.move_out_date AS tenant_move_out_date,
              eb.previous_reading, eb.current_reading, eb.units_consumed, eb.rate_per_unit
       FROM monthly_bills mb
       INNER JOIN properties p ON p.id = mb.property_id
       INNER JOIN units u ON u.id = mb.unit_id
       INNER JOIN tenants t ON t.id = mb.tenant_id
       LEFT JOIN electricity_bills eb ON eb.monthly_bill_id = mb.id
       ${where}
       ORDER BY CASE WHEN t.status = 'ACTIVE' THEN 0 ELSE 1 END ASC, mb.billing_month DESC, p.id ASC, u.unit_number ASC`,
      ...params
    );

    const enriched = bills.map((b) => ({
      ...b,
      is_overdue: Number(b.remaining_amount) > 0 && dt.date > String(b.due_date),
    }));

    res.json({ bills: enriched });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/generate-rent', (req, res) => {
  try {
    const { billingMonth, propertyId } = req.body as {
      billingMonth?: string;
      propertyId?: number;
    };
    const scopedPropertyId = resolveScopedPropertyId(req.user!, propertyId);
    const month = billingMonth || getBangladeshDateTime().month;
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'billingMonth must be YYYY-MM' });
      return;
    }

    const result = generateMonthlyRentForMonth(
      req.db,
      month,
      toAuditActor(req.user!),
      scopedPropertyId
    );
    res.json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/rent-change', (req, res) => {
  try {
    const { tenantId, newRent, effectiveMonth, effectiveDate, reason } = req.body as {
      tenantId?: number;
      newRent?: number;
      effectiveMonth?: string;
      effectiveDate?: string;
      reason?: string;
    };
    if (!tenantId || newRent === undefined || !effectiveMonth) {
      res.status(400).json({ error: 'tenantId, newRent, and effectiveMonth are required' });
      return;
    }
    const tenant = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM tenants WHERE id = ?`,
      Number(tenantId)
    );
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    assertCanAccessProperty(req.user!, tenant.property_id);

    const change = changeTenantRent(
      req.db,
      {
        tenantId: Number(tenantId),
        newRent: Number(newRent),
        effectiveMonth,
        effectiveDate,
        reason,
      },
      toAuditActor(req.user!)
    );

    res.status(201).json({ rentChange: change });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/electricity', (req, res) => {
  try {
    const {
      monthlyBillId,
      billingMode,
      fixedAmount,
      previousReading,
      currentReading,
      ratePerUnit,
      notes,
    } = req.body as {
      monthlyBillId?: number;
      billingMode?: ElectricityMode;
      fixedAmount?: number;
      previousReading?: number;
      currentReading?: number;
      ratePerUnit?: number;
      notes?: string;
    };
    if (!monthlyBillId) {
      res.status(400).json({ error: 'monthlyBillId is required' });
      return;
    }
    const bill = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM monthly_bills WHERE id = ?`,
      Number(monthlyBillId)
    );
    if (!bill) {
      res.status(404).json({ error: 'Monthly bill not found' });
      return;
    }
    assertCanAccessProperty(req.user!, bill.property_id);

    const result = setMonthlyElectricityBill(
      req.db,
      {
        monthlyBillId: Number(monthlyBillId),
        billingMode,
        fixedAmount: fixedAmount !== undefined ? Number(fixedAmount) : undefined,
        previousReading: previousReading !== undefined ? Number(previousReading) : undefined,
        currentReading: currentReading !== undefined ? Number(currentReading) : undefined,
        ratePerUnit: ratePerUnit !== undefined ? Number(ratePerUnit) : undefined,
        notes,
      },
      toAuditActor(req.user!)
    );

    res.json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/electricity-history/:tenantId', (req, res) => {
  try {
    const tenantId = Number(req.params.tenantId);
    const tenant = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM tenants WHERE id = ?`,
      tenantId
    );
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    assertCanAccessProperty(req.user!, tenant.property_id);

    const history = req.db.all(
      `SELECT * FROM electricity_bills
       WHERE tenant_id = ?
       ORDER BY billing_month DESC, id DESC`,
      tenantId
    );
    res.json({ history });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/discount', requireAdmin, (req, res) => {
  try {
    const { monthlyBillId, amount, reason } = req.body as {
      monthlyBillId?: number;
      amount?: number;
      reason?: string;
    };
    if (!monthlyBillId || !amount || Number(amount) <= 0) {
      res.status(400).json({ error: 'monthlyBillId and positive discount amount are required' });
      return;
    }
    const bill = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM monthly_bills WHERE id = ?`,
      Number(monthlyBillId)
    );
    if (!bill) {
      res.status(404).json({ error: 'Monthly bill not found' });
      return;
    }
    assertCanAccessProperty(req.user!, bill.property_id);

    const result = applyDiscountToBill(
      req.db,
      {
        monthlyBillId: Number(monthlyBillId),
        amount: Number(amount),
        reason: reason?.trim() || 'Special discount',
      },
      toAuditActor(req.user!)
    );
    res.status(201).json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/bills/:billId/discounts', requireAdmin, (req, res) => {
  try {
    const billId = Number(req.params.billId);
    const bill = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM monthly_bills WHERE id = ?`,
      billId
    );
    if (!bill) {
      res.status(404).json({ error: 'Monthly bill not found' });
      return;
    }
    assertCanAccessProperty(req.user!, bill.property_id);

    const discounts = req.db.all(
      `SELECT * FROM discounts WHERE monthly_bill_id = ? ORDER BY id DESC`,
      billId
    );
    res.json({ discounts });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.put('/discount/:id', requireAdmin, (req, res) => {
  try {
    const discountId = Number(req.params.id);
    const existing = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM discounts WHERE id = ?`,
      discountId
    );
    if (!existing) {
      res.status(404).json({ error: 'Discount not found' });
      return;
    }
    assertCanAccessProperty(req.user!, existing.property_id);

    const { amount, reason } = req.body as { amount?: number; reason?: string };
    if (!amount || Number(amount) <= 0) {
      res.status(400).json({ error: 'Positive discount amount is required' });
      return;
    }

    const result = editDiscount(
      req.db,
      {
        discountId,
        newAmount: Number(amount),
        newReason: reason,
      },
      toAuditActor(req.user!)
    );
    res.json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/discount/:id/reverse', requireAdmin, (req, res) => {
  try {
    const discountId = Number(req.params.id);
    const existing = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM discounts WHERE id = ?`,
      discountId
    );
    if (!existing) {
      res.status(404).json({ error: 'Discount not found' });
      return;
    }
    assertCanAccessProperty(req.user!, existing.property_id);

    const { reason } = req.body as { reason?: string };
    const result = reverseDiscount(
      req.db,
      { discountId, reason },
      toAuditActor(req.user!)
    );
    res.json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
