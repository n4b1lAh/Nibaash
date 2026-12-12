import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Building2,
  Calendar,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Phone,
  Search,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { apiRequest, downloadFileFromApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { formatBDT, formatDateStr, formatMonthLabel, getCurrentMonthDhaka, getTodayDhaka } from '../utils/format';
import { exportElementAsJpg, exportElementAsPdf } from '../utils/export';
import { LoadingIndicator } from '../components/LoadingIndicator';

interface SimpleReportDef {
  key: 'daily_collection' | 'total_outstanding_due' | 'cashier_wise_collection' | 'expense';
  en: string;
  bn: string;
  icon: typeof TrendingUp;
  adminOnly?: boolean;
}

const SIMPLE_REPORTS: SimpleReportDef[] = [
  {
    key: 'daily_collection',
    en: 'Monthly Collection Report',
    bn: 'মাসিক আদায় রিপোর্ট',
    icon: TrendingUp,
  },
  {
    key: 'total_outstanding_due',
    en: 'Due Report',
    bn: 'বকেয়া রিপোর্ট',
    icon: AlertCircle,
  },
  {
    key: 'cashier_wise_collection',
    en: 'Cashier Collection Report',
    bn: 'ক্যাশিয়ার আদায় রিপোর্ট',
    icon: Users,
    adminOnly: true,
  },
  {
    key: 'expense',
    en: 'Expense Report',
    bn: 'খরচ রিপোর্ট',
    icon: Wallet,
    adminOnly: true,
  },
];

const SUMMARY_LABELS: Record<string, { en: string; bn: string; isCount?: boolean }> = {
  transactionCount: { en: 'Payments', bn: 'মোট লেনদেন', isCount: true },
  totalReceived: { en: 'Total Collected', bn: 'মোট আদায়' },
  totalCash: { en: 'Cash', bn: 'নগদ (Cash)' },
  totalBkash: { en: 'bKash', bn: 'বিকাশ (bKash)' },
  totalExcessToDeposit: { en: 'To Deposit', bn: 'ডিপোজিটে জমা' },
  unpaidBillsCount: { en: 'Due Bills', bn: 'বকেয়া বিল', isCount: true },
  totalOutstandingDue: { en: 'Total Due', bn: 'মোট বকেয়া' },
  expenseCount: { en: 'Total Items', bn: 'খরচের সংখ্যা', isCount: true },
  totalExpenses: { en: 'Total Expenses', bn: 'মোট খরচ' },
  totalCollectors: { en: 'Cashiers', bn: 'ক্যাশিয়ার সংখ্যা', isCount: true },
  grandTotalCollected: { en: 'Total Collected', bn: 'মোট আদায়' },
};

interface ReportData {
  reportType: string;
  title: string;
  generatedAt: string;
  columns: Array<{ key: string; label: string; isCurrency?: boolean }>;
  rows: Array<Record<string, unknown>>;
  summary: Record<string, number | string>;
}

interface DueReminderRow {
  tenant_id: number;
  tenant_name: string;
  mobile: string;
  property_name: string;
  floor?: string;
  unit_number: string;
  outstanding_months_csv: string;
  outstanding_months_count: number;
  total_due: number;
  last_payment_date: string | null;
  overdue_days: number;
  is_overdue: boolean;
}

function getMonthDateBounds(yyyyMm: string): { startDate: string; endDate: string } {
  const [y, m] = yyyyMm.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    startDate: `${yyyyMm}-01`,
    endDate: `${yyyyMm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function ReportsPage() {
  const { user, properties, selectedPropertyId, setSelectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();
  const exportRef = useRef<HTMLDivElement | null>(null);

  const today = getTodayDhaka();
  const [viewMode, setViewMode] = useState<'REPORTS' | 'REMINDERS'>('REPORTS');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthDhaka());
  const [reportKey, setReportKey] = useState<SimpleReportDef['key']>('daily_collection');
  const [search, setSearch] = useState('');
  const [report, setReport] = useState<ReportData | null>(null);
  const [reminders, setReminders] = useState<DueReminderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const visibleReports = SIMPLE_REPORTS.filter((r) => !r.adminOnly || user?.role === 'ADMIN');
  const activeReportDef = visibleReports.find((r) => r.key === reportKey) ?? visibleReports[0];

  const buildQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (selectedPropertyId !== 'ALL') params.set('propertyId', String(selectedPropertyId));
    const { startDate, endDate } = getMonthDateBounds(selectedMonth);
    params.set('startDate', startDate);
    params.set('endDate', endDate);
    params.set('month', selectedMonth);
    if (search.trim()) params.set('search', search.trim());
    return params.toString();
  }, [selectedPropertyId, selectedMonth, search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery();
      if (viewMode === 'REMINDERS') {
        const res = await apiRequest<{ reminders: DueReminderRow[] }>(
          `/reports/due-reminders?${qs}`
        );
        setReminders(res.reminders);
      } else {
        const res = await apiRequest<{ report: ReportData }>(`/reports/${reportKey}?${qs}`);
        setReport(res.report);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [viewMode, reportKey, buildQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExcelExport = async () => {
    setExporting(true);
    try {
      await downloadFileFromApi(
        `/reports/${reportKey}/export/excel?${buildQuery()}`,
        `nibash_${reportKey}_${selectedMonth}.xlsx`
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Excel export failed');
    } finally {
      setExporting(false);
    }
  };

  const handlePdfExport = async () => {
    if (!exportRef.current) return;
    setExporting(true);
    try {
      await exportElementAsPdf(exportRef.current, `nibash_${reportKey}_${selectedMonth}.pdf`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleJpgExport = async () => {
    if (!exportRef.current) return;
    setExporting(true);
    try {
      await exportElementAsJpg(exportRef.current, `nibash_${reportKey}_${selectedMonth}.jpg`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'JPG export failed');
    } finally {
      setExporting(false);
    }
  };

  const selectedPropName =
    selectedPropertyId === 'ALL'
      ? t('allProperties')
      : properties.find((p) => p.id === selectedPropertyId)?.name ||
        user?.assignedPropertyName ||
        '';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <FileBarChart2 className="w-7 h-7 text-teal-700" />
          {t('navReports')}
        </h1>

        <div className="inline-flex bg-white p-1 rounded-2xl border border-slate-200 shadow-2xs self-start">
          <button
            onClick={() => setViewMode('REPORTS')}
            className={`px-4 py-2 rounded-xl font-bold text-sm transition ${
              viewMode === 'REPORTS' ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600'
            }`}
          >
            {lang === 'bn' ? 'মাসিক রিপোর্ট' : 'Monthly Reports'}
          </button>
          <button
            onClick={() => setViewMode('REMINDERS')}
            className={`px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-1.5 transition ${
              viewMode === 'REMINDERS' ? 'bg-rose-600 text-white shadow-xs' : 'text-rose-700'
            }`}
          >
            <BellRing className="w-4 h-4" />
            {t('dueReminders')}
          </button>
        </div>
      </div>

      {/* Super-Simple 3-Step Selector Card: 1) Month, 2) Property, 3) Report Type */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
        {/* Step 1 & 2: Pick One Month + Pick Property */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 items-end">
          <div>
            <label className="block text-xs font-extrabold uppercase text-slate-500 mb-1.5 flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-teal-700" />
              {lang === 'bn' ? '১. মাস নির্বাচন করুন' : '1. Select Month'}
            </label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full h-12 px-3.5 rounded-xl border-2 border-teal-300 bg-teal-50/40 font-extrabold text-base text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold uppercase text-slate-500 mb-1.5 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-teal-700" />
              {lang === 'bn' ? '২. প্রপার্টি নির্বাচন করুন' : '2. Select Property'}
            </label>
            {user?.role === 'ADMIN' ? (
              <select
                value={selectedPropertyId}
                onChange={(e) =>
                  setSelectedPropertyId(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                }
                className="w-full h-12 px-3.5 rounded-xl border-2 border-slate-300 bg-white font-bold text-base text-slate-900"
              >
                <option value="ALL">{t('allProperties')}</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="h-12 px-3.5 rounded-xl border-2 border-slate-200 bg-slate-50 flex items-center font-bold text-slate-800 truncate">
                {user?.assignedPropertyName}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-extrabold uppercase text-slate-500 mb-1.5">
              {lang === 'bn' ? 'খুঁজুন (ঐচ্ছিক)' : 'Search (Optional)'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-4" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={lang === 'bn' ? 'নাম, রুম বা মোবাইল...' : 'Tenant, room, mobile...'}
                className="w-full h-12 pl-10 pr-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Step 3: Tap Report Type (Only the 4 essential reports!) */}
        {viewMode === 'REPORTS' && (
          <div className="pt-2 border-t border-slate-100">
            <div className="text-xs font-extrabold uppercase text-slate-500 mb-2">
              {lang === 'bn' ? '৩. রিপোর্ট বাছাই করুন' : '3. Choose Report'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {visibleReports.map((r) => {
                const Icon = r.icon;
                const active = reportKey === r.key;
                return (
                  <button
                    key={r.key}
                    onClick={() => setReportKey(r.key)}
                    className={`h-13 px-4 rounded-xl border-2 font-bold text-sm flex items-center justify-center gap-2 transition ${
                      active
                        ? 'bg-teal-700 border-teal-800 text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-teal-50 hover:border-teal-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{lang === 'bn' ? r.bn : r.en}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Clean Report Output Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Top Export Bar */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-base font-extrabold text-slate-900">
              {viewMode === 'REMINDERS'
                ? t('dueReminders')
                : lang === 'bn'
                  ? activeReportDef.bn
                  : activeReportDef.en}
            </div>
            <div className="text-xs font-semibold text-slate-500">
              {formatMonthLabel(selectedMonth, lang)} • {selectedPropName}
            </div>
          </div>

          {user?.role === 'ADMIN' && (
            <div className="flex flex-wrap gap-2">
              {viewMode === 'REPORTS' && (
                <button
                  onClick={handleExcelExport}
                  disabled={exporting}
                  className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Excel
                </button>
              )}
              <button
                onClick={handlePdfExport}
                disabled={exporting}
                className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                PDF
              </button>
              <button
                onClick={handleJpgExport}
                disabled={exporting}
                className="h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5"
              >
                <ImageIcon className="w-4 h-4" />
                JPG
              </button>
            </div>
          )}
        </div>

        {/* Exportable Report Body */}
        <div ref={exportRef} className="p-5 space-y-5 bg-white">
          {viewMode === 'REMINDERS' ? (
            loading ? (
              <LoadingIndicator />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200">
                    <div className="text-xs font-bold text-rose-700">
                      {lang === 'bn' ? 'বকেয়া ভাড়াটিয়া' : 'Tenants With Due'}
                    </div>
                    <div className="text-2xl font-extrabold text-rose-900 mt-0.5">
                      {reminders.length}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200">
                    <div className="text-xs font-bold text-rose-700">{t('totalOutstanding')}</div>
                    <div className="text-2xl font-extrabold text-rose-900 mt-0.5">
                      {formatBDT(
                        reminders.reduce((s, r) => s + Number(r.total_due), 0),
                        lang
                      )}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-sm text-left min-w-[760px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold text-slate-600">
                      <tr>
                        <th className="p-3.5">{t('tenantName')}</th>
                        <th className="p-3.5">{t('mobileNumber')}</th>
                        <th className="p-3.5">{t('property')} / {t('unitNo')}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'বকেয়া মাস' : 'Due Months'}</th>
                        <th className="p-3.5 text-right">{t('totalOutstanding')}</th>
                        <th className="p-3.5">{lang === 'bn' ? 'সর্বশেষ জমা' : 'Last Paid'}</th>
                        <th className="p-3.5 text-right">{lang === 'bn' ? 'বাকি দিন' : 'Overdue'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reminders.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-10 text-center text-slate-500 font-semibold">
                            {t('noRecords')}
                          </td>
                        </tr>
                      ) : (
                        reminders.map((r) => (
                          <tr key={r.tenant_id} className="hover:bg-rose-50/40">
                            <td className="p-3.5 font-bold text-slate-900">{r.tenant_name}</td>
                            <td className="p-3.5">
                              <a
                                href={`tel:${r.mobile}`}
                                className="inline-flex items-center gap-1.5 font-bold text-teal-800 hover:underline"
                              >
                                <Phone className="w-3.5 h-3.5" /> {r.mobile}
                              </a>
                            </td>
                            <td className="p-3.5">
                              <span className="font-extrabold text-slate-900">
                                {r.unit_number}
                                {r.floor ? ` (${r.floor})` : ''}
                              </span>
                              <span className="text-xs text-slate-500 block">{r.property_name}</span>
                            </td>
                            <td className="p-3.5 font-mono text-xs">{r.outstanding_months_csv}</td>
                            <td className="p-3.5 text-right font-extrabold text-rose-700">
                              {formatBDT(r.total_due, lang)}
                            </td>
                            <td className="p-3.5">{formatDateStr(r.last_payment_date, lang)}</td>
                            <td className="p-3.5 text-right font-bold text-rose-800">
                              {r.overdue_days} {lang === 'bn' ? 'দিন' : 'days'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )
          ) : loading || !report ? (
            <LoadingIndicator />
          ) : (
            <>
              {/* Clean Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {Object.entries(report.summary).map(([k, v]) => {
                  const meta = SUMMARY_LABELS[k];
                  const label = meta
                    ? lang === 'bn'
                      ? meta.bn
                      : meta.en
                    : k.replace(/([A-Z])/g, ' $1');
                  const isCount =
                    meta?.isCount ||
                    k.toLowerCase().includes('count') ||
                    k.toLowerCase().includes('collectors');
                  return (
                    <div
                      key={k}
                      className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200"
                    >
                      <div className="text-xs font-bold text-slate-500 truncate">{label}</div>
                      <div className="text-xl font-extrabold text-slate-900 mt-1">
                        {typeof v === 'number' && !isCount ? formatBDT(v, lang) : v}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Clean Data Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm text-left min-w-[760px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
                    <tr>
                      {report.columns.map((c) => (
                        <th
                          key={c.key}
                          className={`p-3.5 ${c.isCurrency ? 'text-right' : 'text-left'}`}
                        >
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.rows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={report.columns.length}
                          className="p-10 text-center text-slate-500 font-semibold"
                        >
                          {t('noRecords')}
                        </td>
                      </tr>
                    ) : (
                      report.rows.map((row, idx) => (
                        <tr
                          key={idx}
                          className={
                            idx % 2 === 1
                              ? 'bg-slate-50/50 hover:bg-teal-50/40'
                              : 'hover:bg-teal-50/40'
                          }
                        >
                          {report.columns.map((c) => {
                            const val = row[c.key];
                            const isDiscountCol = c.key.includes('discount') && Number(val) > 0;
                            const isDateCol = c.key.endsWith('_date');
                            return (
                              <td
                                key={c.key}
                                className={`p-3.5 ${
                                  c.isCurrency ? 'text-right font-bold text-slate-900' : 'text-slate-700'
                                }`}
                              >
                                {isDiscountCol ? (
                                  <span className="bg-yellow-200 text-yellow-950 font-extrabold px-2 py-0.5 rounded-lg">
                                    {formatBDT(Number(val), lang)}
                                  </span>
                                ) : c.isCurrency ? (
                                  formatBDT(Number(val ?? 0), lang)
                                ) : isDateCol ? (
                                  formatDateStr(String(val ?? ''), lang)
                                ) : (
                                  String(val ?? '—')
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
