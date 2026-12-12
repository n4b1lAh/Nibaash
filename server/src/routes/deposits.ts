import { Router } from 'express';
import {
  assertCanAccessProperty,
  requireAdmin,
  requireAuth,
  resolveScopedPropertyId,
  toAuditActor,
} from '../middleware/auth.js';
import {
  addSecurityDeposit,
  getTenantSecurityDepositSummary,
  refundSecurityDeposit,
} from '../services/accounting.js';
import { compareByFloorAndUnit } from '../utils/unitSort.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const search = String(req.query.search ?? '').trim().toLowerCase();

    const params: unknown[] = [];
    let where = `WHERE 1=1`;
    if (propertyId) {
      where += ` AND t.property_id = ?`;
      params.push(propertyId);
    }
    if (search) {
      const q = `%${search}%`;
      where += ` AND (LOWER(t.name) LIKE ? OR LOWER(t.mobile) LIKE ? OR LOWER(p.name) LIKE ? OR LOWER(u.unit_number) LIKE ?)`;
      params.push(q, q, q, q);
    }

    const rows = req.db
      .all<Record<string, unknown>>(
        `SELECT t.id AS tenant_id, t.name AS tenant_name, t.mobile, t.status AS tenant_status,
                t.move_in_date, t.move_out_date,
                p.id AS property_id, p.name AS property_name, u.floor AS floor, u.unit_number,
                ROUND(COALESCE((SELECT SUM(amount) FROM security_deposit_transactions sd WHERE sd.tenant_id = t.id AND sd.transaction_type = 'OPENING'), 0), 2) AS opening_deposit,
                ROUND(COALESCE((SELECT SUM(amount) FROM security_deposit_transactions sd WHERE sd.tenant_id = t.id AND sd.transaction_type = 'ADDITIONAL'), 0), 2) AS additional_deposit,
                ROUND(COALESCE((SELECT SUM(amount) FROM security_deposit_transactions sd WHERE sd.tenant_id = t.id AND sd.transaction_type = 'OVERPAYMENT_TRANSFER'), 0), 2) AS overpayment_transfers,
                ROUND(COALESCE((SELECT SUM(amount) FROM security_deposit_transactions sd WHERE sd.tenant_id = t.id AND sd.transaction_type = 'REFUND'), 0), 2) AS total_refunded,
                ROUND(COALESCE((SELECT SUM(
                  CASE
                    WHEN sd.transaction_type IN ('OPENING', 'ADDITIONAL', 'OVERPAYMENT_TRANSFER') THEN sd.amount
                    WHEN sd.transaction_type IN ('REFUND', 'REVERSAL') THEN -sd.amount
                    ELSE 0
                  END
                ) FROM security_deposit_transactions sd WHERE sd.tenant_id = t.id), 0), 2) AS current_deposit_balance,
                ROUND(COALESCE((SELECT SUM(mb.remaining_amount) FROM monthly_bills mb WHERE mb.tenant_id = t.id AND mb.remaining_amount > 0), 0), 2) AS separate_outstanding_due
         FROM tenants t
         INNER JOIN properties p ON p.id = t.property_id
         INNER JOIN units u ON u.id = t.unit_id
         ${where}
         ORDER BY current_deposit_balance DESC, t.id DESC`,
        ...params
      )
      .sort(compareByFloorAndUnit);

    const transactions = req.db.all<Record<string, unknown>>(
      `SELECT sd.*, p.name AS property_name, u.unit_number, t.name AS tenant_name
       FROM security_deposit_transactions sd
       INNER JOIN properties p ON p.id = sd.property_id
       INNER JOIN units u ON u.id = sd.unit_id
       INNER JOIN tenants t ON t.id = sd.tenant_id
       ${propertyId ? 'WHERE sd.property_id = ?' : ''}
       ORDER BY sd.id DESC
       LIMIT 200`,
      ...(propertyId ? [propertyId] : [])
    );

    res.json({ ledgers: rows, transactions });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/tenant/:tenantId', (req, res) => {
  try {
    const tenantId = Number(req.params.tenantId);
    const tenant = req.db.get<{
      id: number;
      property_id: number;
      name: string;
      mobile: string;
      status: string;
      move_in_date: string;
      move_out_date: string | null;
      property_name: string;
      unit_number: string;
      floor: string;
      separate_outstanding_due: number;
    }>(
      `SELECT t.id, t.property_id, t.name, t.mobile, t.status, t.move_in_date, t.move_out_date,
              p.name AS property_name, u.unit_number, u.floor,
              ROUND(COALESCE((SELECT SUM(mb.remaining_amount) FROM monthly_bills mb WHERE mb.tenant_id = t.id AND mb.remaining_amount > 0), 0), 2) AS separate_outstanding_due
       FROM tenants t
       INNER JOIN properties p ON p.id = t.property_id
       INNER JOIN units u ON u.id = t.unit_id
       WHERE t.id = ?`,
      tenantId
    );
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    assertCanAccessProperty(req.user!, tenant.property_id);
    const summary = getTenantSecurityDepositSummary(req.db, tenantId);
    res.json({ tenant, deposit: summary });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/add', (req, res) => {
  try {
    const { tenantId, amount, transactionType, paymentMethod, bkashTrxId, bkashNumber, notes } =
      req.body as {
        tenantId?: number;
        amount?: number;
        transactionType?: 'OPENING' | 'ADDITIONAL';
        paymentMethod?: string;
        bkashTrxId?: string;
        bkashNumber?: string;
        notes?: string;
      };
    if (!tenantId || !amount || Number(amount) <= 0) {
      res.status(400).json({ error: 'tenantId and positive amount are required' });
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

    const summary = addSecurityDeposit(
      req.db,
      {
        tenantId: Number(tenantId),
        amount: Number(amount),
        transactionType: transactionType === 'OPENING' ? 'OPENING' : 'ADDITIONAL',
        paymentMethod: paymentMethod ?? 'CASH',
        bkashTrxId,
        bkashNumber,
        notes,
      },
      toAuditActor(req.user!)
    );

    res.status(201).json({ deposit: summary });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Rule 12: ONLY Super Admin / Owner can refund security deposits!
router.post('/refund', requireAdmin, (req, res) => {
  try {
    const { tenantId, amount, paymentMethod, bkashTrxId, bkashNumber, notes } = req.body as {
      tenantId?: number;
      amount?: number;
      paymentMethod?: string;
      bkashTrxId?: string;
      bkashNumber?: string;
      notes?: string;
    };
    if (!tenantId || !amount || Number(amount) <= 0) {
      res.status(400).json({ error: 'tenantId and positive refund amount are required' });
      return;
    }

    const summary = refundSecurityDeposit(
      req.db,
      {
        tenantId: Number(tenantId),
        amount: Number(amount),
        paymentMethod: paymentMethod ?? 'CASH',
        bkashTrxId,
        bkashNumber,
        notes,
      },
      toAuditActor(req.user!)
    );

    res.status(201).json({ deposit: summary });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
