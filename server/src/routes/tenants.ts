import { Router } from 'express';
import {
  assertCanAccessProperty,
  requireAuth,
  resolveScopedPropertyId,
  toAuditActor,
} from '../middleware/auth.js';
import { getBangladeshDateTime, roundMoney, validateAndNormalizeBdMobile } from '../db/database.js';
import { recordAuditLog } from '../services/audit.js';
import {
  addSecurityDeposit,
  ElectricityMode,
  ensureMonthlyBillForTenant,
  getTenantLedger,
  getTenantSecurityDepositSummary,
  refundSecurityDeposit,
} from '../services/accounting.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const statusFilter = String(req.query.status ?? 'ACTIVE').toUpperCase();
    const search = String(req.query.search ?? '').trim().toLowerCase();

    const params: unknown[] = [];
    let where = `WHERE 1=1`;
    if (propertyId) {
      where += ` AND t.property_id = ?`;
      params.push(propertyId);
    }
    if (statusFilter === 'ACTIVE' || statusFilter === 'INACTIVE') {
      where += ` AND t.status = ?`;
      params.push(statusFilter);
    }
    if (search) {
      const q = `%${search}%`;
      where += ` AND (LOWER(t.name) LIKE ? OR LOWER(t.mobile) LIKE ? OR LOWER(p.name) LIKE ? OR LOWER(u.unit_number) LIKE ?)`;
      params.push(q, q, q, q);
    }

    const dt = getBangladeshDateTime();
    const tenants = req.db.all<Record<string, unknown>>(
      `SELECT t.*, p.name AS property_name, u.unit_number, u.unit_type,
              COALESCE((SELECT ROUND(SUM(mb.remaining_amount), 2) FROM monthly_bills mb WHERE mb.tenant_id = t.id AND mb.remaining_amount > 0 AND mb.billing_month <= ?), 0) AS total_due,
              COALESCE((SELECT ROUND(SUM(mb.remaining_amount), 2) FROM monthly_bills mb WHERE mb.tenant_id = t.id AND mb.remaining_amount > 0 AND mb.billing_month < ?), 0) AS previous_due,
              (SELECT MAX(pay.payment_date) FROM payments pay WHERE pay.tenant_id = t.id AND pay.status = 'ACTIVE') AS last_payment_date
       FROM tenants t
       INNER JOIN properties p ON p.id = t.property_id
       INNER JOIN units u ON u.id = t.unit_id
       ${where}
       ORDER BY t.status ASC, p.id ASC, u.unit_number ASC`,
      dt.month,
      dt.month,
      ...params
    );

    const withDeposits = tenants.map((t) => ({
      ...t,
      security_deposit_balance: getTenantSecurityDepositSummary(req.db, Number(t.id))
        .currentBalance,
    }));

    res.json({ tenants: withDeposits });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/:id/ledger', (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const tenant = req.db.get<{ property_id: number }>(
      `SELECT property_id FROM tenants WHERE id = ?`,
      tenantId
    );
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    assertCanAccessProperty(req.user!, tenant.property_id);
    const ledger = getTenantLedger(req.db, tenantId);
    res.json(ledger);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/', (req, res) => {
  try {
    const {
      propertyId,
      unitId,
      name,
      mobile,
      moveInDate,
      monthlyRent,
      fatherOrHusbandName,
      nidNumber,
      permanentAddress,
      electricityMode,
      fixedElectricityAmount,
      meterRatePerUnit,
      openingSecurityDeposit,
      depositPaymentMethod,
      depositBkashNumber,
      depositBkashTrxId,
      notes,
    } = req.body as {
      propertyId?: number;
      unitId?: number;
      name?: string;
      mobile?: string;
      moveInDate?: string;
      monthlyRent?: number;
      fatherOrHusbandName?: string;
      nidNumber?: string;
      permanentAddress?: string;
      electricityMode?: ElectricityMode;
      fixedElectricityAmount?: number;
      meterRatePerUnit?: number;
      openingSecurityDeposit?: number;
      depositPaymentMethod?: string;
      depositBkashNumber?: string;
      depositBkashTrxId?: string;
      notes?: string;
    };

    // Mandatory fields check (SRS Section 4)
    if (
      !name?.trim() ||
      !mobile?.trim() ||
      !moveInDate?.trim() ||
      !unitId ||
      monthlyRent === undefined ||
      monthlyRent === null ||
      Number(monthlyRent) < 0
    ) {
      res.status(400).json({
        error:
          'Mandatory fields missing: Tenant Name, Mobile Number, Move-in Date, Property/Unit, and Monthly Rent are required',
      });
      return;
    }

    const normalizedMobile = validateAndNormalizeBdMobile(mobile, 'Mobile number');

    const unit = req.db.get<{
      id: number;
      property_id: number;
      occupancy_status: string;
      electricity_mode: ElectricityMode;
      fixed_electricity_amount: number;
      meter_rate_per_unit: number;
    }>(`SELECT * FROM units WHERE id = ? AND is_active = 1`, Number(unitId));

    if (!unit) {
      res.status(404).json({ error: 'Selected room/shop unit not found' });
      return;
    }
    if (propertyId && Number(propertyId) !== unit.property_id) {
      res.status(400).json({ error: 'Unit does not belong to the selected property' });
      return;
    }
    assertCanAccessProperty(req.user!, unit.property_id);

    if (unit.occupancy_status === 'OCCUPIED') {
      res.status(400).json({
        error: 'This room/shop is already occupied. Move out the current tenant first.',
      });
      return;
    }

    const actor = toAuditActor(req.user!);
    const dt = getBangladeshDateTime();

    const result = req.db.transaction(() => {
      const elecMode = electricityMode ?? unit.electricity_mode ?? 'NONE';
      const fixedElec = roundMoney(fixedElectricityAmount ?? unit.fixed_electricity_amount ?? 0);
      const meterRate = roundMoney(meterRatePerUnit ?? unit.meter_rate_per_unit ?? 0);
      const rent = roundMoney(Number(monthlyRent));

      const inserted = req.db.run(
        `INSERT INTO tenants (
          property_id, unit_id, name, mobile, move_in_date, move_out_date,
          monthly_rent, father_or_husband_name, nid_number, permanent_address,
          electricity_mode, fixed_electricity_amount, meter_rate_per_unit,
          status, notes, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
        unit.property_id,
        unit.id,
        name.trim(),
        normalizedMobile,
        moveInDate.trim(),
        rent,
        fatherOrHusbandName?.trim() ?? '',
        nidNumber?.trim() ?? '',
        permanentAddress?.trim() ?? '',
        elecMode,
        fixedElec,
        meterRate,
        notes?.trim() ?? '',
        req.user!.id,
        dt.iso,
        dt.iso
      );
      const tenantId = inserted.lastInsertRowid;

      // Update unit to OCCUPIED
      req.db.run(
        `UPDATE units
         SET occupancy_status = 'OCCUPIED',
             current_tenant_id = ?,
             monthly_rent = ?,
             electricity_mode = ?,
             fixed_electricity_amount = ?,
             meter_rate_per_unit = ?,
             updated_at = ?
         WHERE id = ?`,
        tenantId,
        rent,
        elecMode,
        fixedElec,
        meterRate,
        dt.iso,
        unit.id
      );

      // Close any open vacancy_history record for this unit
      const openVacancy = req.db.get<{ id: number; move_out_date: string | null }>(
        `SELECT id, move_out_date FROM vacancy_history
         WHERE unit_id = ? AND new_tenant_id IS NULL
         ORDER BY id DESC LIMIT 1`,
        unit.id
      );
      if (openVacancy) {
        let vacDays: number | null = null;
        if (openVacancy.move_out_date) {
          const outMs = new Date(`${openVacancy.move_out_date}T00:00:00+06:00`).getTime();
          const inMs = new Date(`${moveInDate.trim()}T00:00:00+06:00`).getTime();
          vacDays = Math.max(0, Math.floor((inMs - outMs) / (1000 * 60 * 60 * 24)));
        }
        req.db.run(
          `UPDATE vacancy_history
           SET new_tenant_id = ?, move_in_date = ?, vacancy_days = ?, updated_at = ?
           WHERE id = ?`,
          tenantId,
          moveInDate.trim(),
          vacDays,
          dt.iso,
          openVacancy.id
        );
      }

      // Optional Opening Security Deposit (separate ledger!)
      if (openingSecurityDeposit && Number(openingSecurityDeposit) > 0) {
        addSecurityDeposit(
          req.db,
          {
            tenantId,
            amount: Number(openingSecurityDeposit),
            transactionType: 'OPENING',
            paymentMethod: depositPaymentMethod ?? 'CASH',
            bkashNumber: depositBkashNumber,
            bkashTrxId: depositBkashTrxId,
            notes: 'Opening Security Deposit at move-in',
          },
          actor
        );
      }

      // Rule 5: Mid-month move-in charges FULL monthly rent (no proration)!
      // Generate bill for move-in month (and current month if move-in is current month)
      const moveInMonth = moveInDate.trim().slice(0, 7);
      if (moveInMonth <= dt.month) {
        ensureMonthlyBillForTenant(req.db, tenantId, moveInMonth, actor);
        if (moveInMonth !== dt.month) {
          ensureMonthlyBillForTenant(req.db, tenantId, dt.month, actor);
        }
      }

      const created = req.db.get(`SELECT * FROM tenants WHERE id = ?`, tenantId);
      recordAuditLog(req.db, {
        actor,
        action: 'TENANT_REGISTERED',
        entityType: 'tenants',
        entityId: tenantId,
        propertyId: unit.property_id,
        tenantId,
        newValue: created,
      });

      return created;
    });

    res.status(201).json({ tenant: result });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.put('/:id', (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const existing = req.db.get<Record<string, unknown>>(
      `SELECT * FROM tenants WHERE id = ?`,
      tenantId
    );
    if (!existing) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    assertCanAccessProperty(req.user!, Number(existing.property_id));

    const {
      name,
      mobile,
      fatherOrHusbandName,
      nidNumber,
      permanentAddress,
      electricityMode,
      fixedElectricityAmount,
      meterRatePerUnit,
      notes,
    } = req.body as Record<string, unknown>;

    const dt = getBangladeshDateTime();
    const newName = typeof name === 'string' && name.trim() ? name.trim() : existing.name;
    const newMobile =
      typeof mobile === 'string' && mobile.trim()
        ? validateAndNormalizeBdMobile(mobile, 'Mobile number')
        : existing.mobile;

    req.db.run(
      `UPDATE tenants
       SET name = ?,
           mobile = ?,
           father_or_husband_name = ?,
           nid_number = ?,
           permanent_address = ?,
           electricity_mode = ?,
           fixed_electricity_amount = ?,
           meter_rate_per_unit = ?,
           notes = ?,
           updated_at = ?
       WHERE id = ?`,
      newName,
      newMobile,
      fatherOrHusbandName !== undefined ? String(fatherOrHusbandName) : existing.father_or_husband_name,
      nidNumber !== undefined ? String(nidNumber) : existing.nid_number,
      permanentAddress !== undefined ? String(permanentAddress) : existing.permanent_address,
      electricityMode ?? existing.electricity_mode,
      fixedElectricityAmount !== undefined
        ? roundMoney(Number(fixedElectricityAmount))
        : existing.fixed_electricity_amount,
      meterRatePerUnit !== undefined
        ? roundMoney(Number(meterRatePerUnit))
        : existing.meter_rate_per_unit,
      notes !== undefined ? String(notes) : existing.notes,
      dt.iso,
      tenantId
    );

    // Sync electricity config to unit for FUTURE bills only (Rule 21: historical bills untouched!)
    if (existing.status === 'ACTIVE') {
      req.db.run(
        `UPDATE units
         SET electricity_mode = ?,
             fixed_electricity_amount = ?,
             meter_rate_per_unit = ?,
             updated_at = ?
         WHERE id = ?`,
        electricityMode ?? existing.electricity_mode,
        fixedElectricityAmount !== undefined
          ? roundMoney(Number(fixedElectricityAmount))
          : existing.fixed_electricity_amount,
        meterRatePerUnit !== undefined
          ? roundMoney(Number(meterRatePerUnit))
          : existing.meter_rate_per_unit,
        dt.iso,
        existing.unit_id
      );
    }

    const updated = req.db.get(`SELECT * FROM tenants WHERE id = ?`, tenantId);
    recordAuditLog(req.db, {
      actor: toAuditActor(req.user!),
      action: 'TENANT_UPDATED',
      entityType: 'tenants',
      entityId: tenantId,
      propertyId: Number(existing.property_id),
      tenantId,
      previousValue: existing,
      newValue: updated,
    });

    res.json({ tenant: updated });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/:id/move-out', (req, res) => {
  try {
    const tenantId = Number(req.params.id);
    const {
      moveOutDate,
      notes,
      depositAction,
      depositAmount,
      depositPaymentMethod,
      depositBkashNumber,
      depositBkashTrxId,
      depositNotes,
    } = req.body as {
      moveOutDate?: string;
      notes?: string;
      depositAction?: 'NONE' | 'REFUND' | 'ADD';
      depositAmount?: number;
      depositPaymentMethod?: string;
      depositBkashNumber?: string;
      depositBkashTrxId?: string;
      depositNotes?: string;
    };
    if (!moveOutDate?.trim()) {
      res.status(400).json({ error: 'Move-out date is required' });
      return;
    }

    const tenant = req.db.get<Record<string, unknown>>(
      `SELECT * FROM tenants WHERE id = ?`,
      tenantId
    );
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    assertCanAccessProperty(req.user!, Number(tenant.property_id));
    if (tenant.status !== 'ACTIVE') {
      res.status(400).json({ error: 'Tenant is already inactive / moved out' });
      return;
    }

    // Rule 12: Strictly enforce Admin-only Security Deposit Refund
    if (depositAction === 'REFUND' && req.user!.role !== 'ADMIN') {
      res.status(403).json({
        error: 'Only Super Admin / Owner can refund a security deposit',
      });
      return;
    }

    const dt = getBangladeshDateTime();
    const actor = toAuditActor(req.user!);

    // Rule 11 & 18: NEVER permanently delete tenant, NEVER automatically deduct outstanding dues from Security Deposit!
    const result = req.db.transaction(() => {
      // Optional manual Security Deposit Refund (Admin-only) or Additional Deposit during move-out
      if (depositAction === 'REFUND' && depositAmount && Number(depositAmount) > 0) {
        refundSecurityDeposit(
          req.db,
          {
            tenantId,
            amount: Number(depositAmount),
            paymentMethod: depositPaymentMethod ?? 'CASH',
            bkashNumber: depositBkashNumber,
            bkashTrxId: depositBkashTrxId,
            notes: depositNotes?.trim() || `Deposit refund during move-out (${moveOutDate.trim()})`,
          },
          actor
        );
      } else if (depositAction === 'ADD' && depositAmount && Number(depositAmount) > 0) {
        addSecurityDeposit(
          req.db,
          {
            tenantId,
            amount: Number(depositAmount),
            transactionType: 'ADDITIONAL',
            paymentMethod: depositPaymentMethod ?? 'CASH',
            bkashNumber: depositBkashNumber,
            bkashTrxId: depositBkashTrxId,
            notes: depositNotes?.trim() || `Additional deposit during move-out (${moveOutDate.trim()})`,
          },
          actor
        );
      }

      req.db.run(
        `UPDATE tenants
         SET status = 'INACTIVE',
             move_out_date = ?,
             notes = CASE WHEN ? != '' THEN notes || '\nMove-out: ' || ? ELSE notes END,
             updated_at = ?
         WHERE id = ?`,
        moveOutDate.trim(),
        notes?.trim() ?? '',
        notes?.trim() ?? '',
        dt.iso,
        tenantId
      );

      req.db.run(
        `UPDATE units
         SET occupancy_status = 'VACANT',
             current_tenant_id = NULL,
             updated_at = ?
         WHERE id = ?`,
        dt.iso,
        tenant.unit_id
      );

      req.db.run(
        `INSERT INTO vacancy_history (
          property_id, unit_id, previous_tenant_id, move_out_date,
          new_tenant_id, move_in_date, vacancy_days, created_at, updated_at
        ) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
        tenant.property_id,
        tenant.unit_id,
        tenantId,
        moveOutDate.trim(),
        dt.iso,
        dt.iso
      );

      const ledger = getTenantLedger(req.db, tenantId);

      recordAuditLog(req.db, {
        actor,
        action: 'TENANT_MOVED_OUT',
        entityType: 'tenants',
        entityId: tenantId,
        propertyId: Number(tenant.property_id),
        tenantId,
        previousValue: { status: 'ACTIVE', unitId: tenant.unit_id },
        newValue: {
          status: 'INACTIVE',
          moveOutDate: moveOutDate.trim(),
          depositAction: depositAction ?? 'NONE',
          depositAmount: depositAmount ? Number(depositAmount) : 0,
          outstandingDueAtMoveOut: ledger.summary.totalOutstanding,
          securityDepositHeldSeparately: ledger.summary.securityDepositBalance,
        },
      });

      return ledger;
    });

    res.json({
      message:
        'Tenant moved out and marked inactive. Outstanding due and Security Deposit remain separate.',
      ledger: result,
    });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
