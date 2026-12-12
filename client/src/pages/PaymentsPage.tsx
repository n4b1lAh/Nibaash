import React, { useCallback, useEffect, useState } from 'react';
import { Printer, RotateCcw, Search } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { PaymentMethod, PosReceiptData } from '../types';
import {
  formatBDT,
  formatDateStr,
  getBdMobileError,
  normalizeBdMobile,
  sanitizeBdPhoneInput,
} from '../utils/format';
import { PosReceiptModal } from '../components/PosReceiptModal';
import { LoadingIndicator } from '../components/LoadingIndicator';

interface PaymentRow {
  id: number;
  receipt_number: string;
  transaction_number: string;
  property_name: string;
  unit_number: string;
  tenant_name: string;
  tenant_mobile: string;
  amount_received: number;
  excess_to_deposit: number;
  payment_method: PaymentMethod;
  bkash_number: string;
  bkash_trx_id: string;
  payment_date: string;
  payment_time: string;
  entered_by_name: string;
  entered_by_role: 'ADMIN' | 'CASHIER';
  remarks: string;
  status: 'ACTIVE' | 'REVERSED' | 'ADJUSTED';
  adjustment_reason: string;
  print_count: number;
  allocated_months: string | null;
}

function formatShortReceipt(receiptNo: string): string {
  // Compact older VR-202612-00019 -> #0019; keep short NB-0020 as #0020
  const m = receiptNo.match(/(\d+)$/);
  return m ? `#${m[1].slice(-4)}` : receiptNo;
}

export function PaymentsPage() {
  const { selectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();

  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState<'ALL' | 'CASH' | 'BKASH'>('ALL');
  const [loading, setLoading] = useState(true);
  const [activeReceipt, setActiveReceipt] = useState<PosReceiptData | null>(null);

  // Correction / Reversal modal state
  const [correctTarget, setCorrectTarget] = useState<PaymentRow | null>(null);
  const [corrReason, setCorrReason] = useState('');
  const [corrMode, setCorrMode] = useState<'ADJUST' | 'REVERSE'>('ADJUST');
  const [corrAmount, setCorrAmount] = useState('');
  const [corrMethod, setCorrMethod] = useState<PaymentMethod>('CASH');
  const [corrBkashNum, setCorrBkashNum] = useState('');
  const [corrBkashTrx, setCorrBkashTrx] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedPropertyId !== 'ALL') params.set('propertyId', String(selectedPropertyId));
      if (method !== 'ALL') params.set('method', method);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{ payments: PaymentRow[] }>(`/payments?${params.toString()}`);
      setPayments(res.payments);
    } finally {
      setLoading(false);
    }
  }, [selectedPropertyId, method, search]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const openReceipt = async (paymentId: number) => {
    try {
      const res = await apiRequest<{ receipt: PosReceiptData }>(`/payments/${paymentId}/receipt`);
      setActiveReceipt(res.receipt);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load receipt');
    }
  };

  const openCorrectModal = (p: PaymentRow) => {
    setCorrectTarget(p);
    setCorrReason('');
    setCorrMode('ADJUST');
    setCorrAmount(String(p.amount_received));
    setCorrMethod(p.payment_method);
    setCorrBkashNum(p.bkash_number || '');
    setCorrBkashTrx(p.bkash_trx_id || '');
  };

  const handleCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctTarget) return;
    let validBkashNum: string | undefined = undefined;
    if (corrMode === 'ADJUST' && corrMethod === 'BKASH') {
      const normalized = normalizeBdMobile(corrBkashNum);
      if (!normalized) {
        alert(getBdMobileError(lang));
        return;
      }
      validBkashNum = normalized;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ receipt: PosReceiptData | null }>(
        `/payments/${correctTarget.id}/correct`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason: corrReason.trim(),
            correctedAmount: corrMode === 'ADJUST' ? Number(corrAmount) : undefined,
            correctedPaymentMethod: corrMode === 'ADJUST' ? corrMethod : undefined,
            correctedBkashNumber: validBkashNum,
            correctedBkashTrxId: corrMode === 'ADJUST' ? corrBkashTrx : undefined,
          }),
        }
      );
      setCorrectTarget(null);
      await loadPayments();
      if (res.receipt) {
        setActiveReceipt(res.receipt);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Correction failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-slate-900">{t('navPayments')}</h1>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 flex flex-col sm:flex-row gap-3 justify-between shadow-2xs">
        <div className="flex gap-2">
          {(['ALL', 'CASH', 'BKASH'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMethod(m)}
              className={`px-4 py-2 rounded-xl font-bold text-sm transition ${
                method === m
                  ? 'bg-teal-700 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {m === 'ALL' ? t('filterAll') : m === 'CASH' ? t('cash') : t('bkash')}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-300 text-sm"
          />
        </div>
      </div>

      {/* Mobile Modern-Classic Card View (Zero Horizontal Scroll!) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <LoadingIndicator size="sm" />
          </div>
        ) : payments.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 font-semibold">
            {t('noRecords')}
          </div>
        ) : (
          payments.map((p) => {
            const isInactive = p.status !== 'ACTIVE';
            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-4 shadow-2xs space-y-3 ${
                  isInactive
                    ? 'bg-slate-50 border-slate-200 opacity-75'
                    : 'bg-white border-slate-200/90'
                }`}
              >
                {/* Top Row: Compact Receipt + Date | Amount + Method */}
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        title={p.receipt_number}
                        className="font-mono font-extrabold text-xs px-2 py-0.5 rounded-md bg-slate-100 text-slate-800"
                      >
                        {formatShortReceipt(p.receipt_number)}
                      </span>
                      {isInactive && (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                          {p.status}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {formatDateStr(p.payment_date, lang)} • {p.payment_time.slice(0, 5)}
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`text-lg font-extrabold leading-tight ${
                        isInactive ? 'line-through text-slate-500' : 'text-slate-900'
                      }`}
                    >
                      {formatBDT(p.amount_received, lang)}
                    </div>
                    <span
                      className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        p.payment_method === 'BKASH'
                          ? 'bg-pink-100 text-pink-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {p.payment_method}
                    </span>
                  </div>
                </div>

                {/* Middle: Tenant + Unit + Entered By */}
                <div className="space-y-1 text-sm">
                  <div className="font-extrabold text-slate-900">{p.tenant_name}</div>
                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-teal-800">{p.unit_number}</span>
                    <span>•</span>
                    <span className="truncate">{p.property_name}</span>
                  </div>
                  {p.bkash_trx_id && (
                    <div className="text-[11px] font-mono text-pink-700">
                      TrxID: {p.bkash_trx_id}
                    </div>
                  )}
                  {p.excess_to_deposit > 0 && (
                    <div className="text-[11px] font-bold text-indigo-700">
                      +{formatBDT(p.excess_to_deposit, lang)}{' '}
                      {lang === 'bn' ? 'ডিপোজিটে জমা' : 'to Deposit'}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500 pt-0.5">
                    {p.entered_by_name}{' '}
                    <span className="font-bold text-slate-600">
                      ({p.entered_by_role === 'ADMIN' ? 'Admin' : 'Cashier'})
                    </span>
                  </div>
                </div>

                {/* Bottom Actions */}
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => openReceipt(p.id)}
                    className="flex-1 h-10 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    {p.print_count > 0 ? `Reprint (${p.print_count})` : 'POS Receipt'}
                  </button>
                  {p.status === 'ACTIVE' && (
                    <button
                      onClick={() => openCorrectModal(p)}
                      className="flex-1 h-10 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {t('correctPayment')}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Minimal, Airy 5-Column Desktop Table */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-2xs">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-500">
            <tr>
              <th className="p-3.5">{t('receiptNo')} & {t('date')}</th>
              <th className="p-3.5">{t('tenant')} & {t('unitNo')}</th>
              <th className="p-3.5 text-right">{t('amount')}</th>
              <th className="p-3.5">{lang === 'bn' ? 'এন্ট্রি' : 'By'}</th>
              <th className="p-3.5 text-right">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="p-4">
                  <LoadingIndicator size="sm" />
                </td>
              </tr>
            ) : payments.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-500">
                  {t('noRecords')}
                </td>
              </tr>
            ) : (
              payments.map((p) => {
                const isInactive = p.status !== 'ACTIVE';
                return (
                  <tr
                    key={p.id}
                    className={
                      isInactive ? 'bg-slate-50/80 text-slate-500' : 'hover:bg-slate-50/80'
                    }
                  >
                    {/* 1. Compact Receipt # + Date & Time */}
                    <td className="p-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span
                          title={p.receipt_number}
                          className="font-mono font-extrabold text-xs px-2 py-0.5 rounded-md bg-slate-100 text-slate-900"
                        >
                          {formatShortReceipt(p.receipt_number)}
                        </span>
                        {isInactive && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                            {p.status}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        {formatDateStr(p.payment_date, lang)} • {p.payment_time.slice(0, 5)}
                      </div>
                    </td>

                    {/* 2. Tenant + Room/Property combined */}
                    <td className="p-3.5">
                      <div className="font-bold text-slate-900">{p.tenant_name}</div>
                      <div className="text-xs text-slate-500">
                        <span className="font-bold text-teal-800">{p.unit_number}</span> •{' '}
                        {p.property_name}
                      </div>
                    </td>

                    {/* 3. Amount + Method pill combined */}
                    <td className="p-3.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            p.payment_method === 'BKASH'
                              ? 'bg-pink-100 text-pink-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {p.payment_method}
                        </span>
                        <span
                          className={`text-base font-extrabold ${
                            isInactive ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {formatBDT(p.amount_received, lang)}
                        </span>
                      </div>
                      {p.bkash_trx_id && (
                        <div className="text-[11px] font-mono text-pink-700 mt-0.5">
                          {p.bkash_trx_id}
                        </div>
                      )}
                      {p.excess_to_deposit > 0 && (
                        <div className="text-[11px] text-indigo-700 font-bold mt-0.5">
                          +{formatBDT(p.excess_to_deposit, lang)} Deposit
                        </div>
                      )}
                    </td>

                    {/* 4. Entered By */}
                    <td className="p-3.5 whitespace-nowrap">
                      <div className="font-semibold text-xs text-slate-800">{p.entered_by_name}</div>
                      <span
                        className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                          p.entered_by_role === 'ADMIN'
                            ? 'bg-purple-100 text-purple-900'
                            : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {p.entered_by_role === 'ADMIN' ? 'Admin' : 'Cashier'}
                      </span>
                    </td>

                    {/* 5. Clean Actions */}
                    <td className="p-3.5 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => openReceipt(p.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          {p.print_count > 0 ? `Reprint (${p.print_count})` : 'POS'}
                        </button>
                        {p.status === 'ACTIVE' && (
                          <button
                            onClick={() => openCorrectModal(p)}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {t('correctPayment')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Payment Correction / Reversal Modal (Never permanently deletes original!) */}
      {correctTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setCorrectTarget(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={handleCorrectSubmit}
            className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-extrabold text-amber-950">
              {t('correctPayment')} — {formatShortReceipt(correctTarget.receipt_number)}
            </h3>
            <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              {lang === 'bn'
                ? 'মূল রেকর্ড কখনো মুছে যাবে না। এটি অডিট ইতিহাসে সংরক্ষিত থাকবে এবং নতুন সংশোধিত এন্ট্রি তৈরি হবে।'
                : 'The original payment record is NEVER permanently erased. It is preserved in audit history as Reversed/Adjusted.'}
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCorrMode('ADJUST')}
                className={`py-2.5 rounded-xl font-bold text-sm border-2 ${
                  corrMode === 'ADJUST'
                    ? 'bg-teal-700 text-white border-teal-800'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {lang === 'bn' ? 'সঠিক টাকা বসান' : 'Replace with Correct Entry'}
              </button>
              <button
                type="button"
                onClick={() => setCorrMode('REVERSE')}
                className={`py-2.5 rounded-xl font-bold text-sm border-2 ${
                  corrMode === 'REVERSE'
                    ? 'bg-rose-700 text-white border-rose-800'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {lang === 'bn' ? 'শুধু রিভার্স করুন' : 'Reverse Only'}
              </button>
            </div>

            {corrMode === 'ADJUST' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-bold mb-1">{t('amountReceived')} *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={corrAmount}
                    onChange={(e) => setCorrAmount(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold mb-1">{t('paymentMethod')}</label>
                  <select
                    value={corrMethod}
                    onChange={(e) => setCorrMethod(e.target.value as PaymentMethod)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  >
                    <option value="CASH">{t('cash')}</option>
                    <option value="BKASH">{t('bkash')}</option>
                  </select>
                </div>
                {corrMethod === 'BKASH' && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      placeholder="01712345678"
                      value={corrBkashNum}
                      onChange={(e) => setCorrBkashNum(sanitizeBdPhoneInput(e.target.value))}
                      className="h-10 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                    <input
                      type="text"
                      required
                      placeholder={t('bkashTrxId')}
                      value={corrBkashTrx}
                      onChange={(e) => setCorrBkashTrx(e.target.value)}
                      className="h-10 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-sm font-bold mb-1">{t('reason')} *</label>
              <input
                type="text"
                required
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                placeholder={lang === 'bn' ? 'ভুলের কারণ লিখুন...' : 'Reason for correction...'}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCorrectTarget(null)}
                className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-11 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                {submitting ? t('loading') : t('confirm')}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeReceipt && (
        <PosReceiptModal
          receipt={activeReceipt}
          onClose={() => setActiveReceipt(null)}
          onPrinted={(updated) => {
            setActiveReceipt(updated);
            loadPayments();
          }}
        />
      )}
    </div>
  );
}
