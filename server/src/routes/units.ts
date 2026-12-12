import { Router } from 'express';
import {
  assertCanAccessProperty,
  requireAdmin,
  requireAuth,
  resolveScopedPropertyId,
  toAuditActor,
} from '../middleware/auth.js';
import { getBangladeshDateTime, roundMoney } from '../db/database.js';
import { recordAuditLog } from '../services/audit.js';
import { getTenantSecurityDepositSummary, getUnitVisualStatus } from '../services/accounting.js';
import { compareByFloorAndUnit } from '../utils/unitSort.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(req.user!, req.query.propertyId as string | undefined);
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? '').toUpperCase();
    const unitType = String(req.query.unitType ?? '').toUpperCase();
    const includeInactive = req.query.includeInactive === 'true' && req.user!.role === 'ADMIN';

    const params: unknown[] = [];
    let where = includeInactive ? `WHERE 1=1` : `WHERE u.is_active = 1 AND p.is_active = 1`;
    if (propertyId) {
      where += ` AND u.property_id = ?`;
      params.push(propertyId);
    }
    if (unitType === 'RESIDENTIAL' || unitType === 'COMMERCIAL') {
      where += ` AND u.unit_type = ?`;
      params.push(unitType);
    }

    const units = req.db.all<Record<string, unknown>>(
      `SELECT u.*, p.name AS property_name,
              t.name AS tenant_name, t.mobile AS tenant_mobile,
              t.move_in_date AS tenant_move_in_date, t.monthly_rent AS tenant_monthly_rent,
              t.electricity_mode AS tenant_electricity_mode,
              t.fixed_electricity_amount AS tenant_fixed_electricity_amount,
              t.meter_rate_per_unit AS tenant_meter_rate_per_unit
       FROM units u
       INNER JOIN properties p ON p.id = u.property_id
       LEFT JOIN tenants t ON t.id = u.current_tenant_id
       ${where}
       ORDER BY p.id ASC, u.unit_number ASC`,
      ...params
    );

    const enriched: Array<Record<string, unknown>> = units
      .map((u) => {
        const statusInfo = getUnitVisualStatus(req.db, Number(u.id));
        const depositBalance = u.current_tenant_id
          ? getTenantSecurityDepositSummary(req.db, Number(u.current_tenant_id)).currentBalance
          : 0;
        return {
          ...u,
          ...statusInfo,
          securityDepositBalance: depositBalance,
        } as Record<string, unknown>;
      })
      .filter((u) => {
        if (statusFilter && statusFilter !== 'ALL' && u.visualStatus !== statusFilter) {
          return false;
        }
        if (search) {
          const hay = `${u.unit_number} ${u.floor ?? ''} ${u.property_name} ${u.tenant_name ?? ''} ${u.tenant_mobile ?? ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort(compareByFloorAndUnit);

    res.json({ units: enriched });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/', requireAdmin, (req, res) => {
  const {
    propertyId,
    unitNumber,
    unitType,
    floor,
    monthlyRent,
    electricityMode,
    fixedElectricityAmount,
    meterRatePerUnit,
    lastMeterReading,
  } = req.body as {
    propertyId?: number;
    unitNumber?: string;
    unitType?: 'RESIDENTIAL' | 'COMMERCIAL';
    floor?: string;
    monthlyRent?: number;
    electricityMode?: 'INCLUDED' | 'FIXED' | 'METER' | 'NONE';
    fixedElectricityAmount?: number;
    meterRatePerUnit?: number;
    lastMeterReading?: number;
  };

  if (!propertyId || !unitNumber?.trim() || !unitType || !floor?.trim()) {
    res.status(400).json({ error: 'Property, unit number, unit type, and floor are required' });
    return;
  }

  const dt = getBangladeshDateTime();
  try {
    const inserted = req.db.run(
      `INSERT INTO units (
        property_id, unit_number, unit_type, floor, monthly_rent,
        electricity_mode, fixed_electricity_amount, meter_rate_per_unit, last_meter_reading,
        occupancy_status, current_tenant_id, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'VACANT', NULL, 1, ?, ?)`,
      Number(propertyId),
      unitNumber.trim(),
      unitType,
      floor?.trim() ?? '',
      roundMoney(monthlyRent ?? 0),
      electricityMode ?? 'NONE',
      roundMoney(fixedElectricityAmount ?? 0),
      roundMoney(meterRatePerUnit ?? 0),
      roundMoney(lastMeterReading ?? 0),
      dt.iso,
      dt.iso
    );

    const created = req.db.get(`SELECT * FROM units WHERE id = ?`, inserted.lastInsertRowid);
    recordAuditLog(req.db, {
      actor: toAuditActor(req.user!),
      action: 'UNIT_CREATED',
      entityType: 'units',
      entityId: inserted.lastInsertRowid,
      propertyId: Number(propertyId),
      newValue: created,
    });

    res.status(201).json({ unit: created });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.put('/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<Record<string, unknown>>(`SELECT * FROM units WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Unit not found' });
    return;
  }

  const {
    unitNumber,
    unitType,
    floor,
    monthlyRent,
    electricityMode,
    fixedElectricityAmount,
    meterRatePerUnit,
    lastMeterReading,
    isActive,
  } = req.body as Record<string, unknown>;

  if (floor !== undefined && !String(floor).trim()) {
    res.status(400).json({ error: 'Floor number is required' });
    return;
  }

  const dt = getBangladeshDateTime();
  req.db.run(
    `UPDATE units
     SET unit_number = ?,
         unit_type = ?,
         floor = ?,
         monthly_rent = ?,
         electricity_mode = ?,
         fixed_electricity_amount = ?,
         meter_rate_per_unit = ?,
         last_meter_reading = ?,
         is_active = ?,
         updated_at = ?
     WHERE id = ?`,
    typeof unitNumber === 'string' && unitNumber.trim() ? unitNumber.trim() : existing.unit_number,
    unitType ?? existing.unit_type,
    floor !== undefined ? String(floor).trim() : existing.floor,
    monthlyRent !== undefined ? roundMoney(Number(monthlyRent)) : existing.monthly_rent,
    electricityMode ?? existing.electricity_mode,
    fixedElectricityAmount !== undefined
      ? roundMoney(Number(fixedElectricityAmount))
      : existing.fixed_electricity_amount,
    meterRatePerUnit !== undefined
      ? roundMoney(Number(meterRatePerUnit))
      : existing.meter_rate_per_unit,
    lastMeterReading !== undefined
      ? roundMoney(Number(lastMeterReading))
      : existing.last_meter_reading,
    isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
    dt.iso,
    id
  );

  const updated = req.db.get(`SELECT * FROM units WHERE id = ?`, id);
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: 'UNIT_UPDATED',
    entityType: 'units',
    entityId: id,
    propertyId: Number(existing.property_id),
    previousValue: existing,
    newValue: updated,
  });

  res.json({ unit: updated });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<Record<string, unknown>>(`SELECT * FROM units WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Unit not found' });
    return;
  }
  if (existing.occupancy_status === 'OCCUPIED') {
    res.status(409).json({
      code: 'OCCUPIED',
      error: 'Cannot delete an occupied unit. Move out the tenant first.',
    });
    return;
  }

  // SRS Rule 18: Protect units with historical tenant or financial records
  const checks = [
    {
      label: 'tenants',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM tenants WHERE unit_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'monthly bills',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM monthly_bills WHERE unit_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'payments',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM payments WHERE unit_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'security deposits',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM security_deposit_transactions WHERE unit_id = ?`, id)?.cnt ?? 0,
    },
  ].filter((c) => c.cnt > 0);

  if (checks.length > 0) {
    const reasons = checks.map((c) => `${c.cnt} ${c.label}`).join(', ');
    res.status(409).json({
      code: 'HAS_RECORDS',
      error: `Cannot permanently delete this unit because it has existing records (${reasons}). You can Deactivate it instead to preserve history.`,
    });
    return;
  }

  req.db.transaction(() => {
    req.db.run(`DELETE FROM vacancy_history WHERE unit_id = ?`, id);
    req.db.run(`DELETE FROM units WHERE id = ?`, id);

    recordAuditLog(req.db, {
      actor: toAuditActor(req.user!),
      action: 'UNIT_DELETED',
      entityType: 'units',
      entityId: id,
      propertyId: Number(existing.property_id),
      previousValue: existing,
    });
  });

  res.json({ ok: true, deletedId: id });
});

router.get('/:id/vacancy-history', (req, res) => {
  try {
    const unitId = Number(req.params.id);
    const unit = req.db.get<{ id: number; property_id: number; unit_number: string }>(
      `SELECT id, property_id, unit_number FROM units WHERE id = ?`,
      unitId
    );
    if (!unit) {
      res.status(404).json({ error: 'Unit not found' });
      return;
    }
    assertCanAccessProperty(req.user!, unit.property_id);

    const history = req.db.all<Record<string, unknown>>(
      `SELECT vh.*,
              pt.name AS previous_tenant_name, pt.mobile AS previous_tenant_mobile,
              nt.name AS new_tenant_name, nt.mobile AS new_tenant_mobile
       FROM vacancy_history vh
       LEFT JOIN tenants pt ON pt.id = vh.previous_tenant_id
       LEFT JOIN tenants nt ON nt.id = vh.new_tenant_id
       WHERE vh.unit_id = ?
       ORDER BY vh.id DESC`,
      unitId
    );

    const dt = getBangladeshDateTime();
    const todayMs = new Date(`${dt.date}T00:00:00+06:00`).getTime();
    const enriched = history.map((h) => {
      if (h.vacancy_days === null && h.move_out_date) {
        const outMs = new Date(`${h.move_out_date}T00:00:00+06:00`).getTime();
        return {
          ...h,
          vacancy_days: Math.max(0, Math.floor((todayMs - outMs) / (1000 * 60 * 60 * 24))),
          is_currently_vacant: true,
        };
      }
      return { ...h, is_currently_vacant: false };
    });

    res.json({ unit, history: enriched });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
