import React, { useEffect, useState } from 'react';
import { Banknote, CheckCircle2, Info, Smartphone, X } from 'lucide-react';
import { AllocationPreview, PaymentMethod, PosReceiptData } from '../types';
import { apiRequest } from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { formatBDT, formatMonthLabel, getBdMobileError, normalizeBdMobile, sanitizeBdPhoneInput } from '../utils/format';

interface CollectPaymentModalProps {
  tenantId: number;
  tenantName: string;
  unitNumber: string;
  propertyName: string;
  currentMonthDue: number;
  previousMonthsDue: number;
  totalOutstanding: number;
  securityDepositBalance: number;
  onClose: () => void;
  onSuccess: (receipt: PosReceiptData) => void;
}

export function CollectPaymentModal({
  tenantId,
  tenantName,
  unitNumber,
  propertyName,
  currentMonthDue,
  previousMonthsDue,
  totalOutstanding,
  securityDepositBalance,
  onClose,
  onSuccess,
}: CollectPaymentModalProps) {
  const { lang, t } = useLanguage();
  const [amount, setAmount] = useState<string>(
    currentMonthDue > 0 ? String(currentMonthDue) : totalOutstanding > 0 ? String(totalOutstanding) : ''
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [bkashNumber, setBkashNumber] = useState('');
  const [bkashTrxId, setBkashTrxId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [preview, setPreview] = useState<AllocationPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const num = Number(amount);
    if (!num || num <= 0) {
      setPreview(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiRequest<{ preview: AllocationPreview }>('/payments/preview', {
          method: 'POST',
          body: JSON.stringify({ tenantId, amountReceived: num }),
        });
        setPreview(res.preview);
      } catch {
        setPreview(null);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [amount, tenantId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const num = Number(amount);
    if (!num || num <= 0) {
      setError(lang === 'bn' ? 'সঠিক টাকার পরিমাণ লিখুন' : 'Please enter a valid positive amount');
      return;
    }
    let validBkashNum: string | undefined = undefined;
    if (paymentMethod === 'BKASH') {
      if (!bkashNumber.trim() || !bkashTrxId.trim()) {
        setError(
          lang === 'bn'
            ? 'বিকাশ নম্বর এবং ট্রানজেকশন আইডি অবশ্যই দিতে হবে'
            : 'bKash Number and Transaction ID are required'
        );
        return;
      }
      const normalized = normalizeBdMobile(bkashNumber);
      if (!normalized) {
        setError(getBdMobileError(lang));
        return;
      }
      validBkashNum = normalized;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ receipt: PosReceiptData }>('/payments', {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          amountReceived: num,
          paymentMethod,
          bkashNumber: validBkashNum,
          bkashTrxId: paymentMethod === 'BKASH' ? bkashTrxId.trim() : undefined,
          remarks: remarks.trim(),
        }),
      });
      onSuccess(res.receipt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl w-full max-w-xl max-h-[calc(100dvh-1.5rem)] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="bg-teal-800 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
          <div className="min-w-0 pr-2">
            <h2 className="text-lg sm:text-xl font-bold">{t('collectPaymentTitle')}</h2>
            <p className="text-xs sm:text-sm text-teal-100 truncate">
              {propertyName} • {unitNumber} • {tenantName}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-teal-700 hover:bg-teal-600 text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
          {/* Summary Strip */}
          <div className="grid grid-cols-3 gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3 text-center">
            <div>
              <div className="text-xs text-slate-500">{t('currentMonthRent')}</div>
              <div className="text-base font-extrabold text-slate-900">
                {formatBDT(currentMonthDue, lang)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('prevMonthDue')}</div>
              <div className="text-base font-extrabold text-rose-700">
                {formatBDT(previousMonthsDue, lang)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">{t('currentBalance')}</div>
              <div className="text-base font-extrabold text-indigo-700">
                {formatBDT(securityDepositBalance, lang)}
              </div>
            </div>
          </div>

          {/* Quick Amount Fill Buttons */}
          <div className="flex flex-wrap gap-2">
            {currentMonthDue > 0 && (
              <button
                type="button"
                onClick={() => setAmount(String(currentMonthDue))}
                className="px-3 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 text-sm font-bold"
              >
                {lang === 'bn' ? 'চলতি মাস:' : 'This Month:'} {formatBDT(currentMonthDue, lang)}
              </button>
            )}
            {totalOutstanding > 0 && totalOutstanding !== currentMonthDue && (
              <button
                type="button"
                onClick={() => setAmount(String(totalOutstanding))}
                className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-sm font-bold"
              >
                {lang === 'bn' ? 'মোট বকেয়া:' : 'Full Due:'} {formatBDT(totalOutstanding, lang)}
              </button>
            )}
          </div>

          {/* Amount Input */}
          <div>
            <label className="block text-sm font-bold text-slate-800 mb-1.5">
              {t('amountReceived')} *
            </label>
            <input
              type="number"
              step="0.01"
              min="1"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full h-14 px-4 rounded-xl border-2 border-slate-300 text-2xl font-extrabold text-slate-900 bg-white"
            />
          </div>

          {/* Live Payment Allocation Preview (Rule 6, 7, 8, 9!) */}
          {preview && (
            <div className="rounded-xl border-2 border-teal-200 bg-teal-50/70 p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-teal-900">
                <Info className="w-4 h-4" />
                <span>{t('allocationPreviewTitle')}</span>
              </div>
              <p className="text-xs text-teal-800">{t('currentMonthFirstNote')}</p>

              <div className="space-y-1.5 pt-1">
                {preview.allocations.map((a) => (
                  <div
                    key={a.monthlyBillId}
                    className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-teal-100 text-sm"
                  >
                    <div className="font-semibold text-slate-800">
                      {formatMonthLabel(a.billingMonth, lang)}{' '}
                      {a.isCurrentMonth && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-bold">
                          {lang === 'bn' ? 'চলতি মাস প্রথম' : 'Current First'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">
                        {formatBDT(a.allocatedAmount, lang)}
                      </span>
                      <span
                        className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${
                          a.billStatusAfter === 'PAID'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {a.billStatusAfter}
                      </span>
                    </div>
                  </div>
                ))}

                {preview.excessToSecurityDeposit > 0 && (
                  <div className="flex items-center justify-between bg-indigo-50 px-3 py-2 rounded-lg border-2 border-indigo-300 text-sm font-bold text-indigo-950">
                    <span>{t('excessToDepositLabel')}</span>
                    <span>+{formatBDT(preview.excessToSecurityDeposit, lang)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Payment Method Big Toggle Buttons */}
          <div>
            <label className="block text-sm font-bold text-slate-800 mb-1.5">
              {t('paymentMethod')} *
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPaymentMethod('CASH')}
                className={`h-14 rounded-xl border-2 font-bold text-base flex items-center justify-center gap-2 transition ${
                  paymentMethod === 'CASH'
                    ? 'bg-emerald-600 border-emerald-700 text-white shadow'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Banknote className="w-5 h-5" />
                <span>{t('cash')}</span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('BKASH')}
                className={`h-14 rounded-xl border-2 font-bold text-base flex items-center justify-center gap-2 transition ${
                  paymentMethod === 'BKASH'
                    ? 'bg-pink-600 border-pink-700 text-white shadow'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Smartphone className="w-5 h-5" />
                <span>{t('bkash')}</span>
              </button>
            </div>
          </div>

          {/* bKash Extra Fields */}
          {paymentMethod === 'BKASH' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-pink-50 border border-pink-200 p-3.5 rounded-xl">
              <div>
                <label className="block text-sm font-bold text-pink-950 mb-1">
                  {t('bkashNumber')} *
                </label>
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  value={bkashNumber}
                  onChange={(e) => setBkashNumber(sanitizeBdPhoneInput(e.target.value))}
                  placeholder="01712345678"
                  className="w-full h-11 px-3 rounded-lg border border-pink-300 bg-white text-base"
                />
                {bkashNumber && !normalizeBdMobile(bkashNumber) && (
                  <p className="text-[11px] font-bold text-rose-700 mt-1">
                    {getBdMobileError(lang)}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-bold text-pink-950 mb-1">
                  {t('bkashTrxId')} *
                </label>
                <input
                  type="text"
                  required
                  value={bkashTrxId}
                  onChange={(e) => setBkashTrxId(e.target.value)}
                  placeholder="e.g. BKS8A72K1"
                  className="w-full h-11 px-3 rounded-lg border border-pink-300 bg-white text-base uppercase"
                />
              </div>
            </div>
          )}

          {/* Remarks */}
          <div>
            <label className="block text-sm font-bold text-slate-800 mb-1">
              {t('remarksOptional')}
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={lang === 'bn' ? 'যেকোনো মন্তব্য লিখুন...' : 'Optional remarks...'}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-base"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-100 border border-rose-300 text-rose-900 text-sm font-semibold">
              {error}
            </div>
          )}

          {/* Submit Buttons */}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-13 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-base"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 h-13 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold text-base flex items-center justify-center gap-2 shadow"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>{submitting ? t('loading') : t('confirmAndPrint')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
