import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  FileText,
  PlusCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import {
  formatBDT,
  formatDateStr,
  getBdMobileError,
  getTodayDhaka,
  normalizeBdMobile,
} from '../utils/format';
import { exportStatementPdf } from '../utils/export';
import { LoadingIndicator } from '../components/LoadingIndicator';
import {
  formatPaymentMethodLabel,
  getPaymentMethodBadgeClass,
  PaymentMethodPicker,
} from '../components/PaymentMethodPicker';

interface DepositLedgerRow {
  tenant_id: number;
  tenant_name: string;
  mobile: string;
  tenant_status: string;
  property_name: string;
  floor?: string;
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
  property_name?: string;
  unit_number?: string;
  tenant_name?: string;
  transaction_type: string;
  amount: number;
  payment_method: string;
  bkash_number?: string;
  bkash_trx_id?: string;
  transaction_date: string;
  transaction_time: string;
  notes: string;
  entered_by_name: string;
  entered_by_role?: string;
}

interface TenantDepositDetail {
  tenant: {
    id: number;
    name: string;
    mobile: string;
    status: string;
    move_in_date: string;
    move_out_date: string | null;
    property_name: string;
    unit_number: string;
    floor?: string;
    separate_outstanding_due: number;
  };
  deposit: {
    openingDeposit: number;
    additionalDeposits: number;
    overpaymentTransfers: number;
    totalRefunded: number;
    currentBalance: number;
    transactions: DepositTxRow[];
  };
}

function formatDepositTypeLabel(type: string, lang: 'en' | 'bn'): string {
  switch (type) {
    case 'OPENING':
      return lang === 'bn' ? 'প্রারম্ভিক জমা (Opening)' : 'Opening Deposit';
    case 'ADDITIONAL':
      return lang === 'bn' ? 'অতিরিক্ত জমা (Added)' : 'Additional Deposit';
    case 'OVERPAYMENT_TRANSFER':
      return lang === 'bn' ? 'অতিরিক্ত টাকা স্থানান্তর' : 'Excess Transfer';
    case 'REFUND':
      return lang === 'bn' ? 'ফেরত (Refund)' : 'Refund';
    case 'REVERSAL':
      return lang === 'bn' ? 'রিভার্সাল (Reversal)' : 'Reversal';
    default:
      return type;
  }
}

export function DepositsPage() {
  const { user, selectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();

  const [ledgers, setLedgers] = useState<DepositLedgerRow[]>([]);
  const [transactions, setTransactions] = useState<DepositTxRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Add / Refund Modal
  const [modalMode, setModalMode] = useState<'ADD' | 'REFUND' | null>(null);
  const [targetRow, setTargetRow] = useState<DepositLedgerRow | null>(null);
  const [amount, setAmount] = useState('');
  const [payMethod, setPayMethod] = useState<string>('CASH');
  const [bkashNum, setBkashNum] = useState('');
  const [bkashTrx, setBkashTrx] = useState('');
  const [notes, setNotes] = useState('');

  // Per-Tenant Deposit Details Modal + PDF Export
  const [detailData, setDetailData] = useState<TenantDepositDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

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

  const openTenantDetail = async (tenantId: number) => {
    setLoadingDetail(true);
    try {
      const res = await apiRequest<TenantDepositDetail>(`/deposits/tenant/${tenantId}`);
      setDetailData(res);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load deposit details');
    } finally {
      setLoadingDetail(false);
    }
  };

  const openAddOrRefund = (row: DepositLedgerRow, mode: 'ADD' | 'REFUND') => {
    setTargetRow(row);
    setModalMode(mode);
    setAmount(mode === 'REFUND' ? String(row.current_deposit_balance) : '');
    setPayMethod('CASH');
    setBkashNum('');
    setBkashTrx('');
    setNotes('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetRow || !modalMode) return;
    let validBkashNum: string | undefined = undefined;
    if (payMethod === 'BKASH') {
      if (modalMode === 'ADD') {
        const normalized = normalizeBdMobile(bkashNum);
        if (!normalized) {
          alert(getBdMobileError(lang));
          return;
        }
        validBkashNum = normalized;
      } else if (bkashNum.trim()) {
        validBkashNum = normalizeBdMobile(bkashNum) || bkashNum.trim();
      }
    } else if (payMethod !== 'CASH') {
      validBkashNum = bkashNum.trim() || undefined;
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
          bkashTrxId: payMethod !== 'CASH' ? bkashTrx.trim() || undefined : undefined,
          notes: notes.trim(),
        }),
      });
      const updatedTenantId = targetRow.tenant_id;
      setModalMode(null);
      setTargetRow(null);
      setAmount('');
      setBkashNum('');
      setBkashTrx('');
      setNotes('');
      await loadDeposits();
      if (detailData && detailData.tenant.id === updatedTenantId) {
        await openTenantDetail(updatedTenantId);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Operation failed');
    }
  };

  const handleDownloadDetailPdf = async () => {
    if (!detailData) return;
    setExportingPdf(true);
    try {
      const { tenant: ten, deposit: dep } = detailData;
      const txs = dep.transactions;
      await exportStatementPdf({
        title:
          lang === 'bn'
            ? 'সিকিউরিটি ডিপোজিট ইতিহাস (Statement)'
            : 'Security Deposit History Statement',
        tenantName: ten.name,
        propertyName: ten.property_name,
        unitNumber: ten.floor ? `${ten.unit_number} (${ten.floor})` : ten.unit_number,
        mobile: ten.mobile,
        generatedDate: formatDateStr(getTodayDhaka(), lang),
        lang,
        summaryItems: [
          {
            label: t('openingBalance'),
            value: formatBDT(dep.openingDeposit, lang),
          },
          {
            label: lang === 'bn' ? 'অতিরিক্ত জমা' : 'Additional / Excess',
            value: formatBDT(dep.additionalDeposits + dep.overpaymentTransfers, lang),
          },
          {
            label: t('refunded'),
            value: formatBDT(dep.totalRefunded, lang),
          },
          {
            label: t('currentBalance'),
            value: formatBDT(dep.currentBalance, lang),
          },
        ],
        columns: [
          { label: lang === 'bn' ? 'তারিখ ও সময়' : 'Date & Time', align: 'left' },
          { label: lang === 'bn' ? 'ধরন' : 'Type', align: 'left' },
          { label: t('paymentMethod'), align: 'left' },
          { label: t('amount'), align: 'right' },
          { label: lang === 'bn' ? 'মন্তব্য / রেফারেন্স' : 'Remarks / Ref', align: 'left' },
          { label: lang === 'bn' ? 'এন্ট্রি' : 'Entered By', align: 'left' },
        ],
        rows:
          txs.length > 0
            ? txs.map((tx) => {
                const isOut = tx.transaction_type === 'REFUND' || tx.transaction_type === 'REVERSAL';
                const refParts = [
                  tx.bkash_number ? `No: ${tx.bkash_number}` : '',
                  tx.bkash_trx_id ? `Ref: ${tx.bkash_trx_id}` : '',
                  tx.notes || '',
                ]
                  .filter(Boolean)
                  .join(' | ');
                return [
                  `${formatDateStr(tx.transaction_date, lang)} ${tx.transaction_time.slice(0, 5)}`,
                  formatDepositTypeLabel(tx.transaction_type, lang),
                  formatPaymentMethodLabel(tx.payment_method, lang),
                  `${isOut ? '-' : '+'}${formatBDT(tx.amount, lang)}`,
                  refParts || '—',
                  tx.entered_by_name,
                ];
              })
            : [[lang === 'bn' ? 'কোনো ডিপোজিট রেকর্ড নেই' : 'No deposit transactions recorded', '', '', '', '', '']],
        filename: `nibash_deposit_history_${ten.unit_number}_${getTodayDhaka()}.pdf`,
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setExportingPdf(false);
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

      {/* Mobile Cards (Zero Horizontal Scroll) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <LoadingIndicator size="sm" />
          </div>
        ) : ledgers.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
            {t('noRecords')}
          </div>
        ) : (
          ledgers.map((row) => (
            <div
              key={row.tenant_id}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3"
            >
              <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="min-w-0">
                  <div className="font-extrabold text-slate-900 text-base flex items-center gap-1.5 flex-wrap">
                    <span>{row.tenant_name}</span>
                    {row.tenant_status === 'INACTIVE' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                        MOVED OUT
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">
                    <span className="font-bold text-teal-800">
                      {row.unit_number}
                      {row.floor ? ` (${row.floor})` : ''}
                    </span>{' '}
                    • {row.property_name}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] font-bold text-indigo-700 uppercase">
                    {t('currentBalance')}
                  </div>
                  <div className="text-lg font-extrabold text-indigo-900">
                    {formatBDT(row.current_deposit_balance, lang)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="bg-slate-50 rounded-xl p-2">
                  <div className="text-[10px] text-slate-500 font-bold">{t('openingBalance')}</div>
                  <div className="font-extrabold text-slate-900 mt-0.5">
                    {formatBDT(row.opening_deposit, lang)}
                  </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-2">
                  <div className="text-[10px] text-slate-500 font-bold">{t('additionalDeposit')}</div>
                  <div className="font-extrabold text-teal-800 mt-0.5">
                    {formatBDT(row.additional_deposit + row.overpayment_transfers, lang)}
                  </div>
                </div>
                <div className="bg-rose-50 rounded-xl p-2">
                  <div className="text-[10px] text-rose-700 font-bold">{t('separateRentDue')}</div>
                  <div className="font-extrabold text-rose-800 mt-0.5">
                    {formatBDT(row.separate_outstanding_due, lang)}
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-0.5">
                <button
                  onClick={() => openTenantDetail(row.tenant_id)}
                  className="flex-1 h-10 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 text-xs font-extrabold flex items-center justify-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'বিস্তারিত' : 'Details'}
                </button>
                <button
                  onClick={() => openAddOrRefund(row, 'ADD')}
                  className="flex-1 h-10 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 text-indigo-900 text-xs font-extrabold flex items-center justify-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'জমা' : 'Add'}
                </button>
                {user?.role === 'ADMIN' && row.current_deposit_balance > 0 && (
                  <button
                    onClick={() => openAddOrRefund(row, 'REFUND')}
                    className="h-10 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-extrabold flex items-center justify-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'ফেরত' : 'Refund'}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop Tenant Deposit Ledger Table */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-sm text-left min-w-[1020px]">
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
            ) : ledgers.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-500">
                  {t('noRecords')}
                </td>
              </tr>
            ) : (
              ledgers.map((row) => (
                <tr key={row.tenant_id} className="hover:bg-slate-50">
                  <td className="p-3">
                    <div className="font-bold">
                      {row.unit_number}
                      {row.floor ? (
                        <span className="text-xs font-semibold text-slate-500 ml-1">({row.floor})</span>
                      ) : null}
                    </div>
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
                        onClick={() => openTenantDetail(row.tenant_id)}
                        className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 text-xs font-bold flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {lang === 'bn' ? 'বিস্তারিত' : 'Details'}
                      </button>

                      <button
                        onClick={() => openAddOrRefund(row, 'ADD')}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 text-indigo-900 text-xs font-bold flex items-center gap-1"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        {lang === 'bn' ? 'জমা' : 'Add'}
                      </button>

                      {/* Rule 12: ONLY Admin can refund security deposits! */}
                      {user?.role === 'ADMIN' && row.current_deposit_balance > 0 && (
                        <button
                          onClick={() => openAddOrRefund(row, 'REFUND')}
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

      {/* Recent Transaction History (All Tenants) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <h2 className="text-lg font-extrabold text-slate-900 mb-3">
          {lang === 'bn' ? 'সর্বশেষ ডিপোজিট লেনদেনের ইতিহাস' : 'Recent Security Deposit Transactions'}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[820px]">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="p-2.5">{t('date')} / {t('time')}</th>
                <th className="p-2.5">{t('property')} / {t('unitNo')}</th>
                <th className="p-2.5">{t('tenant')}</th>
                <th className="p-2.5">{lang === 'bn' ? 'ধরন' : 'Type'}</th>
                <th className="p-2.5">{t('paymentMethod')}</th>
                <th className="p-2.5 text-right">{t('amount')}</th>
                <th className="p-2.5">{t('remarks')}</th>
                <th className="p-2.5">{lang === 'bn' ? 'এন্ট্রি' : 'By'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="p-2.5 whitespace-nowrap">
                    {formatDateStr(tx.transaction_date, lang)} {tx.transaction_time.slice(0, 5)}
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
                      {formatDepositTypeLabel(tx.transaction_type, lang)}
                    </span>
                  </td>
                  <td className="p-2.5">
                    <span
                      className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${getPaymentMethodBadgeClass(tx.payment_method)}`}
                    >
                      {formatPaymentMethodLabel(tx.payment_method, lang)}
                    </span>
                    {tx.bkash_trx_id && (
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {tx.bkash_trx_id}
                      </div>
                    )}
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

      {/* Per-Tenant Deposit Details & History Modal (with PDF Print!) */}
      {(detailData || loadingDetail) && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !loadingDetail) setDetailData(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[calc(100dvh-1.5rem)] flex flex-col shadow-2xl overflow-hidden">
            {loadingDetail || !detailData ? (
              <div className="p-8">
                <LoadingIndicator size="sm" />
              </div>
            ) : (
              <>
                {/* Modal Header */}
                <div className="bg-indigo-950 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0 pr-2">
                    <h2 className="text-lg font-extrabold flex items-center gap-2 flex-wrap">
                      <ShieldCheck className="w-5 h-5 text-indigo-300 shrink-0" />
                      <span className="truncate">{detailData.tenant.name}</span>
                      {detailData.tenant.status === 'INACTIVE' && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-500 text-white">
                          MOVED OUT
                        </span>
                      )}
                    </h2>
                    <p className="text-xs text-indigo-200 truncate mt-0.5">
                      {detailData.tenant.property_name} • {detailData.tenant.unit_number}
                      {detailData.tenant.floor ? ` (${detailData.tenant.floor})` : ''} •{' '}
                      {detailData.tenant.mobile}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailData(null)}
                    className="p-2 rounded-xl bg-indigo-900 hover:bg-indigo-800 shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-4 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
                  {/* Summary Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-bold text-slate-500">
                        {t('openingBalance')}
                      </div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">
                        {formatBDT(detailData.deposit.openingDeposit, lang)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-teal-50 border border-teal-200">
                      <div className="text-[11px] font-bold text-teal-800">
                        {lang === 'bn' ? 'অতিরিক্ত জমা' : 'Added / Excess'}
                      </div>
                      <div className="text-base font-extrabold text-teal-900 mt-0.5">
                        {formatBDT(
                          detailData.deposit.additionalDeposits +
                            detailData.deposit.overpaymentTransfers,
                          lang
                        )}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                      <div className="text-[11px] font-bold text-amber-800">{t('refunded')}</div>
                      <div className="text-base font-extrabold text-amber-900 mt-0.5">
                        {formatBDT(detailData.deposit.totalRefunded, lang)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-indigo-50 border-2 border-indigo-300">
                      <div className="text-[11px] font-bold text-indigo-800">
                        {t('currentBalance')}
                      </div>
                      <div className="text-lg font-extrabold text-indigo-950 mt-0.5">
                        {formatBDT(detailData.deposit.currentBalance, lang)}
                      </div>
                    </div>
                  </div>

                  {/* Quick Actions + PDF Print Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <h3 className="font-extrabold text-slate-800 text-sm sm:text-base">
                      {lang === 'bn'
                        ? `ডিপোজিট জমার সম্পূর্ণ ইতিহাস (${detailData.deposit.transactions.length})`
                        : `Complete Deposit History (${detailData.deposit.transactions.length})`}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={exportingPdf}
                        onClick={handleDownloadDetailPdf}
                        className="h-9 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 font-bold text-xs inline-flex items-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {exportingPdf
                          ? t('loading')
                          : lang === 'bn'
                            ? 'পিডিএফ / প্রিন্ট (PDF)'
                            : 'PDF Print'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const match = ledgers.find((l) => l.tenant_id === detailData.tenant.id);
                          if (match) openAddOrRefund(match, 'ADD');
                        }}
                        className="h-9 px-3.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs inline-flex items-center gap-1.5"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        {lang === 'bn' ? 'নতুন ডিপোজিট জমা' : 'Add Deposit'}
                      </button>
                    </div>
                  </div>

                  {/* Mobile History Cards */}
                  <div className="md:hidden space-y-2.5">
                    {detailData.deposit.transactions.length === 0 ? (
                      <div className="p-6 text-center text-sm text-slate-500 border border-slate-200 rounded-xl">
                        {lang === 'bn'
                          ? 'এই ভাড়াটিয়ার এখনো কোনো ডিপোজিট জমা নেই।'
                          : 'No deposit transactions recorded for this tenant yet.'}
                      </div>
                    ) : (
                      detailData.deposit.transactions.map((tx) => {
                        const isOut =
                          tx.transaction_type === 'REFUND' || tx.transaction_type === 'REVERSAL';
                        return (
                          <div
                            key={tx.id}
                            className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-xs font-extrabold text-slate-900">
                                  {formatDateStr(tx.transaction_date, lang)} •{' '}
                                  {tx.transaction_time.slice(0, 5)}
                                </div>
                                <span
                                  className={`inline-block mt-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                    isOut
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-indigo-100 text-indigo-800'
                                  }`}
                                >
                                  {formatDepositTypeLabel(tx.transaction_type, lang)}
                                </span>
                              </div>
                              <div className="text-right">
                                <div
                                  className={`text-base font-extrabold ${
                                    isOut ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {isOut ? '-' : '+'}
                                  {formatBDT(tx.amount, lang)}
                                </div>
                                <span
                                  className={`inline-block mt-0.5 text-[10px] font-extrabold px-2 py-0.5 rounded-full ${getPaymentMethodBadgeClass(tx.payment_method)}`}
                                >
                                  {formatPaymentMethodLabel(tx.payment_method, lang)}
                                </span>
                              </div>
                            </div>
                            {(tx.bkash_number || tx.bkash_trx_id) && (
                              <div className="text-[11px] font-mono text-slate-600">
                                {tx.bkash_number ? `No: ${tx.bkash_number}` : ''}
                                {tx.bkash_number && tx.bkash_trx_id ? ' • ' : ''}
                                {tx.bkash_trx_id ? `Ref: ${tx.bkash_trx_id}` : ''}
                              </div>
                            )}
                            {tx.notes && (
                              <div className="text-xs text-slate-600">{tx.notes}</div>
                            )}
                            <div className="text-[11px] text-slate-500">
                              {lang === 'bn' ? 'এন্ট্রি:' : 'By:'} {tx.entered_by_name}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Desktop History Table */}
                  <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                        <tr>
                          <th className="p-3">{t('date')} / {t('time')}</th>
                          <th className="p-3">{lang === 'bn' ? 'ধরন' : 'Type'}</th>
                          <th className="p-3">{t('paymentMethod')}</th>
                          <th className="p-3 text-right">{t('amount')}</th>
                          <th className="p-3">{t('remarks')}</th>
                          <th className="p-3">{lang === 'bn' ? 'এন্ট্রি' : 'By'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailData.deposit.transactions.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="p-6 text-center text-slate-500">
                              {lang === 'bn'
                                ? 'এই ভাড়াটিয়ার এখনো কোনো ডিপোজিট জমা নেই।'
                                : 'No deposit transactions recorded for this tenant yet.'}
                            </td>
                          </tr>
                        ) : (
                          detailData.deposit.transactions.map((tx) => {
                            const isOut =
                              tx.transaction_type === 'REFUND' ||
                              tx.transaction_type === 'REVERSAL';
                            return (
                              <tr key={tx.id} className="hover:bg-slate-50/80">
                                <td className="p-3 whitespace-nowrap">
                                  <div className="font-bold text-slate-900">
                                    {formatDateStr(tx.transaction_date, lang)}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {tx.transaction_time.slice(0, 5)}
                                  </div>
                                </td>
                                <td className="p-3">
                                  <span
                                    className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${
                                      isOut
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-indigo-100 text-indigo-800'
                                    }`}
                                  >
                                    {formatDepositTypeLabel(tx.transaction_type, lang)}
                                  </span>
                                </td>
                                <td className="p-3">
                                  <span
                                    className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${getPaymentMethodBadgeClass(tx.payment_method)}`}
                                  >
                                    {formatPaymentMethodLabel(tx.payment_method, lang)}
                                  </span>
                                  {(tx.bkash_number || tx.bkash_trx_id) && (
                                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                      {[tx.bkash_number, tx.bkash_trx_id]
                                        .filter(Boolean)
                                        .join(' • ')}
                                    </div>
                                  )}
                                </td>
                                <td
                                  className={`p-3 text-right font-extrabold whitespace-nowrap ${
                                    isOut ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {isOut ? '-' : '+'}
                                  {formatBDT(tx.amount, lang)}
                                </td>
                                <td className="p-3 text-xs text-slate-600">{tx.notes || '—'}</td>
                                <td className="p-3 text-xs text-slate-600">{tx.entered_by_name}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Add / Admin-Only Refund Modal */}
      {modalMode && targetRow && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalMode(null);
          }}
          className="fixed inset-0 z-[60] h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {modalMode === 'ADD' ? t('addDeposit') : t('refundDeposit')}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="p-1.5 rounded-lg bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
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
              <label className="block text-sm font-bold mb-1">{t('amount')} (BDT) *</label>
              <input
                type="number"
                required
                min="1"
                max={modalMode === 'REFUND' ? targetRow.current_deposit_balance : undefined}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-12 px-3 rounded-xl border-2 border-slate-300 text-lg font-extrabold"
              />
            </div>

            {/* Cash, bKash + Custom Payment Methods */}
            <PaymentMethodPicker
              value={payMethod}
              onChange={setPayMethod}
              refNumber={bkashNum}
              onRefNumberChange={setBkashNum}
              refTrxId={bkashTrx}
              onRefTrxIdChange={setBkashTrx}
              requireBkashFields={modalMode === 'ADD'}
              compact
            />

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
