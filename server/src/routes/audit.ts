import { Router } from 'express';
import { requireAuth, resolveScopedPropertyId } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const startDate = req.query.startDate as string | undefined;
    const endDate = req.query.endDate as string | undefined;
    const action = req.query.action as string | undefined;
    const search = String(req.query.search ?? '').trim().toLowerCase();

    const params: unknown[] = [];
    let where = `WHERE 1=1`;
    if (propertyId) {
      where += ` AND al.property_id = ?`;
      params.push(propertyId);
    }
    if (startDate && endDate) {
      where += ` AND al.audit_date BETWEEN ? AND ?`;
      params.push(startDate, endDate);
    }
    if (action && action !== 'ALL') {
      where += ` AND al.action = ?`;
      params.push(action);
    }
    if (search) {
      const q = `%${search}%`;
      where += ` AND (LOWER(al.user_name) LIKE ? OR LOWER(al.action) LIKE ? OR LOWER(COALESCE(p.name, '')) LIKE ? OR LOWER(COALESCE(t.name, '')) LIKE ? OR LOWER(COALESCE(al.new_value, '')) LIKE ?)`;
      params.push(q, q, q, q, q);
    }

    const logs = req.db.all(
      `SELECT al.*, p.name AS property_name, t.name AS tenant_name
       FROM audit_logs al
       LEFT JOIN properties p ON p.id = al.property_id
       LEFT JOIN tenants t ON t.id = al.tenant_id
       ${where}
       ORDER BY al.id DESC
       LIMIT 300`,
      ...params
    );

    res.json({ logs });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
