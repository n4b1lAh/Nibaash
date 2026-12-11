import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CheckCircle2,
  DoorOpen,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { PosReceiptData, UnitItem, VisualStatus } from '../types';
import { formatBDT, formatFullDateWithDay, getTodayDhaka } from '../utils/format';
import { UnitCard } from '../components/UnitCard';
import { CollectPaymentModal } from '../components/CollectPaymentModal';
import { PosReceiptModal } from '../components/PosReceiptModal';
import { LoadingIndicator } from '../components/LoadingIndicator';

interface DashboardResponse {
  currentMonth: string;
  todayDate: string;
  kpis: {
    totalProperties: number;
    occupiedUnits: number;
    vacantUnits: number;
    totalUnits: number;
    currentMonthOriginalRent: number;
    currentMonthDiscounts: number;
    currentMonthTotalRent: number;
    totalCollection: number;
    todayCollection: number;
    todayCashCollection: number;
    todayBkashCollection: number;
    totalOutstandingDue: number;
    previousMonthOutstandingDue: number;
    totalSecurityDepositHeld: number;
    totalExpenses: number;
    salaryExpenses: number;
  };
  propertyBreakdown: Array<{
    id: number;
    name: string;
    occupied_units: number;
    vacant_units: number;
    current_month_rent: number;
    current_month_collection: number;
    total_outstanding_due: number;
    current_month_expenses: number;
  }>;
  backupFailureAlert: string | null;
}

export function DashboardPage() {
  const { user, selectedPropertyId, setSelectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();
  const navigate = useNavigate();

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [units, setUnits] = useState<UnitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | VisualStatus>('ALL');

  const [collectUnit, setCollectUnit] = useState<UnitItem | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<PosReceiptData | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const propQuery =
        selectedPropertyId !== 'ALL' ? `?propertyId=${selectedPropertyId}` : '';
      const [dashRes, unitsRes] = await Promise.all([
        apiRequest<DashboardResponse>(`/reports/dashboard${propQuery}`),
        apiRequest<{ units: UnitItem[] }>(`/units${propQuery}`),
      ]);
      setDashboard(dashRes);
      setUnits(unitsRes.units);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [selectedPropertyId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredUnits = units.filter((u) => {
    if (statusFilter !== 'ALL' && u.visualStatus !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${u.unit_number} ${u.property_name} ${u.tenant_name ?? ''} ${u.tenant_mobile ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const counts = {
    ALL: units.length,
    GREEN: units.filter((u) => u.visualStatus === 'GREEN').length,
    BLUE: units.filter((u) => u.visualStatus === 'BLUE').length,
    RED: units.filter((u) => u.visualStatus === 'RED').length,
    GREY: units.filter((u) => u.visualStatus === 'GREY').length,
  };

  return (
    <div className="space-y-6">
      {/* Backup Failure Notification Banner (Admin Only) */}
      {user?.role === 'ADMIN' && dashboard?.backupFailureAlert && (
        <div className="p-4 rounded-2xl bg-rose-100 border-2 border-rose-400 text-rose-950 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-6 h-6 text-rose-700 shrink-0" />
            <div>
              <div className="font-bold">Backup Alert / ব্যাকআপ সতর্কতা</div>
              <div className="text-sm">{dashboard.backupFailureAlert}</div>
            </div>
          </div>
          <button
            onClick={() => navigate('/backups')}
            className="px-4 py-2 rounded-xl bg-rose-700 text-white font-bold text-sm shrink-0"
          >
            {t('navBackups')}
          </button>
        </div>
      )}

      {/* Header + Quick Cashier Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            {user?.role === 'ADMIN'
              ? lang === 'bn'
                ? 'কেন্দ্রীয় ড্যাশবোর্ড'
                : 'Centralized Dashboard'
              : lang === 'bn'
                ? 'ক্যাশিয়ার হোম — রুম ও দোকান'
                : 'Cashier Home — Rooms & Shops'}
          </h1>
          <div className="mt-1.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-teal-50 border border-teal-200 text-teal-950 font-bold text-sm">
              <CalendarDays className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{formatFullDateWithDay(dashboard?.todayDate || getTodayDhaka(), lang)}</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => navigate('/tenants?action=new')}
            className="h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm flex items-center gap-2 shadow-xs"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t('addTenant')}</span>
          </button>
          <button
            onClick={loadData}
            className="h-11 px-3.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-sm flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('refresh')}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      {dashboard && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {user?.role === 'ADMIN' && (
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold mb-1">
                <span>{t('totalProperties')}</span>
                <Building2 className="w-4 h-4 text-teal-600" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900">
                {dashboard.kpis.totalProperties}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {t('occupiedUnits')}: <strong>{dashboard.kpis.occupiedUnits}</strong> •{' '}
                {t('vacantUnits')}: <strong>{dashboard.kpis.vacantUnits}</strong>
              </div>
            </div>
          )}

          {user?.role === 'CASHIER' && (
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold mb-1">
                <span>{t('todayCollection')}</span>
                <Wallet className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-extrabold text-emerald-700">
                {formatBDT(dashboard.kpis.todayCollection, lang)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {t('cash')}: {formatBDT(dashboard.kpis.todayCashCollection, lang)} • {t('bkash')}:{' '}
                {formatBDT(dashboard.kpis.todayBkashCollection, lang)}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 text-xs font-bold mb-1">
              <span>{t('currentMonthRent')}</span>
              <DoorOpen className="w-4 h-4 text-slate-500" />
            </div>
            <div className="text-2xl font-extrabold text-slate-900">
              {formatBDT(dashboard.kpis.currentMonthTotalRent, lang)}
            </div>
            {dashboard.kpis.currentMonthDiscounts > 0 && (
              <div className="text-xs bg-yellow-100 text-yellow-900 font-bold px-2 py-0.5 rounded inline-block mt-1">
                {t('discount')}: {formatBDT(dashboard.kpis.currentMonthDiscounts, lang)}
              </div>
            )}
          </div>

          <div className="bg-emerald-50 rounded-2xl p-4 border border-emerald-200 shadow-xs">
            <div className="flex items-center justify-between text-emerald-800 text-xs font-bold mb-1">
              <span>{t('totalCollection')}</span>
              <TrendingUp className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-2xl font-extrabold text-emerald-800">
              {formatBDT(dashboard.kpis.totalCollection, lang)}
            </div>
            <div className="text-xs text-emerald-700 mt-1">
              {t('todayCollection')}: <strong>{formatBDT(dashboard.kpis.todayCollection, lang)}</strong>
            </div>
          </div>

          <div className="bg-rose-50 rounded-2xl p-4 border border-rose-200 shadow-xs">
            <div className="flex items-center justify-between text-rose-800 text-xs font-bold mb-1">
              <span>{t('totalOutstanding')}</span>
              <AlertTriangle className="w-4 h-4 text-rose-700" />
            </div>
            <div className="text-2xl font-extrabold text-rose-800">
              {formatBDT(dashboard.kpis.totalOutstandingDue, lang)}
            </div>
            <div className="text-xs text-rose-700 mt-1">
              {t('prevMonthDue')}:{' '}
              <strong>{formatBDT(dashboard.kpis.previousMonthOutstandingDue, lang)}</strong>
            </div>
          </div>

          <div className="bg-indigo-50 rounded-2xl p-4 border border-indigo-200 shadow-xs">
            <div className="flex items-center justify-between text-indigo-800 text-xs font-bold mb-1">
              <span>{t('securityDepositHeld')}</span>
              <ShieldCheck className="w-4 h-4 text-indigo-700" />
            </div>
            <div className="text-2xl font-extrabold text-indigo-900">
              {formatBDT(dashboard.kpis.totalSecurityDepositHeld, lang)}
            </div>
            <div className="text-[11px] text-indigo-700 mt-1">{t('separateLedgerNote')}</div>
          </div>

          {user?.role === 'ADMIN' && (
            <div className="bg-amber-50 rounded-2xl p-4 border border-amber-200 shadow-xs">
              <div className="flex items-center justify-between text-amber-900 text-xs font-bold mb-1">
                <span>{t('totalExpenses')}</span>
                <Wallet className="w-4 h-4 text-amber-700" />
              </div>
              <div className="text-2xl font-extrabold text-amber-950">
                {formatBDT(dashboard.kpis.totalExpenses, lang)}
              </div>
              <div className="text-xs text-amber-800 mt-1">
                {t('salaryExpenses')}:{' '}
                <strong>{formatBDT(dashboard.kpis.salaryExpenses, lang)}</strong>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Admin Property-wise Quick Switcher Cards (When viewing ALL properties) */}
      {user?.role === 'ADMIN' &&
        selectedPropertyId === 'ALL' &&
        dashboard &&
        dashboard.propertyBreakdown.length > 1 && (
          <div>
            <h2 className="text-base font-extrabold text-slate-800 mb-2.5">
              {lang === 'bn' ? 'প্রপার্টি অনুযায়ী সারসংক্ষেপ' : 'Property-wise Overview'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {dashboard.propertyBreakdown.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPropertyId(p.id)}
                  className="text-left bg-white hover:bg-teal-50/50 border-2 border-slate-200 hover:border-teal-400 rounded-2xl p-4 transition shadow-xs"
                >
                  <div className="font-extrabold text-slate-900 truncate">{p.name}</div>
                  <div className="text-xs text-slate-500 mt-0.5 mb-2">
                    {t('occupiedUnits')}: {p.occupied_units} • {t('vacantUnits')}: {p.vacant_units}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100">
                    <div>
                      <span className="text-slate-500 block">{t('totalCollection')}</span>
                      <span className="font-bold text-emerald-700">
                        {formatBDT(p.current_month_collection, lang)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{t('remaining')}</span>
                      <span className="font-bold text-rose-700">
                        {formatBDT(p.total_outstanding_due, lang)}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

      {/* Visual Room / Shop Grid Controls */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
          {/* Status Color Filter Pills */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { key: 'ALL', label: t('filterAll'), cls: 'bg-slate-800 text-white' },
                { key: 'GREEN', label: t('statusPaid'), cls: 'bg-emerald-600 text-white' },
                { key: 'BLUE', label: t('statusPartial'), cls: 'bg-blue-600 text-white' },
                { key: 'RED', label: t('statusOverdue'), cls: 'bg-rose-600 text-white' },
                { key: 'GREY', label: t('statusVacant'), cls: 'bg-slate-500 text-white' },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                onClick={() => setStatusFilter(f.key)}
                className={`px-3.5 py-2 rounded-xl text-sm font-bold transition ${
                  statusFilter === f.key
                    ? `${f.cls} shadow-sm scale-[1.02]`
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f.label} ({counts[f.key]})
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative w-full md:w-80">
            <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full h-11 pl-10 pr-4 rounded-xl border-2 border-slate-200 text-sm"
            />
          </div>
        </div>

        {/* Visual Unit Grid */}
        {loading ? (
          <LoadingIndicator />
        ) : filteredUnits.length === 0 ? (
          <div className="py-12 text-center text-slate-500 font-semibold">{t('noRecords')}</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4 pt-2">
            {filteredUnits.map((unit) => (
              <UnitCard
                key={unit.id}
                unit={unit}
                onCollectRent={(u) => setCollectUnit(u)}
                onViewTenant={(u) => navigate(`/tenants?tenantId=${u.current_tenant_id}`)}
                onAssignTenant={(u) =>
                  navigate(`/tenants?action=new&unitId=${u.id}&propertyId=${u.property_id}`)
                }
              />
            ))}
          </div>
        )}
      </div>

      {/* Collect Payment Modal */}
      {collectUnit && collectUnit.current_tenant_id && (
        <CollectPaymentModal
          tenantId={collectUnit.current_tenant_id}
          tenantName={collectUnit.tenant_name || ''}
          unitNumber={collectUnit.unit_number}
          propertyName={collectUnit.property_name}
          currentMonthDue={collectUnit.currentMonthDue}
          previousMonthsDue={collectUnit.previousMonthsDue}
          totalOutstanding={collectUnit.totalOutstanding}
          securityDepositBalance={collectUnit.securityDepositBalance}
          onClose={() => setCollectUnit(null)}
          onSuccess={(receipt) => {
            setCollectUnit(null);
            setActiveReceipt(receipt);
            loadData();
          }}
        />
      )}

      {/* POS Receipt Modal (ZERO monetary amounts) */}
      {activeReceipt && (
        <PosReceiptModal
          receipt={activeReceipt}
          onClose={() => setActiveReceipt(null)}
          onPrinted={(updated) => setActiveReceipt(updated)}
        />
      )}
    </div>
  );
}
