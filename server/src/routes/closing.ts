import { Router } from 'express';
import {
  assertCanAccessProperty,
  requireAuth,
  resolveScopedPropertyId,
  toAuditActor,
} from '../middleware/auth.js';
import { getBangladeshDateTime, roundMoney } from '../db/database.js';
import { recordAuditLog } from '../services/audit.js';

const router = Router();
router.use(requireAuth);

function computeDayCollections(
  db: import('../db/database.js').AppDatabase,
  propertyId: number,
  closingDate: string
) {
  const payRow = db.get<{ cash_total: number; bkash_total: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount_received ELSE 0 END), 0) AS cash_total,
       COALESCE(SUM(CASE WHEN payment_method = 'BKASH' THEN amount_received ELSE 0 END), 0) AS bkash_total
     FROM payments
     WHERE status = 'ACTIVE' AND property_id = ? AND payment_date = ?`,
    propertyId,
    closingDate
  );

  // Also include opening/additional cash & bKash security deposits received today (excluding SYSTEM transfers)
  const depRow = db.get<{ dep_cash: number; dep_bkash: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount ELSE 0 END), 0) AS dep_cash,
       COALESCE(SUM(CASE WHEN payment_method = 'BKASH' THEN amount ELSE 0 END), 0) AS dep_bkash
     FROM security_deposit_transactions
     WHERE transaction_type IN ('OPENING', 'ADDITIONAL')
       AND property_id = ? AND transaction_date = ?`,
    propertyId,
    closingDate
  );

  const totalCashCollection = roundMoney((payRow?.cash_total ?? 0) + (depRow?.dep_cash ?? 0));
  const totalBkashCollection = roundMoney((payRow?.bkash_total ?? 0) + (depRow?.dep_bkash ?? 0));
  const totalCollection = roundMoney(totalCashCollection + totalBkashCollection);

  return { totalCashCollection, totalBkashCollection, totalCollection };
}

router.get('/summary', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    if (!propertyId) {
      res.status(400).json({ error: 'Please select a specific property for daily cash closing' });
      return;
    }
    const closingDate = String(req.query.date ?? getBangladeshDateTime().date);
    const collections = computeDayCollections(req.db, propertyId, closingDate);

    // Suggest previous closing's actual cash in hand as today's opening balance
    const prevClosing = req.db.get<{ actual_cash_in_hand: number; closing_date: string }>(
      `SELECT actual_cash_in_hand, closing_date FROM daily_cash_closings
       WHERE property_id = ? AND closing_date < ?
       ORDER BY closing_date DESC, id DESC LIMIT 1`,
      propertyId,
      closingDate
    );

    const existingToday = req.db.get(
      `SELECT * FROM daily_cash_closings WHERE property_id = ? AND closing_date = ? ORDER BY id DESC LIMIT 1`,
      propertyId,
      closingDate
    );

    res.json({
      propertyId,
      closingDate,
      suggestedOpeningCash: roundMoney(prevClosing?.actual_cash_in_hand ?? 0),
      ...collections,
      existingClosing: existingToday ?? null,
    });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;

    const params: unknown[] = [];
    let where = `WHERE 1=1`;
    if (propertyId) {
      where += ` AND dc.property_id = ?`;
      params.push(propertyId);
    }
    if (startDate && endDate) {
      where += ` AND dc.closing_date BETWEEN ? AND ?`;
      params.push(startDate, endDate);
    }

    const closings = req.db.all(
      `SELECT dc.*, p.name AS property_name
       FROM daily_cash_closings dc
       INNER JOIN properties p ON p.id = dc.property_id
       ${where}
       ORDER BY dc.closing_date DESC, dc.id DESC
       LIMIT 200`,
      ...params
    );

    res.json({ closings });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/', (req, res) => {
  try {
    const { propertyId, closingDate, openingCashBalance, actualCashInHand, notes } = req.body as {
      propertyId?: number;
      closingDate?: string;
      openingCashBalance?: number;
      actualCashInHand?: number;
      notes?: string;
    };

    const scopedPropId = resolveScopedPropertyId(req.user!, propertyId);
    if (!scopedPropId) {
      res.status(400).json({ error: 'Property is required for daily cash closing' });
      return;
    }
    if (openingCashBalance === undefined || actualCashInHand === undefined) {
      res.status(400).json({ error: 'Opening cash balance and actual cash in hand are required' });
      return;
    }

    const dt = getBangladeshDateTime();
    const targetDate = closingDate || dt.date;
    const { totalCashCollection, totalBkashCollection, totalCollection } = computeDayCollections(
      req.db,
      scopedPropId,
      targetDate
    );

    const opening = roundMoney(Number(openingCashBalance));
    const actual = roundMoney(Number(actualCashInHand));
    const expectedCash = roundMoney(opening + totalCashCollection);
    const diff = roundMoney(actual - expectedCash);

    const inserted = req.db.run(
      `INSERT INTO daily_cash_closings (
        property_id, cashier_id, cashier_name, closing_date,
        opening_cash_balance, total_cash_collection, total_bkash_collection, total_collection,
        expected_cash_balance, actual_cash_in_hand, cash_difference,
        status, notes, closed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
      scopedPropId,
      req.user!.id,
      req.user!.fullName,
      targetDate,
      opening,
      totalCashCollection,
      totalBkashCollection,
      totalCollection,
      expectedCash,
      actual,
      diff,
      notes?.trim() ?? '',
      dt.iso,
      dt.iso
    );

    const created = req.db.get(
      `SELECT dc.*, p.name AS property_name FROM daily_cash_closings dc
       INNER JOIN properties p ON p.id = dc.property_id WHERE dc.id = ?`,
      inserted.lastInsertRowid
    );

    recordAuditLog(req.db, {
      actor: toAuditActor(req.user!),
      action: 'DAILY_CASH_CLOSING_SUBMITTED',
      entityType: 'daily_cash_closings',
      entityId: inserted.lastInsertRowid,
      propertyId: scopedPropId,
      newValue: created,
    });

    res.status(201).json({ closing: created });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Audited correction of daily closing (never deleted!)
router.put('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = req.db.get<Record<string, unknown>>(
      `SELECT * FROM daily_cash_closings WHERE id = ?`,
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Daily closing record not found' });
      return;
    }
    assertCanAccessProperty(req.user!, Number(existing.property_id));

    const { openingCashBalance, actualCashInHand, notes } = req.body as {
      openingCashBalance?: number;
      actualCashInHand?: number;
      notes?: string;
    };

    const opening = roundMoney(
      openingCashBalance !== undefined
        ? Number(openingCashBalance)
        : Number(existing.opening_cash_balance)
    );
    const actual = roundMoney(
      actualCashInHand !== undefined
        ? Number(actualCashInHand)
        : Number(existing.actual_cash_in_hand)
    );

    const { totalCashCollection, totalBkashCollection, totalCollection } = computeDayCollections(
      req.db,
      Number(existing.property_id),
      String(existing.closing_date)
    );
    const expectedCash = roundMoney(opening + totalCashCollection);
    const diff = roundMoney(actual - expectedCash);
    const dt = getBangladeshDateTime();

    req.db.run(
      `UPDATE daily_cash_closings
       SET opening_cash_balance = ?,
           total_cash_collection = ?,
           total_bkash_collection = ?,
           total_collection = ?,
           expected_cash_balance = ?,
           actual_cash_in_hand = ?,
           cash_difference = ?,
           status = 'CORRECTED',
           notes = ?,
           updated_at = ?
       WHERE id = ?`,
      opening,
      totalCashCollection,
      totalBkashCollection,
      totalCollection,
      expectedCash,
      actual,
      diff,
      notes !== undefined ? notes.trim() : existing.notes,
      dt.iso,
      id
    );

    const updated = req.db.get(`SELECT * FROM daily_cash_closings WHERE id = ?`, id);
    recordAuditLog(req.db, {
      actor: toAuditActor(req.user!),
      action: 'DAILY_CASH_CLOSING_CORRECTED',
      entityType: 'daily_cash_closings',
      entityId: id,
      propertyId: Number(existing.property_id),
      previousValue: existing,
      newValue: updated,
    });

    res.json({ closing: updated });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
