import { Router } from 'express';
import { requireAuth, resolveScopedPropertyId } from '../middleware/auth.js';
import {
  exportReportToExcelBuffer,
  generateReport,
  getDashboardOverview,
  getDueReminders,
  ReportType,
} from '../services/reports.js';

const router = Router();
router.use(requireAuth);

const ADMIN_ONLY_REPORTS: ReportType[] = [
  'property_wise_income',
  'expense',
  'salary_expense',
  'profit_loss',
  'cashier_wise_collection',
];

const ALL_REPORTS: ReportType[] = [
  'daily_collection',
  'monthly_collection',
  'total_outstanding_due',
  'previous_month_due',
  'property_wise_income',
  'cash_collection',
  'bkash_collection',
  'security_deposit',
  'expense',
  'salary_expense',
  'discount',
  'profit_loss',
  'tenant_due_history',
  'payment_receipt_history',
  'cashier_wise_collection',
];

router.get('/dashboard', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const overview = getDashboardOverview(req.db, propertyId);

    // Strip expense KPIs if Cashier
    if (req.user!.role === 'CASHIER') {
      overview.kpis.totalExpenses = 0;
      overview.kpis.salaryExpenses = 0;
      overview.kpis.allTimeExpenses = 0;
      overview.backupFailureAlert = null;
    }

    res.json(overview);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/due-reminders', (req, res) => {
  try {
    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const search = req.query.search as string | undefined;
    const reminders = getDueReminders(req.db, { propertyId, search });
    res.json({ reminders });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/:reportType', (req, res) => {
  try {
    const reportType = req.params.reportType as ReportType;
    if (!ALL_REPORTS.includes(reportType)) {
      res.status(400).json({ error: `Unknown report type: ${reportType}` });
      return;
    }
    if (req.user!.role === 'CASHIER' && ADMIN_ONLY_REPORTS.includes(reportType)) {
      res.status(403).json({ error: 'This report is restricted to Super Admin / Owner only' });
      return;
    }

    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const report = generateReport(req.db, reportType, {
      propertyId,
      startDate: req.query.startDate as string | undefined,
      endDate: req.query.endDate as string | undefined,
      month: req.query.month as string | undefined,
      search: req.query.search as string | undefined,
    });

    res.json({ report });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/:reportType/export/excel', async (req, res) => {
  try {
    const reportType = req.params.reportType as ReportType;
    if (!ALL_REPORTS.includes(reportType)) {
      res.status(400).json({ error: `Unknown report type: ${reportType}` });
      return;
    }
    if (req.user!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Admin permission required to export financial reports' });
      return;
    }

    const propertyId = resolveScopedPropertyId(
      req.user!,
      req.query.propertyId as string | undefined
    );
    const report = generateReport(req.db, reportType, {
      propertyId,
      startDate: req.query.startDate as string | undefined,
      endDate: req.query.endDate as string | undefined,
      month: req.query.month as string | undefined,
      search: req.query.search as string | undefined,
    });

    const buffer = await exportReportToExcelBuffer(report);
    const filename = `nibash_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    const status = (err as { status?: number }).status ?? 400;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

export default router;
