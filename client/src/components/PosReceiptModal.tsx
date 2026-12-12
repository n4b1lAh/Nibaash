import { useState } from 'react';
import { History, Printer, ShieldAlert, X } from 'lucide-react';
import { PosReceiptData } from '../types';
import { apiRequest } from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDateStr, formatMonthLabel } from '../utils/format';

interface PosReceiptModalProps {
  receipt: PosReceiptData;
  onClose: () => void;
  onPrinted?: (updated: PosReceiptData) => void;
}

export function PosReceiptModal({
  receipt: initialReceipt,
  onClose,
  onPrinted,
}: PosReceiptModalProps) {
  const { lang, t } = useLanguage();
  const [receipt, setReceipt] = useState<PosReceiptData>(initialReceipt);
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm'>('80mm');
  const [printing, setPrinting] = useState(false);

  const isReprint = receipt.printCount > 0;

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const res = await apiRequest<{ receipt: PosReceiptData }>(
        `/payments/${receipt.paymentId}/print`,
        {
          method: 'POST',
          body: JSON.stringify({ paperSize }),
        }
      );
      setReceipt(res.receipt);
      onPrinted?.(res.receipt);
      setTimeout(() => {
        window.print();
      }, 100);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not log print');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 h-[100dvh] bg-black/65 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex flex-col shadow-2xl overflow-hidden">
        {/* Top Controls (Hidden during thermal print) */}
        <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-teal-400" />
            <h2 className="font-bold text-lg">{t('posReceiptTitle')}</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
          {/* Mandatory Rule 16 reminder */}
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-semibold">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
            <span>{t('noAmountNotice')}</span>
          </div>

          {/* Paper Size Toggle (58mm / 80mm) */}
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setPaperSize('58mm')}
              className={`px-4 py-2 rounded-xl font-bold text-sm border-2 ${
                paperSize === '58mm'
                  ? 'bg-teal-700 text-white border-teal-800'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {t('paper58')}
            </button>
            <button
              type="button"
              onClick={() => setPaperSize('80mm')}
              className={`px-4 py-2 rounded-xl font-bold text-sm border-2 ${
                paperSize === '80mm'
                  ? 'bg-teal-700 text-white border-teal-800'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {t('paper80')}
            </button>
          </div>

          {/* Thermal POS Receipt Preview — STRICTLY ZERO MONETARY AMOUNTS ANYWHERE */}
          <div className="flex justify-center bg-slate-100 p-4 rounded-xl border border-slate-200">
            <div
              id="pos-thermal-receipt"
              className={`bg-white text-black p-4 border border-dashed border-slate-400 shadow-sm font-mono ${
                paperSize === '58mm' ? 'paper-58mm w-[240px] text-xs' : 'paper-80mm w-[320px] text-sm'
              }`}
            >
              <div className="text-center border-b border-dashed border-black pb-2 mb-2">
                <div className="font-extrabold text-base leading-tight">{receipt.propertyName}</div>
                {receipt.propertyAddress && (
                  <div className="text-[11px] opacity-80 mt-0.5">{receipt.propertyAddress}</div>
                )}
                <div className="font-bold mt-1.5 tracking-wider">{t('posReceiptTitle')}</div>
                {isReprint && (
                  <div className="inline-block mt-1 px-2 py-0.5 border border-black text-[11px] font-extrabold">
                    *** {t('reprintBadge')} ***
                  </div>
                )}
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-2 mb-2">
                <div className="flex justify-between gap-2">
                  <span>{t('receiptNo')}:</span>
                  <span className="font-bold">{receipt.receiptNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{t('unitNo')}:</span>
                  <span className="font-bold">{receipt.unitNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{t('tenant')}:</span>
                  <span className="font-bold text-right">{receipt.tenantName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{t('date')}:</span>
                  <span>{formatDateStr(receipt.paymentDate, lang)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{t('time')}:</span>
                  <span>{formatDateStr(receipt.paymentTime, lang)}</span>
                </div>
              </div>

              <div className="border-b border-dashed border-black pb-2 mb-2">
                <div className="font-bold mb-1">{t('paidMonths')}:</div>
                {receipt.paidMonths.length > 0 ? (
                  <div className="space-y-1">
                    {receipt.paidMonths.map((m, idx) => (
                      <div key={idx} className="flex justify-between font-bold">
                        <span>{formatMonthLabel(m.billingMonth, lang)}</span>
                        <span>— {m.status}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="font-bold">Security Deposit — {receipt.paymentStatus}</div>
                )}
              </div>

              <div className="flex justify-between font-extrabold text-base mb-1">
                <span>{t('status')}:</span>
                <span>{receipt.paymentStatus}</span>
              </div>

              {receipt.remarks && (
                <div className="text-xs border-t border-dashed border-black pt-1.5 mt-1.5">
                  <span className="font-bold">{t('remarks')}: </span>
                  <span>{receipt.remarks}</span>
                </div>
              )}

              <div className="text-center text-[11px] border-t border-dashed border-black pt-2 mt-3">
                Thank you / ধন্যবাদ
              </div>
            </div>
          </div>

          {/* Print / Reprint Button */}
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="h-12 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
            >
              {t('close')}
            </button>
            <button
              type="button"
              disabled={printing}
              onClick={handlePrint}
              className="flex-1 h-12 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-base flex items-center justify-center gap-2 shadow"
            >
              <Printer className="w-5 h-5" />
              <span>{isReprint ? t('reprintNow') : t('printNow')}</span>
            </button>
          </div>

          {/* Reprint Audit Trail */}
          {receipt.printLogs.length > 0 && (
            <div className="border-t border-slate-200 pt-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 mb-2">
                <History className="w-4 h-4" />
                <span>
                  {t('printHistory')} ({receipt.printLogs.length})
                </span>
              </div>
              <div className="space-y-1 max-h-28 overflow-y-auto text-xs text-slate-600">
                {receipt.printLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded-lg"
                  >
                    <span>
                      <strong className="text-slate-800">{log.print_type}</strong> ({log.paper_size}) •{' '}
                      {log.printed_by_name}
                    </span>
                    <span>{log.printed_at.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
