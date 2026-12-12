import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Edit3, Percent, RotateCcw, Search, X, Zap } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { ElectricityMode } from '../types';
import { formatBDT, formatDateStr, formatMonthLabel, getCurrentMonthDhaka } from '../utils/format';
import { LoadingIndicator } from '../components/LoadingIndicator';

interface BillRow {
  id: number;
  tenant_id: number;
  property_name: string;
  unit_number: string;
  tenant_name: string;
  tenant_mobile: string;
  tenant_status?: 'ACTIVE' | 'INACTIVE';
  tenant_move_out_date?: string | null;
  billing_month: string;
  base_rent: number;
  electricity_mode: ElectricityMode;
  electricity_amount: number;
  discount_amount: number;
  total_payable: number;
  amount_paid: number;
  remaining_amount: number;
  status: 'UNPAID' | 'PARTIAL' | 'PAID';
  is_overdue: boolean;
  previous_reading: number | null;
  current_reading: number | null;
  units_consumed: number | null;
  rate_per_unit: number | null;
  last_meter_reading: number;
}

interface DiscountItem {
  id: number;
  amount: number;
  reason: string;
  status: 'ACTIVE' | 'REVERSED';
  applied_by_name: string;
  applied_by_role: string;
  applied_at: string;
}

export function BillingPage() {
  const { user, selectedPropertyId } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const { lang, t } = useLanguage();

  const [month, setMonth] = useState(getCurrentMonthDhaka());
  const [search, setSearch] = useState('');
  const [bills, setBills] = useState<BillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  // Electricity Modal + Meter History
  const [elecBill, setElecBill] = useState<BillRow | null>(null);
  const [elecMode, setElecMode] = useState<ElectricityMode>('METER');
  const [fixedAmt, setFixedAmt] = useState('0');
  const [prevRead, setPrevRead] = useState('0');
  const [currRead, setCurrRead] = useState('0');
  const [unitRate, setUnitRate] = useState('10');
  const [elecHistory, setElecHistory] = useState<
    Array<{
      id: number;
      billing_month: string;
      billing_mode: ElectricityMode;
      previous_reading: number | null;
      current_reading: number | null;
      units_consumed: number | null;
      rate_per_unit: number | null;
      total_bill: number;
    }>
  >([]);

  // Manage Discount Modal (Add + Edit + Undo/Reverse!)
  const [discountBill, setDiscountBill] = useState<BillRow | null>(null);
  const [billDiscounts, setBillDiscounts] = useState<DiscountItem[]>([]);
  const [loadingDiscounts, setLoadingDiscounts] = useState(false);
  const [discountAmt, setDiscountAmt] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [editingDiscount, setEditingDiscount] = useState<DiscountItem | null>(null);

  const loadBills = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ month });
      if (selectedPropertyId !== 'ALL') params.set('propertyId', String(selectedPropertyId));
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{ bills: BillRow[] }>(`/billing/bills?${params.toString()}`);
      setBills(res.bills);
    } finally {
      setLoading(false);
    }
  }, [month, selectedPropertyId, search]);

  useEffect(() => {
    loadBills();
  }, [loadBills]);

  const loadBillDiscounts = async (billId: number) => {
    setLoadingDiscounts(true);
    try {
      const res = await apiRequest<{ discounts: DiscountItem[] }>(
        `/billing/bills/${billId}/discounts`
      );
      setBillDiscounts(res.discounts);
    } finally {
      setLoadingDiscounts(false);
    }
  };

  const openDiscountModal = async (b: BillRow) => {
    setDiscountBill(b);
    setEditingDiscount(null);
    setDiscountAmt('');
    setDiscountReason('');
    await loadBillDiscounts(b.id);
  };

  const handleGenerateMonth = async () => {
    setGenerating(true);
    try {
      const res = await apiRequest<{ generatedCount: number }>('/billing/generate-rent', {
        method: 'POST',
        body: JSON.stringify({
          billingMonth: month,
          propertyId: selectedPropertyId !== 'ALL' ? selectedPropertyId : undefined,
        }),
      });
      alert(
        lang === 'bn'
          ? `${formatMonthLabel(month, lang)} এর জন্য ${res.generatedCount}টি নতুন ভাড়া বিল তৈরি হয়েছে।`
          : `Generated ${res.generatedCount} new monthly rent bills for ${formatMonthLabel(month, lang)}.`
      );
      await loadBills();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bills');
    } finally {
      setGenerating(false);
    }
  };

  const openElecModal = async (b: BillRow) => {
    setElecBill(b);
    setElecMode(b.electricity_mode);
    setFixedAmt(String(b.electricity_amount || 0));
    setPrevRead(String(b.previous_reading ?? b.last_meter_reading ?? 0));
    setCurrRead(String(b.current_reading ?? b.last_meter_reading ?? 0));
    setUnitRate(String(b.rate_per_unit ?? 10));
    setElecHistory([]);
    try {
      const res = await apiRequest<{
        history: Array<{
          id: number;
          billing_month: string;
          billing_mode: ElectricityMode;
          previous_reading: number | null;
          current_reading: number | null;
          units_consumed: number | null;
          rate_per_unit: number | null;
          total_bill: number;
        }>;
      }>(`/billing/electricity-history/${b.tenant_id}`);
      setElecHistory(res.history);
    } catch {
      setElecHistory([]);
    }
  };

  const submitElectricity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!elecBill) return;
    try {
      await apiRequest('/billing/electricity', {
        method: 'POST',
        body: JSON.stringify({
          monthlyBillId: elecBill.id,
          billingMode: elecMode,
          fixedAmount: Number(fixedAmt),
          previousReading: Number(prevRead),
          currentReading: Number(currRead),
          ratePerUnit: Number(unitRate),
        }),
      });
      setElecBill(null);
      await loadBills();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update electricity');
    }
  };

  const submitDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discountBill) return;
    try {
      if (editingDiscount) {
        await apiRequest(`/billing/discount/${editingDiscount.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            amount: Number(discountAmt),
            reason: discountReason.trim() || 'Updated discount',
          }),
        });
      } else {
        await apiRequest('/billing/discount', {
          method: 'POST',
          body: JSON.stringify({
            monthlyBillId: discountBill.id,
            amount: Number(discountAmt),
            reason: discountReason.trim() || 'Special discount',
          }),
        });
      }
      setEditingDiscount(null);
      setDiscountAmt('');
      setDiscountReason('');
      await loadBillDiscounts(discountBill.id);
      await loadBills();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save discount');
    }
  };

  const handleUndoDiscount = async (d: DiscountItem) => {
    if (!discountBill) return;
    const confirmed = window.confirm(
      lang === 'bn'
        ? `আপনি কি ${formatBDT(d.amount, lang)} ছাড়টি বাতিল (Undo) করতে চান? মূল বিলের বকেয়া পুনরায় আপডেট হবে এবং অডিট লগে রেকর্ড থাকবে।`
        : `Undo / Reverse this ${formatBDT(d.amount, lang)} discount? The bill total will be recalculated and logged in the Audit Log.`
    );
    if (!confirmed) return;

    try {
      await apiRequest(`/billing/discount/${d.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Discount undone / reversed' }),
      });
      if (editingDiscount?.id === d.id) {
        setEditingDiscount(null);
        setDiscountAmt('');
        setDiscountReason('');
      }
      await loadBillDiscounts(discountBill.id);
      await loadBills();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to undo discount');
    }
  };

  const meterUnitsPreview = Math.max(0, Number(currRead) - Number(prevRead));
  const meterTotalPreview = meterUnitsPreview * Number(unitRate || 0);

  const activeBills = bills.filter((b) => b.tenant_status !== 'INACTIVE');
  const movedOutBills = bills.filter((b) => b.tenant_status === 'INACTIVE');

  const renderMobileBillCard = (b: BillRow, isMovedOut: boolean) => (
    <div
      key={b.id}
      className={`rounded-2xl border p-4 shadow-2xs space-y-3 transition ${
        isMovedOut
          ? 'bg-slate-50/90 border-slate-200 opacity-65'
          : 'bg-white border-slate-200'
      }`}
    >
      {/* Card Header: Unit + Status */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-lg font-extrabold text-slate-900 leading-tight flex items-center gap-1.5 flex-wrap">
            <span>{b.unit_number}</span>
            {isMovedOut && (
              <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-extrabold uppercase">
                {lang === 'bn' ? 'ছেড়ে গেছেন' : 'MOVED OUT'}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 truncate">{b.property_name}</div>
        </div>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold shrink-0 ${
            b.status === 'PAID'
              ? 'bg-emerald-100 text-emerald-800'
              : b.status === 'PARTIAL'
                ? 'bg-blue-100 text-blue-800'
                : 'bg-rose-100 text-rose-800'
          }`}
        >
          {b.status}
        </span>
      </div>

      {/* Tenant Info */}
      <div className="text-sm border-b border-slate-100 pb-2.5">
        <div className="font-bold text-slate-900">{b.tenant_name}</div>
        <div className="text-xs text-slate-500">
          {b.tenant_mobile}
          {isMovedOut && b.tenant_move_out_date && (
            <span className="ml-2 text-slate-500 font-semibold">
              • {lang === 'bn' ? 'বিদায়ের তারিখ:' : 'Moved out:'}{' '}
              {formatDateStr(b.tenant_move_out_date, lang)}
            </span>
          )}
        </div>
      </div>

      {/* Numbers Grid (2 compact rows of 3 — fits any phone cleanly!) */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="bg-slate-50 rounded-xl p-2">
          <div className="text-[10px] text-slate-500 font-bold">{t('originalRent')}</div>
          <div className="font-extrabold text-slate-900 text-sm mt-0.5">
            {formatBDT(b.base_rent, lang)}
          </div>
        </div>
        <div className="bg-slate-50 rounded-xl p-2">
          <div className="text-[10px] text-slate-500 font-bold">
            {lang === 'bn' ? 'বিদ্যুৎ' : 'Electricity'}
          </div>
          <div className="font-extrabold text-slate-900 text-sm mt-0.5">
            {formatBDT(b.electricity_amount, lang)}
          </div>
          <div className="text-[10px] text-slate-400">{b.electricity_mode}</div>
        </div>
        <div
          className={`rounded-xl p-2 ${
            b.discount_amount > 0 ? 'bg-yellow-100 border border-yellow-300' : 'bg-slate-50'
          }`}
        >
          <div className="text-[10px] text-slate-600 font-bold">{t('discount')}</div>
          <div className="font-extrabold text-yellow-950 text-sm mt-0.5">
            {b.discount_amount > 0 ? `-${formatBDT(b.discount_amount, lang)}` : '—'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="bg-slate-100 rounded-xl p-2">
          <div className="text-[10px] text-slate-600 font-bold">{t('netPayable')}</div>
          <div className="font-extrabold text-slate-900 text-sm mt-0.5">
            {formatBDT(b.total_payable, lang)}
          </div>
        </div>
        <div className="bg-emerald-50 rounded-xl p-2">
          <div className="text-[10px] text-emerald-700 font-bold">{t('paid')}</div>
          <div className="font-extrabold text-emerald-800 text-sm mt-0.5">
            {formatBDT(b.amount_paid, lang)}
          </div>
        </div>
        <div className="bg-rose-50 rounded-xl p-2">
          <div className="text-[10px] text-rose-700 font-bold">{t('remaining')}</div>
          <div className="font-extrabold text-rose-800 text-sm mt-0.5">
            {formatBDT(b.remaining_amount, lang)}
          </div>
        </div>
      </div>

      {/* Thumb-Friendly Full-Width Action Buttons */}
      <div className={`grid ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'} gap-2 pt-1`}>
        <button
          onClick={() => openElecModal(b)}
          className="h-10 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-900 text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Zap className="w-4 h-4" />
          {t('enterMeter')}
        </button>
        {isAdmin && (
          <button
            onClick={() => openDiscountModal(b)}
            className="h-10 rounded-xl bg-yellow-100 hover:bg-yellow-200 border border-yellow-400 text-yellow-950 text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Percent className="w-4 h-4" />
            {b.discount_amount > 0
              ? lang === 'bn'
                ? 'ছাড় / বাতিল'
                : 'Edit / Undo'
              : t('applyDiscount')}
          </button>
        )}
      </div>
    </div>
  );

  const renderDesktopBillRow = (b: BillRow, isMovedOut: boolean) => (
    <tr
      key={b.id}
      className={
        isMovedOut
          ? 'bg-slate-50/90 opacity-60 hover:opacity-90 transition'
          : 'hover:bg-slate-50'
      }
    >
      <td className="p-3">
        <div className="font-extrabold text-slate-900">{b.unit_number}</div>
        <div className="text-xs text-slate-500">{b.property_name}</div>
      </td>
      <td className="p-3">
        <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
          <span>{b.tenant_name}</span>
          {isMovedOut && (
            <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-extrabold uppercase">
              {lang === 'bn' ? 'ছেড়ে গেছেন' : 'MOVED OUT'}
            </span>
          )}
        </div>
        <div className="text-xs text-slate-500">
          {b.tenant_mobile}
          {isMovedOut && b.tenant_move_out_date && (
            <span className="ml-1.5 text-slate-400">
              • {formatDateStr(b.tenant_move_out_date, lang)}
            </span>
          )}
        </div>
      </td>
      <td className="p-3 text-right font-bold">{formatBDT(b.base_rent, lang)}</td>
      <td className="p-3 text-right">
        <div className="font-bold">{formatBDT(b.electricity_amount, lang)}</div>
        <div className="text-[11px] text-slate-500">{b.electricity_mode}</div>
      </td>
      {/* SRS Section 8: Discount visually highlighted in YELLOW (Admin can click to edit/undo!) */}
      <td className="p-3 text-right">
        {b.discount_amount > 0 ? (
          isAdmin ? (
            <button
              type="button"
              onClick={() => openDiscountModal(b)}
              title={lang === 'bn' ? 'ছাড় এডিট বা বাতিল করুন' : 'Edit or Undo Discount'}
              className="inline-block bg-yellow-200 hover:bg-yellow-300 border border-yellow-400 text-yellow-950 font-extrabold px-2.5 py-0.5 rounded-lg transition"
            >
              -{formatBDT(b.discount_amount, lang)}
            </button>
          ) : (
            <span className="inline-block bg-yellow-100 border border-yellow-300 text-yellow-950 font-extrabold px-2.5 py-0.5 rounded-lg">
              -{formatBDT(b.discount_amount, lang)}
            </span>
          )
        ) : (
          <span className="text-slate-400">—</span>
        )}
      </td>
      <td className="p-3 text-right font-extrabold">{formatBDT(b.total_payable, lang)}</td>
      <td className="p-3 text-right font-bold text-emerald-700">
        {formatBDT(b.amount_paid, lang)}
      </td>
      <td className="p-3 text-right font-extrabold text-rose-700">
        {formatBDT(b.remaining_amount, lang)}
      </td>
      <td className="p-3">
        <div className="flex items-center justify-center gap-1.5">
          <button
            onClick={() => openElecModal(b)}
            className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-900 text-xs font-bold flex items-center gap-1"
          >
            <Zap className="w-3.5 h-3.5" />
            {t('enterMeter')}
          </button>
          {isAdmin && (
            <button
              onClick={() => openDiscountModal(b)}
              className="px-2.5 py-1.5 rounded-lg bg-yellow-100 hover:bg-yellow-200 border border-yellow-400 text-yellow-950 text-xs font-bold flex items-center gap-1"
            >
              <Percent className="w-3.5 h-3.5" />
              {b.discount_amount > 0
                ? lang === 'bn'
                  ? 'ছাড় / বাতিল'
                  : 'Edit / Undo'
                : t('applyDiscount')}
            </button>
          )}
        </div>
      </td>
    </tr>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {isAdmin ? t('navBilling') : lang === 'bn' ? 'বিদ্যুৎ বিল' : 'Electricity Bill'}
          </h1>
          <p className="text-sm text-slate-600">{formatMonthLabel(month, lang)}</p>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-11 px-3 rounded-xl border-2 border-slate-300 bg-white font-bold"
          />
          <button
            onClick={handleGenerateMonth}
            disabled={generating}
            className="h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm flex items-center gap-2 shadow-xs"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>{t('generateRent')}</span>
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 flex items-center justify-between gap-3">
        <div className="relative w-full sm:w-96">
          <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full h-11 pl-10 pr-4 rounded-xl border-2 border-slate-200 text-sm"
          />
        </div>
        {isAdmin && (
          <div className="text-xs font-semibold text-slate-600 hidden md:block">
            {lang === 'bn'
              ? 'হলুদ রঙ = ছাড় (ক্লিক করে এডিট বা বাতিল করতে পারবেন)'
              : 'Yellow highlight = Discount (click to edit or undo anytime)'}
          </div>
        )}
      </div>

      {/* Mobile Card View (Zero Left-Right Scroll!) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <LoadingIndicator size="sm" />
          </div>
        ) : bills.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 font-semibold">
            {t('noRecords')}
          </div>
        ) : (
          <>
            {activeBills.map((b) => renderMobileBillCard(b, false))}
            {movedOutBills.length > 0 && (
              <>
                <div className="pt-2 pb-1 px-1 flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                  <span className="h-px flex-1 bg-slate-200" />
                  <span>
                    {lang === 'bn'
                      ? `ছেড়ে যাওয়া ভাড়াটিয়া (${movedOutBills.length})`
                      : `Moved-Out Tenants (${movedOutBills.length})`}
                  </span>
                  <span className="h-px flex-1 bg-slate-200" />
                </div>
                {movedOutBills.map((b) => renderMobileBillCard(b, true))}
              </>
            )}
          </>
        )}
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-sm text-left min-w-[960px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">{t('property')} / {t('unitNo')}</th>
              <th className="p-3">{t('tenant')}</th>
              <th className="p-3 text-right">{t('originalRent')}</th>
              <th className="p-3 text-right">{t('totalElectricity')}</th>
              <th className="p-3 text-right">{t('discount')}</th>
              <th className="p-3 text-right">{t('netPayable')}</th>
              <th className="p-3 text-right">{t('paid')}</th>
              <th className="p-3 text-right">{t('remaining')}</th>
              <th className="p-3 text-center">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={9} className="p-4">
                  <LoadingIndicator size="sm" />
                </td>
              </tr>
            ) : bills.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-500">
                  {t('noRecords')}
                </td>
              </tr>
            ) : (
              <>
                {activeBills.map((b) => renderDesktopBillRow(b, false))}
                {movedOutBills.length > 0 && (
                  <>
                    <tr className="bg-slate-100/90 border-t-2 border-slate-200">
                      <td
                        colSpan={9}
                        className="px-3 py-2 text-[11px] font-extrabold uppercase tracking-wide text-slate-500"
                      >
                        {lang === 'bn'
                          ? `ছেড়ে যাওয়া ভাড়াটিয়া — এই মাসের আগের হিসাব (${movedOutBills.length})`
                          : `Moved-Out Tenants — Earlier Bills This Month (${movedOutBills.length})`}
                      </td>
                    </tr>
                    {movedOutBills.map((b) => renderDesktopBillRow(b, true))}
                  </>
                )}
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* Electricity Modal (All 4 Modes + Past Meter Reading History!) */}
      {elecBill && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setElecBill(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={submitElectricity}
            className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <Zap className="w-5 h-5 text-amber-500" />
              {t('enterMeter')} — {elecBill.unit_number}
            </h3>

            <div>
              <label className="block text-sm font-bold mb-1">{t('electricitySetting')}</label>
              <select
                value={elecMode}
                onChange={(e) => setElecMode(e.target.value as ElectricityMode)}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-semibold"
              >
                <option value="INCLUDED">{t('elecIncluded')}</option>
                <option value="FIXED">{t('elecFixed')}</option>
                <option value="METER">{t('elecMeter')}</option>
                <option value="NONE">{t('elecNone')}</option>
              </select>
            </div>

            {elecMode === 'FIXED' && (
              <div>
                <label className="block text-sm font-bold mb-1">{t('elecFixed')} (BDT)</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={fixedAmt}
                  onChange={(e) => setFixedAmt(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
                />
              </div>
            )}

            {elecMode === 'METER' && (
              <div className="space-y-3 bg-sky-50 border border-sky-200 p-3.5 rounded-xl">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">{t('prevReading')}</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={prevRead}
                      onChange={(e) => setPrevRead(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-lg border border-sky-300 bg-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">{t('currReading')}</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={currRead}
                      onChange={(e) => setCurrRead(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-lg border border-sky-300 bg-white font-bold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">{t('ratePerUnit')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={unitRate}
                    onChange={(e) => setUnitRate(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-sky-300 bg-white font-bold"
                  />
                </div>
                <div className="pt-2 border-t border-sky-200 flex justify-between text-sm font-extrabold text-sky-950">
                  <span>
                    {t('unitsConsumed')}: {meterUnitsPreview}
                  </span>
                  <span>
                    {t('totalElectricity')}: {formatBDT(meterTotalPreview, lang)}
                  </span>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setElecBill(null)}
                className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-xl bg-teal-700 text-white font-bold"
              >
                {t('save')}
              </button>
            </div>

            {/* Meter Reading History for This Tenant/Unit */}
            {elecHistory.length > 0 && (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="text-xs font-extrabold uppercase text-slate-600">
                  {lang === 'bn' ? 'আগের মাসের মিটার ও বিল ইতিহাস' : 'Meter Reading & Bill History'}
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {elecHistory.map((h) => (
                    <div
                      key={h.id}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-bold text-slate-900">
                          {formatMonthLabel(h.billing_month, lang)}
                        </div>
                        {h.billing_mode === 'METER' ? (
                          <div className="text-[11px] font-mono text-slate-600">
                            {h.previous_reading ?? '—'} → {h.current_reading ?? '—'} (
                            {h.units_consumed ?? 0}u × ৳{h.rate_per_unit ?? 0})
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500">{h.billing_mode}</div>
                        )}
                      </div>
                      <div className="font-extrabold text-sky-900 shrink-0">
                        {formatBDT(h.total_bill, lang)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Manage Discount Modal: Admin-Only Apply + Edit + Undo/Reverse */}
      {isAdmin && discountBill && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setDiscountBill(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {t('discount')} — {discountBill.unit_number} ({discountBill.tenant_name})
              </h3>
              <button
                type="button"
                onClick={() => setDiscountBill(null)}
                className="p-1.5 rounded-lg bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-yellow-100 border border-yellow-400 text-yellow-950 text-xs font-bold">
              {t('originalRent')}: {formatBDT(discountBill.base_rent, lang)} (
              {lang === 'bn'
                ? 'মূল ভাড়া অপরিবর্তিত থাকবে; যেকোনো ছাড় এডিট বা বাতিল করলে অডিট লগে সংরক্ষিত থাকবে'
                : 'Original rent never changes; editing or undoing a discount is preserved in the Audit Log'}
              )
            </div>

            {/* Existing Discounts on this Bill (with Edit & Undo buttons!) */}
            {loadingDiscounts ? (
              <LoadingIndicator size="sm" />
            ) : (
              billDiscounts.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-extrabold uppercase text-slate-600">
                    {lang === 'bn' ? 'এই বিলের ছাড়সমূহ' : 'Discounts on This Bill'}
                  </div>
                  {billDiscounts.map((d) => (
                    <div
                      key={d.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                        d.status === 'ACTIVE'
                          ? 'bg-yellow-50 border-yellow-300'
                          : 'bg-slate-50 border-slate-200 opacity-60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-extrabold text-sm ${
                              d.status === 'REVERSED' ? 'line-through text-slate-500' : 'text-yellow-950'
                            }`}
                          >
                            -{formatBDT(d.amount, lang)}
                          </span>
                          <span
                            className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
                              d.status === 'ACTIVE'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {d.status}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 truncate">{d.reason}</div>
                        <div className="text-[11px] text-slate-500">
                          {d.applied_by_name} ({d.applied_by_role})
                        </div>
                      </div>

                      {d.status === 'ACTIVE' && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDiscount(d);
                              setDiscountAmt(String(d.amount));
                              setDiscountReason(d.reason || '');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-400 text-amber-950 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {lang === 'bn' ? 'এডিট' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUndoDiscount(d)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {lang === 'bn' ? 'বাতিল (Undo)' : 'Undo'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )
            )}

            {/* Add New / Edit Discount Form */}
            <form onSubmit={submitDiscount} className="space-y-3 border-t border-slate-200 pt-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-extrabold text-slate-900">
                  {editingDiscount
                    ? lang === 'bn'
                      ? 'ছাড় সংশোধন (Edit Discount)'
                      : 'Edit Selected Discount'
                    : lang === 'bn'
                      ? 'নতুন ছাড় যোগ করুন'
                      : 'Add New Discount'}
                </div>
                {editingDiscount && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDiscount(null);
                      setDiscountAmt('');
                      setDiscountReason('');
                    }}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 underline"
                  >
                    {lang === 'bn' ? 'এডিট বাতিল' : 'Cancel edit'}
                  </button>
                )}
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">{t('discount')} (BDT) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={discountAmt}
                  onChange={(e) => setDiscountAmt(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
                />
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">{t('reason')} *</label>
                <input
                  type="text"
                  required
                  value={discountReason}
                  onChange={(e) => setDiscountReason(e.target.value)}
                  placeholder={lang === 'bn' ? 'ছাড়ের কারণ লিখুন...' : 'Reason for discount...'}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDiscountBill(null)}
                  className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
                >
                  {t('close')}
                </button>
                <button
                  type="submit"
                  className="flex-1 h-11 rounded-xl bg-amber-500 hover:bg-amber-600 text-amber-950 font-extrabold"
                >
                  {editingDiscount
                    ? lang === 'bn'
                      ? 'সংশোধন সংরক্ষণ করুন'
                      : 'Save Discount Edit'
                    : t('confirm')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
