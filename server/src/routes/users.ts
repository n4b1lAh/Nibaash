import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
  decryptPasswordForAdmin,
  encryptPasswordForAdmin,
  requireAdmin,
  requireAuth,
  toAuditActor,
} from '../middleware/auth.js';
import { getBangladeshDateTime } from '../db/database.js';
import { recordAuditLog } from '../services/audit.js';

const router = Router();
// Strictly Admin-only: Cashiers can NEVER access any user management endpoint
router.use(requireAuth, requireAdmin);

function mapUserForAdmin(row: Record<string, unknown>) {
  const { password_encrypted, ...rest } = row;
  return {
    ...rest,
    visible_password: decryptPasswordForAdmin(password_encrypted as string | null),
  };
}

router.get('/', (req, res) => {
  const rows = req.db.all<Record<string, unknown>>(
    `SELECT u.id, u.username, u.password_encrypted, u.full_name, u.role, u.assigned_property_id,
            p.name AS assigned_property_name, u.is_active, u.created_at, u.updated_at
     FROM users u
     LEFT JOIN properties p ON p.id = u.assigned_property_id
     ORDER BY u.role ASC, u.id ASC`
  );
  res.json({ users: rows.map(mapUserForAdmin) });
});

router.post('/', (req, res) => {
  const { username, password, fullName, role, assignedPropertyId } = req.body as {
    username?: string;
    password?: string;
    fullName?: string;
    role?: 'ADMIN' | 'CASHIER';
    assignedPropertyId?: number | null;
  };

  if (!username?.trim() || !password || !fullName?.trim() || !role) {
    res.status(400).json({ error: 'Username, password, full name, and role are required' });
    return;
  }
  if (password.length < 4) {
    res.status(400).json({ error: 'Password must be at least 4 characters' });
    return;
  }
  if (role === 'CASHIER' && !assignedPropertyId) {
    res.status(400).json({ error: 'Cashier must be assigned to a specific property' });
    return;
  }

  const existing = req.db.get(
    `SELECT id FROM users WHERE LOWER(username) = LOWER(?)`,
    username.trim()
  );
  if (existing) {
    res.status(409).json({ error: 'Username already exists' });
    return;
  }

  const dt = getBangladeshDateTime();
  const inserted = req.db.run(
    `INSERT INTO users (
      username, password_hash, password_encrypted, full_name, role, assigned_property_id, phone, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, '', 1, ?, ?)`,
    username.trim(),
    bcrypt.hashSync(password, 10),
    encryptPasswordForAdmin(password),
    fullName.trim(),
    role,
    role === 'CASHIER' ? Number(assignedPropertyId) : null,
    dt.iso,
    dt.iso
  );

  const createdRow = req.db.get<Record<string, unknown>>(
    `SELECT u.id, u.username, u.password_encrypted, u.full_name, u.role, u.assigned_property_id,
            p.name AS assigned_property_name, u.is_active, u.created_at
     FROM users u LEFT JOIN properties p ON p.id = u.assigned_property_id WHERE u.id = ?`,
    inserted.lastInsertRowid
  )!;

  // Never log raw/encrypted password in audit logs
  const { password_encrypted: _omit, ...auditSafe } = createdRow;
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: 'USER_CREATED',
    entityType: 'users',
    entityId: inserted.lastInsertRowid,
    propertyId: role === 'CASHIER' ? Number(assignedPropertyId) : null,
    newValue: auditSafe,
  });

  res.status(201).json({ user: mapUserForAdmin(createdRow) });
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<Record<string, unknown>>(
    `SELECT id, username, full_name, role, assigned_property_id, is_active FROM users WHERE id = ?`,
    id
  );
  if (!existing) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const { fullName, assignedPropertyId, isActive, password } = req.body as {
    fullName?: string;
    assignedPropertyId?: number | null;
    isActive?: boolean;
    password?: string;
  };

  if (existing.role === 'CASHIER' && assignedPropertyId === null) {
    res.status(400).json({ error: 'Cashier must remain assigned to a property' });
    return;
  }

  if (isActive === false) {
    if (id === req.user!.id) {
      res.status(400).json({ error: 'You cannot disable your own active account' });
      return;
    }
    if (existing.role === 'ADMIN') {
      const otherAdmins = req.db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM users WHERE role = 'ADMIN' AND is_active = 1 AND id != ?`,
        id
      );
      if ((otherAdmins?.cnt ?? 0) === 0) {
        res.status(400).json({ error: 'Cannot disable the last active Super Admin account' });
        return;
      }
    }
  }

  const dt = getBangladeshDateTime();
  req.db.run(
    `UPDATE users
     SET full_name = ?,
         assigned_property_id = ?,
         is_active = ?,
         updated_at = ?
     WHERE id = ?`,
    fullName?.trim() || existing.full_name,
    existing.role === 'CASHIER'
      ? Number(assignedPropertyId ?? existing.assigned_property_id)
      : null,
    isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active,
    dt.iso,
    id
  );

  if (password && password.trim().length >= 4) {
    req.db.run(
      `UPDATE users SET password_hash = ?, password_encrypted = ?, updated_at = ? WHERE id = ?`,
      bcrypt.hashSync(password.trim(), 10),
      encryptPasswordForAdmin(password.trim()),
      dt.iso,
      id
    );
  }

  const updatedRow = req.db.get<Record<string, unknown>>(
    `SELECT u.id, u.username, u.password_encrypted, u.full_name, u.role, u.assigned_property_id,
            p.name AS assigned_property_name, u.is_active, u.updated_at
     FROM users u LEFT JOIN properties p ON p.id = u.assigned_property_id WHERE u.id = ?`,
    id
  )!;

  const { password_encrypted: _omit, ...auditSafe } = updatedRow;
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: password ? 'USER_PASSWORD_UPDATED' : 'USER_UPDATED',
    entityType: 'users',
    entityId: id,
    propertyId:
      existing.role === 'CASHIER'
        ? Number(assignedPropertyId ?? existing.assigned_property_id)
        : null,
    previousValue: existing,
    newValue: auditSafe,
  });

  res.json({ user: mapUserForAdmin(updatedRow) });
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<Record<string, unknown>>(
    `SELECT id, username, full_name, role, assigned_property_id, is_active FROM users WHERE id = ?`,
    id
  );
  if (!existing) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  if (id === req.user!.id) {
    res.status(400).json({ error: 'You cannot delete your own active account' });
    return;
  }

  if (existing.role === 'ADMIN') {
    const otherAdmins = req.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM users WHERE role = 'ADMIN' AND is_active = 1 AND id != ?`,
      id
    );
    if ((otherAdmins?.cnt ?? 0) === 0) {
      res.status(400).json({ error: 'Cannot delete the last active Super Admin account' });
      return;
    }
  }

  // SRS Rule 18: Protect financial records & accountability if this user already entered transactions
  const checks = [
    {
      label: 'payments',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM payments WHERE entered_by = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'daily cash closings',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM daily_cash_closings WHERE cashier_id = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'security deposit entries',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM security_deposit_transactions WHERE entered_by = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'expenses',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM expenses WHERE entered_by = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'discounts',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM discounts WHERE applied_by = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'rent changes',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM rent_changes WHERE changed_by = ?`, id)?.cnt ?? 0,
    },
    {
      label: 'receipt prints',
      cnt: req.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM receipt_print_logs WHERE printed_by = ?`, id)?.cnt ?? 0,
    },
  ].filter((c) => c.cnt > 0);

  if (checks.length > 0) {
    const reasons = checks.map((c) => `${c.cnt} ${c.label}`).join(', ');
    res.status(409).json({
      code: 'HAS_RECORDS',
      error: `Cannot permanently delete this account because they recorded ${reasons}. You can Disable the account instead so they cannot log in while preserving financial history.`,
    });
    return;
  }

  req.db.transaction(() => {
    // Preserve audit logs and tenant/electricity/backup rows by nullifying nullable user FK (user_name remains stored!)
    req.db.run(`UPDATE audit_logs SET user_id = NULL WHERE user_id = ?`, id);
    req.db.run(`UPDATE tenants SET created_by = NULL WHERE created_by = ?`, id);
    req.db.run(`UPDATE electricity_bills SET entered_by = NULL WHERE entered_by = ?`, id);
    req.db.run(`UPDATE backups SET created_by = NULL WHERE created_by = ?`, id);
    req.db.run(`DELETE FROM users WHERE id = ?`, id);

    recordAuditLog(req.db, {
      actor: toAuditActor(req.user!),
      action: 'USER_DELETED',
      entityType: 'users',
      entityId: id,
      propertyId: existing.assigned_property_id ? Number(existing.assigned_property_id) : null,
      previousValue: existing,
    });
  });

  res.json({ ok: true, deletedId: id });
});

export default router;
