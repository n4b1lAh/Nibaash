import { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';

interface DateInputProps {
  value: string; // ISO YYYY-MM-DD
  onChange: (isoDate: string) => void;
  required?: boolean;
  className?: string;
}

const BN_TO_EN: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

function isoToDmy(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function dmyToIso(dmy: string): string | null {
  const cleaned = dmy
    .trim()
    .replace(/[০-৯]/g, (c) => BN_TO_EN[c] ?? c)
    .replace(/[-.\s]/g, '/');
  const m = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function DateInput({ value, onChange, required = false, className = '' }: DateInputProps) {
  const [text, setText] = useState<string>(() => isoToDmy(value));
  const [invalid, setInvalid] = useState(false);
  const pickerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setText(isoToDmy(value));
    setInvalid(false);
  }, [value]);

  const handleTextChange = (raw: string) => {
    const normalized = raw.replace(/[০-৯]/g, (c) => BN_TO_EN[c] ?? c);
    // Allow digits and slashes, auto-format DD/MM/YYYY as user types
    const digitsOnly = normalized.replace(/\D/g, '').slice(0, 8);
    let formatted = normalized.replace(/[^0-9/]/g, '').slice(0, 10);

    // Smart auto-slash when user is typing digits without manual slashes
    if (!normalized.includes('/') || normalized.length > text.length) {
      if (digitsOnly.length <= 2) {
        formatted = digitsOnly;
      } else if (digitsOnly.length <= 4) {
        formatted = `${digitsOnly.slice(0, 2)}/${digitsOnly.slice(2)}`;
      } else {
        formatted = `${digitsOnly.slice(0, 2)}/${digitsOnly.slice(2, 4)}/${digitsOnly.slice(4)}`;
      }
    }

    setText(formatted);
    if (formatted.length === 10) {
      const iso = dmyToIso(formatted);
      if (iso) {
        setInvalid(false);
        onChange(iso);
      } else {
        setInvalid(true);
      }
    } else if (formatted.length === 0) {
      setInvalid(false);
      onChange('');
    } else {
      setInvalid(false);
    }
  };

  const handleBlur = () => {
    if (!text.trim()) {
      setInvalid(false);
      return;
    }
    const iso = dmyToIso(text);
    if (iso) {
      setInvalid(false);
      setText(isoToDmy(iso));
      onChange(iso);
    } else {
      setInvalid(true);
    }
  };

  const openNativePicker = () => {
    const el = pickerRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      el.showPicker();
    } else {
      el.focus();
      el.click();
    }
  };

  return (
    <div className="relative flex items-center">
      <input
        type="text"
        inputMode="numeric"
        required={required}
        value={text}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        placeholder="DD/MM/YYYY"
        title="DD/MM/YYYY (e.g. 11/12/2026)"
        className={`w-full pr-10 font-semibold ${
          invalid ? 'border-rose-500 bg-rose-50/40' : ''
        } ${className}`}
      />

      {/* Hidden native date picker triggered by calendar icon */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        value={value || ''}
        onChange={(e) => {
          if (e.target.value) {
            setInvalid(false);
            onChange(e.target.value);
          }
        }}
        className="sr-only"
        aria-hidden="true"
      />

      <button
        type="button"
        onClick={openNativePicker}
        className="absolute right-2 p-1.5 rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 transition"
        title="Pick Date (DD/MM/YYYY)"
      >
        <Calendar className="w-4 h-4" />
      </button>
    </div>
  );
}
