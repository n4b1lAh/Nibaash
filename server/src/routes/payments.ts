import { Router } from 'express';
import {
  assertCanAccessProperty,
  requireAdmin,
  requireAuth,
  resolveScopedPropertyId,
  toAuditActor,
} from '../middleware/auth.js';
import {
  collectPayment,
  correctOrReversePayment,
  getPosReceiptData,
  logReceiptPrint,
  normalizePaymentMethod,
  PaymentMethod,
  previewPaymentAllocation,
} from '../services/accounting.js';

const router = Router();
router.use(requireAuth);

router.get('/methods', (req, res) => {
  const methods = req.db.all<{ id: number; name: string; is_default: number }>(
    `SELECT id, name, is_default FROM payment_methods ORDER BY is_default DESC, id ASC`
  );
  res.json({ methods });
});

router.post('/methods', (req, res) => {
  const { name } = req.body as { name?: string };
  const clean = String(name ?? '').trim();
  if (!clean) {
    res.status(400).json({ error: 'Payment method name is required' });
    return;
  }
  const normalized = normalizePaymentMethod(req.db, clean);
  const methods = req.db.all<{ id: number; name: string; is_default: number }>(
    `SELECT id, name, is_default FROM payment_methods ORDER BY is_default DESC, id ASC`
  );
  res.status(201).json({ method: normalized, methods });
});

router.delete('/methods/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<{ id: number; name: string; is_default: number }>(
    `SELECT id, name, is_default FROM payment_methods WHERE id = ?`,
    id
  );
  if (!existing) {
    res.status(404).json({ error: 'Payment method not found' });
    return;
  }
  if (existing.is_default === 1) {
    res.status(400).json({ error: 'Default payment methods (Cash, bKash) cannot be deleted' });
    return;
  }
  req.db.run(`DELETE FROM payment_methods WHERE id = ?`, id);
  const methods = req.db.all<{ id: number; name: string; is_default: number }>(
    `SELECT id, name, is_default FROM payment_methods ORDER BY is_default DESC, id ASC`
  );
  res.json({ ok: true, methods });
});

router.get('/', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;
    const method = String(req.query.method ?? '').trim();
    const search = String(req.query.search ?? '').trim().toLowerCase();

    const params: unknown[] = [];
    let where = `WHERE 1=1`;
    if (propertyId) {
      where += ` AND pay.property_id = ?`;
      params.push(propertyId);
    }
    if (startDate && endDate) {
      where += ` AND pay.payment_date BETWEEN ? AND ?`;
      params.push(startDate, endDate);
    }
    if (method && method.toUpperCase() !== 'ALL') {
      where += ` AND LOWER(pay.payment_method) = LOWER(?)`;
      params.push(method);
    }
    if (search) {
      const q = `%${search}%`;
      where += ` AND (LOWER(t.name) LIKE ? OR LOWER(t.mobile) LIKE ? OR LOWER(p.name) LIKE ? OR LOWER(u.unit_number) LIKE ? OR LOWER(pay.receipt_number) LIKE ?)`;
      params.push(q, q, q, q, q);
    }

    const payments = req.db.all<Record<string, unknown>>(
      `SELECT pay.*, p.name AS property_name, u.unit_number, u.unit_type,
              t.name AS tenant_name, t.mobile AS tenant_mobile,
              (SELECT COUNT(*) FROM receipt_print_logs rpl WHERE rpl.payment_id = pay.id) AS print_count,
              (SELECT GROUP_CONCAT(pa.billing_month || ':' || pa.bill_status_after, ', ')
               FROM payment_allocations pa WHERE pa.payment_id = pay.id) AS allocated_months
       FROM payments pay
       INNER JOIN properties p ON p.id = pay.property_id
       INNER JOIN units u ON u.id = pay.unit_id
       INNER JOIN tenants t ON t.id = pay.tenant_id
       ${where}
       ORDER BY pay.id DESC
       LIMIT 300`,
      ...params
    );

    res.json({ payments });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/preview', (req, res) => {
  try {
    const { tenantId, amountReceived } = req.body as {
      tenantId?: number;
      amountReceived?: number;
    };
    if (!tenantId || !amountReceived || Number(amountReceived) <= 0) {
      res.status(400).json({ error: 'tenantId and positive amountReceived are required' });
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

    const preview = previewPaymentAllocation(req.db, Number(tenantId), Number(amountReceived));
    res.json({ preview });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/', (req, res) => {
  try {
    const { tenantId, amountReceived, paymentMethod, bkashTrxId, bkashNumber, remarks } =
      req.body as {
        tenantId?: number;
        amountReceived?: number;
        paymentMethod?: PaymentMethod;
        bkashTrxId?: string;
        bkashNumber?: string;
        remarks?: string;
      };

    if (!tenantId || !amountReceived || !paymentMethod) {
      res.status(400).json({ error: 'tenantId, amountReceived, and paymentMethod are required' });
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

    // Note: paymentDate / paymentTime are NEVER taken from request body (server-generated only!)
    const result = collectPayment(
      req.db,
      {
        tenantId: Number(tenantId),
        amountReceived: Number(amountReceived),
        paymentMethod,
        bkashTrxId,
        bkashNumber,
        remarks,
      },
      toAuditActor(req.user!)
    );

    res.status(201).json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/:id/correct', (req, res) => {
  try {
    const paymentId = Number(req.params.id);
    const payment = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM payments WHERE id = ?`,
      paymentId
    );
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    assertCanAccessProperty(req.user!, payment.property_id);

    const {
      reason,
      correctedAmount,
      correctedPaymentMethod,
      correctedBkashTrxId,
      correctedBkashNumber,
      correctedRemarks,
    } = req.body as {
      reason?: string;
      correctedAmount?: number;
      correctedPaymentMethod?: PaymentMethod;
      correctedBkashTrxId?: string;
      correctedBkashNumber?: string;
      correctedRemarks?: string;
    };

    const result = correctOrReversePayment(
      req.db,
      {
        paymentId,
        reason: reason ?? '',
        correctedAmount: correctedAmount !== undefined ? Number(correctedAmount) : undefined,
        correctedPaymentMethod,
        correctedBkashTrxId,
        correctedBkashNumber,
        correctedRemarks,
      },
      toAuditActor(req.user!)
    );

    res.json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/:id/receipt', (req, res) => {
  try {
    const paymentId = Number(req.params.id);
    const payment = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM payments WHERE id = ?`,
      paymentId
    );
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    assertCanAccessProperty(req.user!, payment.property_id);

    const receipt = getPosReceiptData(req.db, paymentId);
    res.json({ receipt });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/:id/print', (req, res) => {
  try {
    const paymentId = Number(req.params.id);
    const payment = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM payments WHERE id = ?`,
      paymentId
    );
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    assertCanAccessProperty(req.user!, payment.property_id);

    const paperSize = req.body?.paperSize === '58mm' ? '58mm' : '80mm';
    const result = logReceiptPrint(req.db, paymentId, paperSize, toAuditActor(req.user!));
    res.json(result);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
