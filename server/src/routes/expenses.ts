import { Router } from 'express';
import { requireAdmin, requireAuth, toAuditActor } from '../middleware/auth.js';
import { getBangladeshDateTime, roundMoney } from '../db/database.js';
import { recordAuditLog } from '../services/audit.js';

const router = Router();
// SRS Section 12 & Rule 3: ONLY Admin can access or manage expenses!
router.use(requireAuth, requireAdmin);

router.get('/categories', (req, res) => {
  const categories = req.db.all<{
    id: number;
    name: string;
    is_default: number;
    created_at: string;
  }>(`SELECT * FROM expense_categories ORDER BY is_default DESC, id ASC`);
  res.json({ categories });
});

router.post('/categories', (req, res) => {
  const { name } = req.body as { name?: string };
  const cleaned = name?.trim();
  if (!cleaned) {
    res.status(400).json({ error: 'Category name is required' });
    return;
  }

  const existing = req.db.get<{ id: number; name: string }>(
    `SELECT id, name FROM expense_categories WHERE LOWER(name) = LOWER(?)`,
    cleaned
  );
  if (existing) {
    res.status(409).json({ error: 'Category already exists' });
    return;
  }

  const dt = getBangladeshDateTime();
  const inserted = req.db.run(
    `INSERT INTO expense_categories (name, is_default, created_at) VALUES (?, 0, ?)`,
    cleaned,
    dt.iso
  );
  const created = req.db.get(
    `SELECT * FROM expense_categories WHERE id = ?`,
    inserted.lastInsertRowid
  );

  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: 'EXPENSE_CATEGORY_CREATED',
    entityType: 'expense_categories',
    entityId: inserted.lastInsertRowid,
    newValue: created,
  });

  res.status(201).json({ category: created });
});

router.delete('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<{ id: number; name: string; is_default: number }>(
    `SELECT * FROM expense_categories WHERE id = ?`,
    id
  );
  if (!existing) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }
  if (existing.is_default === 1) {
    res.status(400).json({ error: 'Default categories cannot be deleted' });
    return;
  }

  const usedCount =
    req.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM expenses WHERE category = ?`,
      existing.name
    )?.cnt ?? 0;

  if (usedCount > 0) {
    res.status(409).json({
      error: `Cannot delete "${existing.name}" because ${usedCount} expense record(s) use this category.`,
    });
    return;
  }

  req.db.run(`DELETE FROM expense_categories WHERE id = ?`, id);
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: 'EXPENSE_CATEGORY_DELETED',
    entityType: 'expense_categories',
    entityId: id,
    previousValue: existing,
  });
  res.json({ ok: true, deletedId: id });
});

router.get('/', (req, res) => {
  const propertyId = req.query.propertyId ? Number(req.query.propertyId) : undefined;
  const category = String(req.query.category ?? '').trim();
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;

  const params: unknown[] = [];
  let where = `WHERE e.status = 'ACTIVE'`;
  if (propertyId && !Number.isNaN(propertyId)) {
    where += ` AND e.property_id = ?`;
    params.push(propertyId);
  }
  if (category && category.toUpperCase() !== 'ALL') {
    where += ` AND e.category = ?`;
    params.push(category);
  }
  if (startDate && endDate) {
    where += ` AND e.expense_date BETWEEN ? AND ?`;
    params.push(startDate, endDate);
  }

  const expenses = req.db.all<Record<string, unknown>>(
    `SELECT e.*, p.name AS property_name
     FROM expenses e
     INNER JOIN properties p ON p.id = e.property_id
     ${where}
     ORDER BY e.expense_date DESC, e.id DESC`,
    ...params
  );

  const totalAmount = roundMoney(expenses.reduce((s, e) => s + Number(e.amount), 0));
  const salaryTotal = roundMoney(
    expenses.filter((e) => e.category === 'SALARY').reduce((s, e) => s + Number(e.amount), 0)
  );

  res.json({
    expenses,
    summary: {
      count: expenses.length,
      totalAmount,
      salaryTotal,
      operatingTotal: roundMoney(totalAmount - salaryTotal),
    },
  });
});

router.post('/', (req, res) => {
  const { propertyId, category, description, staffName, amount } = req.body as {
    propertyId?: number;
    category?: string;
    description?: string;
    staffName?: string;
    amount?: number;
  };

  const cleanedCategory = category?.trim();
  if (!propertyId || !cleanedCategory || !description?.trim() || !amount || Number(amount) <= 0) {
    res.status(400).json({
      error: 'Property, category, description, and positive amount are required',
    });
    return;
  }

  const dt = getBangladeshDateTime();

  // Auto-save any newly entered custom category into expense_categories for future reuse
  const catExists = req.db.get(
    `SELECT id FROM expense_categories WHERE LOWER(name) = LOWER(?)`,
    cleanedCategory
  );
  if (!catExists) {
    req.db.run(
      `INSERT OR IGNORE INTO expense_categories (name, is_default, created_at) VALUES (?, 0, ?)`,
      cleanedCategory,
      dt.iso
    );
  }

  const inserted = req.db.run(
    `INSERT INTO expenses (
      property_id, category, description, staff_name, amount,
      expense_date, expense_time, status, entered_by, entered_by_name, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
    Number(propertyId),
    cleanedCategory,
    description.trim(),
    staffName?.trim() ?? '',
    roundMoney(Number(amount)),
    dt.date,
    dt.time,
    req.user!.id,
    req.user!.fullName,
    dt.iso,
    dt.iso
  );

  const created = req.db.get(
    `SELECT e.*, p.name AS property_name FROM expenses e
     INNER JOIN properties p ON p.id = e.property_id WHERE e.id = ?`,
    inserted.lastInsertRowid
  );

  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: cleanedCategory === 'SALARY' ? 'SALARY_EXPENSE_ADDED' : 'EXPENSE_ADDED',
    entityType: 'expenses',
    entityId: inserted.lastInsertRowid,
    propertyId: Number(propertyId),
    newValue: created,
  });

  res.status(201).json({ expense: created });
});

router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = req.db.get<Record<string, unknown>>(`SELECT * FROM expenses WHERE id = ?`, id);
  if (!existing) {
    res.status(404).json({ error: 'Expense not found' });
    return;
  }

  const { category, description, staffName, amount, status } = req.body as {
    category?: string;
    description?: string;
    staffName?: string;
    amount?: number;
    status?: 'ACTIVE' | 'ARCHIVED';
  };
  const dt = getBangladeshDateTime();

  req.db.run(
    `UPDATE expenses
     SET category = ?, description = ?, staff_name = ?, amount = ?, status = ?, updated_at = ?
     WHERE id = ?`,
    category?.trim() || existing.category,
    description?.trim() || existing.description,
    staffName !== undefined ? staffName.trim() : existing.staff_name,
    amount !== undefined ? roundMoney(Number(amount)) : existing.amount,
    status ?? existing.status,
    dt.iso,
    id
  );

  const updated = req.db.get(`SELECT * FROM expenses WHERE id = ?`, id);
  recordAuditLog(req.db, {
    actor: toAuditActor(req.user!),
    action: status === 'ARCHIVED' ? 'EXPENSE_ARCHIVED' : 'EXPENSE_UPDATED',
    entityType: 'expenses',
    entityId: id,
    propertyId: Number(existing.property_id),
    previousValue: existing,
    newValue: updated,
  });

  res.json({ expense: updated });
});

export default router;
