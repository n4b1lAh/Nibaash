import { useEffect, useState } from 'react';
import { Banknote, Check, CreditCard, Plus, Smartphone, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { sanitizeBdPhoneInput } from '../utils/format';

export interface SavedPaymentMethod {
  id: number;
  name: string;
  is_default: number;
}

let cachedMethods: SavedPaymentMethod[] | null = null;

export async function fetchPaymentMethods(force = false): Promise<SavedPaymentMethod[]> {
  if (!force && cachedMethods) return cachedMethods;
  try {
    const res = await apiRequest<{ methods: SavedPaymentMethod[] }>('/payments/methods');
    cachedMethods = res.methods;
    return res.methods;
  } catch {
    return [
      { id: 1, name: 'CASH', is_default: 1 },
      { id: 2, name: 'BKASH', is_default: 1 },
    ];
  }
}

export function formatPaymentMethodLabel(method: string, lang: 'en' | 'bn'): string {
  const upper = String(method || '').toUpperCase();
  if (upper === 'CASH') return lang === 'bn' ? 'নগদ (Cash)' : 'Cash';
  if (upper === 'BKASH') return lang === 'bn' ? 'বিকাশ (bKash)' : 'bKash';
  if (upper === 'SYSTEM') return lang === 'bn' ? 'অটো ট্রান্সফার' : 'Auto Transfer';
  return method || 'Cash';
}

export function getPaymentMethodBadgeClass(method: string): string {
  const upper = String(method || '').toUpperCase();
  if (upper === 'CASH') return 'bg-emerald-100 text-emerald-800';
  if (upper === 'BKASH') return 'bg-pink-100 text-pink-800';
  if (upper === 'SYSTEM') return 'bg-teal-100 text-teal-800';
  return 'bg-indigo-100 text-indigo-800';
}

interface PaymentMethodPickerProps {
  value: string;
  onChange: (method: string) => void;
  refNumber?: string;
  onRefNumberChange?: (val: string) => void;
  refTrxId?: string;
  onRefTrxIdChange?: (val: string) => void;
  requireBkashFields?: boolean;
  label?: string;
  compact?: boolean;
}

export function PaymentMethodPicker({
  value,
  onChange,
  refNumber = '',
  onRefNumberChange,
  refTrxId = '',
  onRefTrxIdChange,
  requireBkashFields = false,
  label,
  compact = false,
}: PaymentMethodPickerProps) {
  const { lang, t } = useLanguage();
  const [methods, setMethods] = useState<SavedPaymentMethod[]>(
    cachedMethods ?? [
      { id: 1, name: 'CASH', is_default: 1 },
      { id: 2, name: 'BKASH', is_default: 1 },
    ]
  );
  const [addingCustom, setAddingCustom] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [savingCustom, setSavingCustom] = useState(false);

  useEffect(() => {
    let active = true;
    fetchPaymentMethods().then((list) => {
      if (active) setMethods(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveCustom = async () => {
    const clean = customInput.trim();
    if (!clean) return;
    setSavingCustom(true);
    try {
      const res = await apiRequest<{ method: string; methods: SavedPaymentMethod[] }>(
        '/payments/methods',
        {
          method: 'POST',
          body: JSON.stringify({ name: clean }),
        }
      );
      cachedMethods = res.methods;
      setMethods(res.methods);
      onChange(res.method);
      setCustomInput('');
      setAddingCustom(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save payment method');
    } finally {
      setSavingCustom(false);
    }
  };

  const upperVal = String(value || 'CASH').toUpperCase();
  const isCash = upperVal === 'CASH';
  const isBkash = upperVal === 'BKASH';
  const isCustom = !isCash && !isBkash;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className={`block font-bold text-slate-800 ${compact ? 'text-xs' : 'text-sm'}`}>
          {label ?? t('paymentMethod')} *
        </label>
        {!addingCustom && (
          <button
            type="button"
            onClick={() => setAddingCustom(true)}
            className="text-xs font-extrabold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            {lang === 'bn' ? 'কাস্টম মাধ্যম' : 'Custom Method'}
          </button>
        )}
      </div>

      {/* Method Selection Pills */}
      <div className="flex flex-wrap gap-2">
        {methods.map((m) => {
          const mUpper = m.name.toUpperCase();
          const selected = value.toUpperCase() === mUpper;
          let activeCls = 'bg-indigo-600 border-indigo-700 text-white shadow-xs';
          if (mUpper === 'CASH') activeCls = 'bg-emerald-600 border-emerald-700 text-white shadow-xs';
          if (mUpper === 'BKASH') activeCls = 'bg-pink-600 border-pink-700 text-white shadow-xs';

          return (
            <button
              key={m.name}
              type="button"
              onClick={() => onChange(m.name)}
              className={`${compact ? 'h-9 px-3 text-xs' : 'h-11 px-3.5 text-sm'} rounded-xl border-2 font-bold inline-flex items-center gap-1.5 transition ${
                selected
                  ? activeCls
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
              }`}
            >
              {mUpper === 'CASH' ? (
                <Banknote className="w-4 h-4 shrink-0" />
              ) : mUpper === 'BKASH' ? (
                <Smartphone className="w-4 h-4 shrink-0" />
              ) : (
                <CreditCard className="w-4 h-4 shrink-0" />
              )}
              <span>{formatPaymentMethodLabel(m.name, lang)}</span>
            </button>
          );
        })}
      </div>

      {/* Inline Custom Method Creator */}
      {addingCustom && (
        <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2">
          <div className="text-xs font-extrabold text-indigo-950">
            {lang === 'bn'
              ? 'নতুন পেমেন্ট মাধ্যমের নাম লিখুন (যেমন: Nagad, Bank, Cheque)'
              : 'Add Custom Payment Method (e.g. Nagad, Bank Transfer, Cheque)'}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveCustom();
                }
              }}
              placeholder={lang === 'bn' ? 'যেমন: নগদ (Nagad), ব্যাংক, চেক' : 'e.g. Nagad, Rocket, Bank'}
              className="flex-1 h-10 px-3 rounded-lg border border-indigo-300 bg-white text-sm font-semibold"
              autoFocus
            />
            <button
              type="button"
              disabled={savingCustom || !customInput.trim()}
              onClick={handleSaveCustom}
              className="h-10 px-3 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
            >
              <Check className="w-4 h-4" />
              {lang === 'bn' ? 'যোগ করুন' : 'Add'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingCustom(false);
                setCustomInput('');
              }}
              className="h-10 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-600 hover:bg-slate-100 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* bKash Extra Fields */}
      {isBkash && onRefNumberChange && onRefTrxIdChange && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-pink-50 border border-pink-200 p-3 rounded-xl">
          <div>
            <label className="block text-xs font-bold text-pink-950 mb-1">
              {t('bkashNumber')} {requireBkashFields ? '*' : ''}
            </label>
            <input
              type="tel"
              inputMode="tel"
              required={requireBkashFields}
              value={refNumber}
              onChange={(e) => onRefNumberChange(sanitizeBdPhoneInput(e.target.value))}
              placeholder="01712345678"
              className="w-full h-10 px-3 rounded-lg border border-pink-300 bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-pink-950 mb-1">
              {t('bkashTrxId')} {requireBkashFields ? '*' : ''}
            </label>
            <input
              type="text"
              required={requireBkashFields}
              value={refTrxId}
              onChange={(e) => onRefTrxIdChange(e.target.value)}
              placeholder="e.g. BKS8A72K1"
              className="w-full h-10 px-3 rounded-lg border border-pink-300 bg-white text-sm uppercase"
            />
          </div>
        </div>
      )}

      {/* Optional Reference Fields for Custom Methods (Bank / Nagad / Cheque / etc.) */}
      {isCustom && onRefNumberChange && onRefTrxIdChange && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-indigo-50/70 border border-indigo-200 p-3 rounded-xl">
          <div>
            <label className="block text-xs font-bold text-indigo-950 mb-1">
              {lang === 'bn' ? 'অ্যাকাউন্ট / মোবাইল (ঐচ্ছিক)' : 'Account / Mobile (Optional)'}
            </label>
            <input
              type="text"
              value={refNumber}
              onChange={(e) => onRefNumberChange(e.target.value)}
              placeholder={lang === 'bn' ? 'নম্বর বা অ্যাকাউন্ট...' : 'Account or mobile no...'}
              className="w-full h-10 px-3 rounded-lg border border-indigo-200 bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-indigo-950 mb-1">
              {lang === 'bn' ? 'রেফারেন্স / TrxID (ঐচ্ছিক)' : 'Reference / TrxID (Optional)'}
            </label>
            <input
              type="text"
              value={refTrxId}
              onChange={(e) => onRefTrxIdChange(e.target.value)}
              placeholder={lang === 'bn' ? 'চেক নং বা TrxID...' : 'TrxID / Cheque no...'}
              className="w-full h-10 px-3 rounded-lg border border-indigo-200 bg-white text-sm"
            />
          </div>
        </div>
      )}
    </div>
  );
}
