import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, PlusCircle, RotateCcw, Search, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { formatBDT, formatDateStr, getBdMobileError, normalizeBdMobile, sanitizeBdPhoneInput } from '../utils/format';
import { LoadingIndicator } from '../components/LoadingIndicator';

interface DepositLedgerRow {
  tenant_id: number;
  tenant_name: string;
  mobile: string;
  tenant_status: string;
  property_name: string;
  unit_number: string;
  opening_deposit: number;
  additional_deposit: number;
  overpayment_transfers: number;
  total_refunded: number;
  current_deposit_balance: number;
  separate_outstanding_due: number;
}

interface DepositTxRow {
  id: number;
  property_name: string;
  unit_number: string;
  tenant_name: string;
  transaction_type: string;
  amount: number;
  payment_method: string;
  transaction_date: string;
  transaction_time: string;
  notes: string;
  entered_by_name: string;
}

export function DepositsPage() {
  const { user, selectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();

  const [ledgers, setLedgers] = useState<DepositLedgerRow[]>([]);
  const [transactions, setTransactions] = useState<DepositTxRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalMode, setModalMode] = useState<'ADD' | 'REFUND' | null>(null);
  const [targetRow, setTargetRow] = useState<DepositLedgerRow | null>(null);
  const [amount, setAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'BKASH'>('CASH');
  const [bkashNum, setBkashNum] = useState('');
  const [bkashTrx, setBkashTrx] = useState('');
  const [notes, setNotes] = useState('');

  const loadDeposits = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedPropertyId !== 'ALL') params.set('propertyId', String(selectedPropertyId));
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{ ledgers: DepositLedgerRow[]; transactions: DepositTxRow[] }>(
        `/deposits?${params.toString()}`
      );
      setLedgers(res.ledgers);
      setTransactions(res.transactions);
    } finally {
      setLoading(false);
    }
  }, [selectedPropertyId, search]);

  useEffect(() => {
    loadDeposits();
  }, [loadDeposits]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetRow || !modalMode) return;
    let validBkashNum: string | undefined = undefined;
    if (payMethod === 'BKASH') {
      const normalized = normalizeBdMobile(bkashNum);
      if (!normalized) {
        alert(getBdMobileError(lang));
        return;
      }
      validBkashNum = normalized;
    }
    try {
      const endpoint = modalMode === 'ADD' ? '/deposits/add' : '/deposits/refund';
      await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          tenantId: targetRow.tenant_id,
          amount: Number(amount),
          transactionType: 'ADDITIONAL',
          paymentMethod: payMethod,
          bkashNumber: validBkashNum,
          bkashTrxId: payMethod === 'BKASH' ? bkashTrx : undefined,
          notes: notes.trim(),
        }),
      });
      setModalMode(null);
      setTargetRow(null);
      setAmount('');
      setNotes('');
      await loadDeposits();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Operation failed');
    }
  };

  const totalHeld = ledgers.reduce((s, r) => s + r.current_deposit_balance, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-indigo-700" />
            {t('depositLedgerTitle')}
          </h1>
          <p className="text-sm text-indigo-800 font-semibold mt-0.5">
            {t('securityDepositHeld')}: {formatBDT(totalHeld, lang)}
          </p>
        </div>
      </div>

      {/* Mandatory Rule 10 & 11 Banner */}
      <div className="p-3.5 rounded-2xl bg-indigo-50 border-2 border-indigo-200 text-indigo-950 text-sm font-bold flex items-center gap-2.5">
        <AlertTriangle className="w-5 h-5 text-indigo-700 shrink-0" />
        <span>{t('depositNoAutoDeduct')}</span>
      </div>

      {/* Search */}
      <div className="relative w-full sm:w-96">
        <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="w-full h-11 pl-10 pr-4 rounded-xl border-2 border-slate-200 bg-white text-sm"
        />
      </div>

      {/* Tenant Deposit Ledger Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-sm text-left min-w-[980px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">{t('property')} / {t('unitNo')}</th>
              <th className="p-3">{t('tenant')}</th>
              <th className="p-3 text-right">{t('openingBalance')}</th>
              <th className="p-3 text-right">{t('additionalDeposit')}</th>
              <th className="p-3 text-right">{t('overpaymentTransfer')}</th>
              <th className="p-3 text-right">{t('refunded')}</th>
              <th className="p-3 text-right">{t('currentBalance')}</th>
              <th className="p-3 text-right">{t('separateRentDue')}</th>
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
            ) : (
              ledgers.map((row) => (
                <tr key={row.tenant_id} className="hover:bg-slate-50">
                  <td className="p-3">
                    <div className="font-bold">{row.unit_number}</div>
                    <div className="text-xs text-slate-500">{row.property_name}</div>
                  </td>
                  <td className="p-3">
                    <div className="font-bold">
                      {row.tenant_name}{' '}
                      {row.tenant_status === 'INACTIVE' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                          MOVED OUT
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">{row.mobile}</div>
                  </td>
                  <td className="p-3 text-right">{formatBDT(row.opening_deposit, lang)}</td>
                  <td className="p-3 text-right">{formatBDT(row.additional_deposit, lang)}</td>
                  <td className="p-3 text-right text-teal-700 font-bold">
                    {formatBDT(row.overpayment_transfers, lang)}
                  </td>
                  <td className="p-3 text-right text-amber-700 font-bold">
                    {formatBDT(row.total_refunded, lang)}
                  </td>
                  <td className="p-3 text-right font-extrabold text-indigo-800">
                    {formatBDT(row.current_deposit_balance, lang)}
                  </td>
                  <td className="p-3 text-right font-bold text-rose-700">
                    {formatBDT(row.separate_outstanding_due, lang)}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        onClick={() => {
                          setTargetRow(row);
                          setModalMode('ADD');
                          setAmount('');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 text-indigo-900 text-xs font-bold flex items-center gap-1"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        {lang === 'bn' ? 'জমা' : 'Add'}
                      </button>

                      {/* Rule 12: ONLY Super Admin can refund security deposits! */}
                      {user?.role === 'ADMIN' && row.current_deposit_balance > 0 && (
                        <button
                          onClick={() => {
                            setTargetRow(row);
                            setModalMode('REFUND');
                            setAmount(String(row.current_deposit_balance));
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {lang === 'bn' ? 'ফেরত' : 'Refund'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Transaction History */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <h2 className="text-lg font-extrabold text-slate-900 mb-3">
          {lang === 'bn' ? 'ডিপোজিট লেনদেনের ইতিহাস' : 'Security Deposit Transaction History'}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[780px]">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="p-2.5">{t('date')} / {t('time')}</th>
                <th className="p-2.5">{t('property')} / {t('unitNo')}</th>
                <th className="p-2.5">{t('tenant')}</th>
                <th className="p-2.5">{lang === 'bn' ? 'ধরন' : 'Type'}</th>
                <th className="p-2.5 text-right">{t('amount')}</th>
                <th className="p-2.5">{t('remarks')}</th>
                <th className="p-2.5">{lang === 'bn' ? 'এন্ট্রি' : 'By'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="p-2.5">
                    {formatDateStr(tx.transaction_date, lang)} {tx.transaction_time}
                  </td>
                  <td className="p-2.5">
                    {tx.property_name} ({tx.unit_number})
                  </td>
                  <td className="p-2.5 font-bold">{tx.tenant_name}</td>
                  <td className="p-2.5">
                    <span
                      className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${
                        tx.transaction_type === 'REFUND' || tx.transaction_type === 'REVERSAL'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-indigo-100 text-indigo-800'
                      }`}
                    >
                      {tx.transaction_type}
                    </span>
                  </td>
                  <td className="p-2.5 text-right font-extrabold">
                    {formatBDT(tx.amount, lang)}
                  </td>
                  <td className="p-2.5 text-xs text-slate-600">{tx.notes || '—'}</td>
                  <td className="p-2.5 text-xs">{tx.entered_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Admin-Only Refund Modal */}
      {modalMode && targetRow && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalMode(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-extrabold">
              {modalMode === 'ADD' ? t('addDeposit') : t('refundDeposit')}
            </h3>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-slate-900 text-sm">
                {targetRow.tenant_name} ({targetRow.unit_number})
              </div>
              <div>
                {t('currentBalance')}:{' '}
                <strong className="text-indigo-800">
                  {formatBDT(targetRow.current_deposit_balance, lang)}
                </strong>
              </div>
              <div>
                {t('separateRentDue')}:{' '}
                <strong className="text-rose-700">
                  {formatBDT(targetRow.separate_outstanding_due, lang)}
                </strong>
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold mb-1">{t('amount')} *</label>
              <input
                type="number"
                required
                min="1"
                max={modalMode === 'REFUND' ? targetRow.current_deposit_balance : undefined}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-12 px-3 rounded-xl border-2 border-slate-300 font-extrabold text-lg"
              />
            </div>

            <div>
              <label className="block text-sm font-bold mb-1">{t('paymentMethod')}</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as 'CASH' | 'BKASH')}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              >
                <option value="CASH">{t('cash')}</option>
                <option value="BKASH">{t('bkash')}</option>
              </select>
            </div>

            {payMethod === 'BKASH' && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  placeholder="01712345678"
                  value={bkashNum}
                  onChange={(e) => setBkashNum(sanitizeBdPhoneInput(e.target.value))}
                  className="h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder={t('bkashTrxId')}
                  value={bkashTrx}
                  onChange={(e) => setBkashTrx(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-bold mb-1">{t('remarksOptional')}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className={`flex-1 h-11 rounded-xl text-white font-bold ${
                  modalMode === 'REFUND'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-indigo-700 hover:bg-indigo-800'
                }`}
              >
                {t('confirm')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
