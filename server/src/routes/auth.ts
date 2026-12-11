import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { requireAuth, signToken, toAuditActor } from '../middleware/auth.js';
import { recordAuditLog } from '../services/audit.js';
import { getBangladeshDateTime } from '../db/database.js';

const router = Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (!username?.trim() || !password) {
    res.status(400).json({ error: 'Username and password are required' });
    return;
  }

  const row = req.db.get<{
    id: number;
    username: string;
    password_hash: string;
    full_name: string;
    role: 'ADMIN' | 'CASHIER';
    assigned_property_id: number | null;
    assigned_property_name: string | null;
    is_active: number;
  }>(
    `SELECT u.id, u.username, u.password_hash, u.full_name, u.role,
            u.assigned_property_id, u.is_active, p.name AS assigned_property_name
     FROM users u
     LEFT JOIN properties p ON p.id = u.assigned_property_id
     WHERE LOWER(u.username) = LOWER(?)`,
    username.trim()
  );

  if (!row || !row.is_active) {
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  const valid = bcrypt.compareSync(password, row.password_hash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }

  if (row.role === 'CASHIER' && !row.assigned_property_id) {
    res.status(403).json({ error: 'Cashier account is not assigned to any property' });
    return;
  }

  const user = {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    assignedPropertyId: row.assigned_property_id,
    assignedPropertyName: row.assigned_property_name,
  };

  const token = signToken(user);

  res.cookie('vaara_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
  });

  recordAuditLog(req.db, {
    actor: toAuditActor(user),
    action: 'USER_LOGIN',
    entityType: 'users',
    entityId: user.id,
    propertyId: user.assignedPropertyId,
  });

  res.json({ token, user });
});

router.post('/logout', requireAuth, (req, res) => {
  res.clearCookie('vaara_token');
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };
  if (!currentPassword || !newPassword || newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters' });
    return;
  }
  const row = req.db.get<{ password_hash: string }>(
    `SELECT password_hash FROM users WHERE id = ?`,
    req.user!.id
  );
  if (!row || !bcrypt.compareSync(currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }
  const dt = getBangladeshDateTime();
  req.db.run(
    `UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`,
    bcrypt.hashSync(newPassword, 10),
    dt.iso,
    req.user!.id
  );
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: 'PASSWORD_CHANGED',
    entityType: 'users',
    entityId: req.user!.id,
    propertyId: req.user!.assignedPropertyId,
  });
  res.json({ ok: true });
});

export default router;
