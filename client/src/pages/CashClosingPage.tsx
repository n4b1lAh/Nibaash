import React, { useCallback, useEffect, useState } from 'react';
import { Calculator, CheckCircle2, Edit3 } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { formatBDT, formatDateStr, getTodayDhaka } from '../utils/format';

interface ClosingSummary {
  propertyId: number;
  closingDate: string;
  suggestedOpeningCash: number;
  totalCashCollection: number;
  totalBkashCollection: number;
  totalCollection: number;
}

interface ClosingRow {
  id: number;
  property_id: number;
  property_name: string;
  cashier_name: string;
  closing_date: string;
  opening_cash_balance: number;
  total_cash_collection: number;
  total_bkash_collection: number;
  total_collection: number;
  expected_cash_balance: number;
  actual_cash_in_hand: number;
  cash_difference: number;
  status: string;
  notes: string;
  closed_at: string;
}

export function CashClosingPage() {
  const { user, properties, selectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();

  const [targetPropId, setTargetPropId] = useState<number>(() =>
    user?.role === 'CASHIER' && user.assignedPropertyId
      ? user.assignedPropertyId
      : selectedPropertyId !== 'ALL'
        ? selectedPropertyId
        : properties[0]?.id || 1
  );
  const [closingDate, setClosingDate] = useState(getTodayDhaka());
  const [summary, setSummary] = useState<ClosingSummary | null>(null);
  const [closings, setClosings] = useState<ClosingRow[]>([]);

  const [openingCash, setOpeningCash] = useState('0');
  const [actualCash, setActualCash] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Audited correction modal
  const [editRow, setEditRow] = useState<ClosingRow | null>(null);
  const [editOpening, setEditOpening] = useState('');
  const [editActual, setEditActual] = useState('');
  const [editNotes, setEditNotes] = useState('');

  useEffect(() => {
    if (user?.role === 'CASHIER' && user.assignedPropertyId) {
      setTargetPropId(user.assignedPropertyId);
    } else if (selectedPropertyId !== 'ALL') {
      setTargetPropId(selectedPropertyId);
    } else if (properties.length > 0 && !targetPropId) {
      setTargetPropId(properties[0].id);
    }
  }, [user, selectedPropertyId, properties, targetPropId]);

  const loadClosingData = useCallback(async () => {
    try {
      const listQuery =
        selectedPropertyId !== 'ALL' ? `?propertyId=${selectedPropertyId}` : '';
      const [sumRes, listRes] = await Promise.all([
        targetPropId
          ? apiRequest<ClosingSummary>(
              `/closing/summary?propertyId=${targetPropId}&date=${closingDate}`
            )
          : Promise.resolve(null),
        apiRequest<{ closings: ClosingRow[] }>(`/closing${listQuery}`),
      ]);
      if (sumRes) {
        setSummary(sumRes);
        setOpeningCash(String(sumRes.suggestedOpeningCash));
      }
      setClosings(listRes.closings);
    } catch (err) {
      console.error(err);
    }
  }, [targetPropId, closingDate, selectedPropertyId]);

  useEffect(() => {
    loadClosingData();
  }, [loadClosingData]);

  const expectedCash = Number(openingCash || 0) + (summary?.totalCashCollection ?? 0);
  const diff = actualCash !== '' ? Number(actualCash) - expectedCash : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/closing', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: targetPropId,
          closingDate,
          openingCashBalance: Number(openingCash || 0),
          actualCashInHand: Number(actualCash),
          notes: notes.trim(),
        }),
      });
      setActualCash('');
      setNotes('');
      await loadClosingData();
      alert(lang === 'bn' ? 'দৈনিক ক্যাশ ক্লোজিং সংরক্ষিত হয়েছে!' : 'Daily Cash Closing saved!');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Closing failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRow) return;
    try {
      await apiRequest(`/closing/${editRow.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          openingCashBalance: Number(editOpening),
          actualCashInHand: Number(editActual),
          notes: editNotes.trim(),
        }),
      });
      setEditRow(null);
      await loadClosingData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Correction failed');
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
        <Calculator className="w-7 h-7 text-teal-700" />
        {t('dailyClosingTitle')}
      </h1>

      {/* Closing Entry Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border-2 border-teal-200 p-5 shadow-xs space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {user?.role === 'ADMIN' && (
            <div>
              <label className="block text-sm font-bold mb-1">{t('property')}</label>
              <select
                value={targetPropId}
                onChange={(e) => setTargetPropId(Number(e.target.value))}
                className="w-full h-12 px-3 rounded-xl border-2 border-slate-300 font-bold"
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-sm font-bold mb-1">{t('date')}</label>
            <input
              type="date"
              value={closingDate}
              onChange={(e) => setClosingDate(e.target.value)}
              className="w-full h-12 px-3 rounded-xl border-2 border-slate-300 font-bold"
            />
          </div>
        </div>

        {/* Auto-calculated Collection Summary */}
        {summary && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-xs font-bold text-emerald-800">{t('totalCashColl')}</div>
              <div className="text-2xl font-extrabold text-emerald-900 mt-0.5">
                {formatBDT(summary.totalCashCollection, lang)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-pink-50 border border-pink-200">
              <div className="text-xs font-bold text-pink-800">{t('totalBkashColl')}</div>
              <div className="text-2xl font-extrabold text-pink-900 mt-0.5">
                {formatBDT(summary.totalBkashCollection, lang)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-teal-50 border border-teal-200">
              <div className="text-xs font-bold text-teal-800">{t('totalDayColl')}</div>
              <div className="text-2xl font-extrabold text-teal-900 mt-0.5">
                {formatBDT(summary.totalCollection, lang)}
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-sm font-bold mb-1">{t('openingCash')} (BDT) *</label>
            <input
              type="number"
              required
              step="0.01"
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="w-full h-13 px-3.5 rounded-xl border-2 border-slate-300 text-xl font-extrabold"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-300 text-center">
            <div className="text-xs font-bold text-slate-600">{t('expectedCash')}</div>
            <div className="text-2xl font-extrabold text-slate-900">
              {formatBDT(expectedCash, lang)}
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold mb-1">{t('actualCashInHand')} (BDT) *</label>
            <input
              type="number"
              required
              step="0.01"
              value={actualCash}
              onChange={(e) => setActualCash(e.target.value)}
              placeholder="0"
              className="w-full h-13 px-3.5 rounded-xl border-2 border-teal-500 text-xl font-extrabold bg-teal-50/40"
            />
          </div>
        </div>

        {/* Live Difference Display (Short / Excess / Exact) */}
        {actualCash !== '' && (
          <div
            className={`p-4 rounded-xl border-2 flex items-center justify-between font-extrabold text-lg ${
              diff === 0
                ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                : diff < 0
                  ? 'bg-rose-50 border-rose-400 text-rose-900'
                  : 'bg-blue-50 border-blue-400 text-blue-900'
            }`}
          >
            <span>
              {t('cashDifference')}:{' '}
              {diff === 0 ? t('cashExact') : diff < 0 ? t('cashShort') : t('cashExcess')}
            </span>
            <span>
              {diff > 0 ? '+' : ''}
              {formatBDT(diff, lang)}
            </span>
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

        <button
          type="submit"
          disabled={submitting}
          className="w-full sm:w-auto h-13 px-8 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-base flex items-center justify-center gap-2 shadow"
        >
          <CheckCircle2 className="w-5 h-5" />
          <span>{submitting ? t('loading') : t('submitClosing')}</span>
        </button>
      </form>

      {/* Closing History Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <div className="p-4 border-b border-slate-200 font-extrabold text-slate-900">
          {lang === 'bn' ? 'দৈনিক ক্যাশ ক্লোজিং ইতিহাস' : 'Daily Cash Closing History'}
        </div>
        <table className="w-full text-sm text-left min-w-[960px]">
          <thead className="bg-slate-50 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">{t('date')}</th>
              <th className="p-3">{t('property')}</th>
              <th className="p-3">{t('cashierRole')}</th>
              <th className="p-3 text-right">{t('openingCash')}</th>
              <th className="p-3 text-right">{t('cash')}</th>
              <th className="p-3 text-right">{t('bkash')}</th>
              <th className="p-3 text-right">{t('expectedCash')}</th>
              <th className="p-3 text-right">{t('actualCashInHand')}</th>
              <th className="p-3 text-right">{t('cashDifference')}</th>
              <th className="p-3 text-center">{lang === 'bn' ? 'সংশোধন' : 'Action'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {closings.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-8 text-center text-slate-500">
                  {t('noRecords')}
                </td>
              </tr>
            ) : (
              closings.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="p-3 font-bold">
                    {formatDateStr(c.closing_date, lang)}
                    {c.status === 'CORRECTED' && (
                      <div className="text-[10px] text-amber-700 font-extrabold">CORRECTED</div>
                    )}
                  </td>
                  <td className="p-3">{c.property_name}</td>
                  <td className="p-3">{c.cashier_name}</td>
                  <td className="p-3 text-right">{formatBDT(c.opening_cash_balance, lang)}</td>
                  <td className="p-3 text-right text-emerald-700 font-bold">
                    {formatBDT(c.total_cash_collection, lang)}
                  </td>
                  <td className="p-3 text-right text-pink-700 font-bold">
                    {formatBDT(c.total_bkash_collection, lang)}
                  </td>
                  <td className="p-3 text-right font-bold">
                    {formatBDT(c.expected_cash_balance, lang)}
                  </td>
                  <td className="p-3 text-right font-extrabold">
                    {formatBDT(c.actual_cash_in_hand, lang)}
                  </td>
                  <td
                    className={`p-3 text-right font-extrabold ${
                      c.cash_difference === 0
                        ? 'text-emerald-700'
                        : c.cash_difference < 0
                          ? 'text-rose-700'
                          : 'text-blue-700'
                    }`}
                  >
                    {c.cash_difference > 0 ? '+' : ''}
                    {formatBDT(c.cash_difference, lang)}
                  </td>
                  <td className="p-3 text-center">
                    <button
                      onClick={() => {
                        setEditRow(c);
                        setEditOpening(String(c.opening_cash_balance));
                        setEditActual(String(c.actual_cash_in_hand));
                        setEditNotes(c.notes || '');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {t('correctClosing')}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Audited Correction Modal */}
      {editRow && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditRow(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={handleCorrectSubmit}
            className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-extrabold">{t('correctClosing')}</h3>
            <div>
              <label className="block text-sm font-bold mb-1">{t('openingCash')}</label>
              <input
                type="number"
                required
                step="0.01"
                value={editOpening}
                onChange={(e) => setEditOpening(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
              />
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">{t('actualCashInHand')}</label>
              <input
                type="number"
                required
                step="0.01"
                value={editActual}
                onChange={(e) => setEditActual(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
              />
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">{t('reason')} / {t('remarks')}</label>
              <input
                type="text"
                required
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditRow(null)}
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
          </form>
        </div>
      )}
    </div>
  );
}
