const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeDigits(str: string): string {
  return str.replace(/[০-৯]/g, (d) => BN_DIGIT_MAP[d] ?? d);
}

/**
 * Parses common English & Bangla floor labels into a sortable numeric rank:
 * Basement (-1, -2...) < Ground/GF/G/0/নিচতলা (0) < 1st/1 (1) < 2nd/2 (2) < ... < 10th (10) < Rooftop (999) < Empty (9999)
 */
export function getFloorRank(floorRaw: unknown): number {
  const s = normalizeDigits(String(floorRaw ?? '').trim()).toLowerCase();
  if (!s) return 9999;

  if (s.includes('basement') || s.includes('বেজমেন্ট') || /^b\d*$/.test(s)) {
    const m = s.match(/(\d+)/);
    return m ? -Number(m[1]) : -1;
  }

  if (
    s === 'g' ||
    s === 'gf' ||
    s.includes('ground') ||
    s.includes('নিচ') ||
    s === '0' ||
    s === '0th'
  ) {
    return 0;
  }

  const wordRanks: Array<[RegExp, number]> = [
    [/(^|\s)(first|প্রথম)(\s|$)/, 1],
    [/(^|\s)(second|দ্বিতীয়|দ্বিতীয়)(\s|$)/, 2],
    [/(^|\s)(third|তৃতীয়|তৃতীয়)(\s|$)/, 3],
    [/(^|\s)(fourth|চতুর্থ)(\s|$)/, 4],
    [/(^|\s)(fifth|পঞ্চম)(\s|$)/, 5],
    [/(^|\s)(sixth|ষষ্ঠ)(\s|$)/, 6],
    [/(^|\s)(seventh|সপ্তম)(\s|$)/, 7],
    [/(^|\s)(eighth|অষ্টম)(\s|$)/, 8],
    [/(^|\s)(ninth|নবম)(\s|$)/, 9],
    [/(^|\s)(tenth|দশম)(\s|$)/, 10],
  ];
  for (const [re, rank] of wordRanks) {
    if (re.test(s)) return rank;
  }

  const numMatch = s.match(/-?\d+/);
  if (numMatch) {
    return Number(numMatch[0]);
  }

  if (s.includes('roof') || s.includes('ছাদ') || s.includes('penthouse')) {
    return 999;
  }

  return 9998;
}

/**
 * Natural ascending comparison for flat/room/shop numbers (e.g., 101 < 102 < 110, Flat-1A < Flat-2A < Flat-10A).
 */
export function compareUnitNumbers(aRaw: unknown, bRaw: unknown): number {
  const a = normalizeDigits(String(aRaw ?? '').trim());
  const b = normalizeDigits(String(bRaw ?? '').trim());
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export interface FloorSortableRow {
  property_id?: unknown;
  property_name?: unknown;
  floor?: unknown;
  unit_floor?: unknown;
  unit_number?: unknown;
}

/**
 * Sorts units / unit-based report rows by:
 * 1) Property (keeps each building grouped together when viewing All Properties)
 * 2) Floor ascending (Ground/0 -> 1st -> 2nd -> 3rd -> ... -> 10th)
 * 3) Room / Flat / Shop number ascending (101 -> 102 -> ... -> 201)
 */
export function compareByFloorAndUnit(a: FloorSortableRow, b: FloorSortableRow): number {
  if (a.property_id !== undefined && b.property_id !== undefined) {
    const pDiff = Number(a.property_id) - Number(b.property_id);
    if (pDiff !== 0) return pDiff;
  } else if (a.property_name !== undefined && b.property_name !== undefined) {
    const pNameDiff = String(a.property_name ?? '').localeCompare(
      String(b.property_name ?? ''),
      undefined,
      { numeric: true, sensitivity: 'base' }
    );
    if (pNameDiff !== 0) return pNameDiff;
  }

  const floorA = getFloorRank(a.floor ?? a.unit_floor);
  const floorB = getFloorRank(b.floor ?? b.unit_floor);
  if (floorA !== floorB) return floorA - floorB;

  return compareUnitNumbers(a.unit_number, b.unit_number);
}
