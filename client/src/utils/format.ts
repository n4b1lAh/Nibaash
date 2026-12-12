import { Lang } from '../i18n/translations';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

export function formatNumber(value: number | string, lang: Lang): string {
  const num = Number(value || 0);
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return lang === 'bn' ? toBanglaDigits(formatted) : formatted;
}

export function formatBDT(value: number | string, lang: Lang): string {
  return `৳${formatNumber(value, lang)}`;
}

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTHS_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
];

export function formatMonthLabel(yyyyMm: string, lang: Lang): string {
  if (!yyyyMm || !yyyyMm.includes('-')) return yyyyMm;
  const [y, m] = yyyyMm.split('-');
  const idx = Number(m) - 1;
  if (idx < 0 || idx > 11) return yyyyMm;
  if (lang === 'bn') {
    return `${MONTHS_BN[idx]} ${toBanglaDigits(y)}`;
  }
  return `${MONTHS_EN[idx]} ${y}`;
}

export function formatDateStr(dateStr: string | null | undefined, lang: Lang): string {
  if (!dateStr) return '—';
  // Convert ISO YYYY-MM-DD to DD/MM/YYYY (Bangladesh standard)
  let out = dateStr;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-');
    out = `${d}/${m}/${y}`;
  }
  return lang === 'bn' ? toBanglaDigits(out) : out;
}

const WEEKDAYS_EN = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];
const WEEKDAYS_BN = [
  'রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার',
];

export function formatFullDateWithDay(dateStr: string | null | undefined, lang: Lang): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayIdx = dt.getUTCDay();
  const monthIdx = m - 1;
  if (lang === 'bn') {
    return `${WEEKDAYS_BN[dayIdx]}, ${toBanglaDigits(d)} ${MONTHS_BN[monthIdx]} ${toBanglaDigits(y)}`;
  }
  return `${WEEKDAYS_EN[dayIdx]}, ${d} ${MONTHS_EN[monthIdx]} ${y}`;
}

export function getTodayDhaka(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}`;
}

export function getCurrentMonthDhaka(): string {
  return getTodayDhaka().slice(0, 7);
}

const BN_TO_EN_MAP: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

/**
 * Allows any phone number characters while typing (English/Bangla digits, +, -, spaces).
 */
export function sanitizeBdPhoneInput(raw: string): string {
  return raw.replace(/[^0-9০-৯+\-\s()]/g, '').slice(0, 24);
}

/**
 * Accepts any non-empty phone number. Returns trimmed number or null if empty.
 */
export function normalizeBdMobile(raw: string): string | null {
  const cleaned = raw.trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function getBdMobileError(lang: Lang): string {
  return lang === 'bn'
    ? 'মোবাইল নম্বর লিখুন'
    : 'Please enter a mobile number';
}
