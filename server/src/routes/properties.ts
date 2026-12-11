import { Router } from 'express';
import { requireAdmin, requireAuth, toAuditActor } from '../middleware/auth.js';
import { getBangladeshDateTime } from '../db/database.js';
import { recordAuditLog } from '../services/audit.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const user = req.user!;
  const includeInactive = req.query.includeInactive === 'true' && user.role === 'ADMIN';

  const sql =
    user.role === 'CASHIER'
      ? `SELECT p.*,
                (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1) AS total_units,
                (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1 AND u.occupancy_status = 'OCCUPIED') AS occupied_units,
                (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1 AND u.occupancy_status = 'VACANT') AS vacant_units,
                (SELECT GROUP_CONCAT(us.full_name, ', ') FROM users us WHERE us.assigned_property_id = p.id AND us.role = 'CASHIER' AND us.is_active = 1) AS assigned_cashiers
         FROM properties p
         WHERE p.id = ? AND p.is_active = 1`
      : `SELECT p.*,
                (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1) AS total_units,
                (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1 AND u.occupancy_status = 'OCCUPIED') AS occupied_units,
                (SELECT COUNT(*) FROM units u WHERE u.property_id = p.id AND u.is_active = 1 AND u.occupancy_status = 'VACANT') AS vacant_units,
                (SELECT GROUP_CONCAT(us.full_name, ', ') FROM users us WHERE us.assigned_property_id = p.id AND us.role = 'CASHIER' AND us.is_active = 1) AS assigned_cashiers
         FROM properties p
         ${includeInactive ? '' : 'WHERE p.is_active = 1'}
         ORDER BY p.id ASC`;

  const properties =
    user.role === 'CASHIER' ? req.db.all(sql, user.assignedPropertyId) : req.db.all(sql);

  res.json({ properties });
});

router.post('/', requireAdmin, (req, res) => {
  const { name, address, description } = req.body as {
    name?: string;
    address?: string;
    description?: string;
  };
  if (!name?.trim() || !address?.trim()) {
    res.status(400).json({ error: 'Property name and address are required' });
    return;
  }

  const dt = getBangladeshDateTime();
  const inserted = req.db.run(
    `INSERT INTO properties (name, address, description, is_active, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?)`,
    name.trim(),
    address.trim(),
    description?.trim() ?? '',
    dt.iso,
    dt.iso
  );

  const created = req.db.get(`SELECT * FROM properties WHERE id = ?`, inserted.lastInsertRowid);
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: 'PROPERTY_CREATED',
    entityType: 'properties',
    entityId: inserted.lastInsertRowid,
    propertyId: inserted.lastInsertRowid,
    newValue: created,
  });

  res.status(201).json({ property: created });
});

router.put('/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<Record<string, unknown>>(`SELECT * FROM properties WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Property not found' });
    return;
  }

  const { name, address, description, isActive } = req.body as {
    name?: string;
    address?: string;
    description?: string;
    isActive?: boolean;
  };
  const dt = getBangladeshDateTime();

  req.db.run(
    `UPDATE properties
     SET name = ?, address = ?, description = ?, is_active = ?, updated_at = ?
     WHERE id = ?`,
    name?.trim() || existing.name,
    address?.trim() || existing.address,
    description !== undefined ? description.trim() : existing.description,
    isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
    dt.iso,
    id
  );

  const updated = req.db.get(`SELECT * FROM properties WHERE id = ?`, id);
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: isActive === false ? 'PROPERTY_DEACTIVATED' : 'PROPERTY_UPDATED',
    entityType: 'properties',
    entityId: id,
    propertyId: id,
    previousValue: existing,
    newValue: updated,
  });

  res.json({ property: updated });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<Record<string, unknown>>(
    `SELECT * FROM properties WHERE id = ?`,
    id
  );
  if (!existing) {
    res.status(404).json({ error: 'Property not found' });
    return;
  }

  // SRS Rule 18: Never permanently delete if any financial, tenant, or cashier records exist!
  const checks = [
    {
      label: 'tenants',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM tenants WHERE property_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'monthly bills',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM monthly_bills WHERE property_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'payments',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM payments WHERE property_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'security deposits',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM security_deposit_transactions WHERE property_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'expenses',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM expenses WHERE property_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'cash closings',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM daily_cash_closings WHERE property_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'assigned cashiers',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users WHERE assigned_property_id = ?`, id)?.cnt ?? 0,
    },
  ].filter((c) => c.cnt > 0);

  if (checks.length > 0) {
    const reasons = checks.map((c) => `${c.cnt} ${c.label}`).join(', ');
    res.status(409).json({
      code: 'HAS_RECORDS',
      error: `Cannot permanently delete this property because it has existing records (${reasons}). You can Deactivate it instead to preserve financial history.`,
    });
    return;
  }

  req.db.transaction(() => {
    // Detach property_id on audit logs referencing this empty mistaken property so FK stays valid
    req.db.run(`UPDATE audit_logs SET property_id = NULL WHERE property_id = ?`, id);
    req.db.run(`DELETE FROM vacancy_history WHERE property_id = ?`, id);
    req.db.run(`DELETE FROM units WHERE property_id = ?`, id);
    req.db.run(`DELETE FROM properties WHERE id = ?`, id);

    recordAuditLog(req.db, {
      actor: toAuditActor(req.user!),
      action: 'PROPERTY_DELETED',
      entityType: 'properties',
      entityId: id,
      propertyId: null,
      previousValue: existing,
    });
  });

  res.json({ ok: true, deletedId: id });
});

export default router;
