export interface AgeBreakdown {
  years: number;
  months: number;
  days: number;
  label: string;
  valid: boolean;
}

export function calculateAge(birthDateStr: string, referenceDate: Date = new Date()): AgeBreakdown {
  if (!birthDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) {
    return { years: 0, months: 0, days: 0, label: 'Tanggal tidak valid', valid: false };
  }

  const [y, m, d] = birthDateStr.split('-').map(Number);
  const birth = new Date(y, m - 1, d);
  if (
    birth.getFullYear() !== y ||
    birth.getMonth() !== m - 1 ||
    birth.getDate() !== d ||
    birth > referenceDate
  ) {
    return { years: 0, months: 0, days: 0, label: 'Tanggal tidak valid', valid: false };
  }

  let years = referenceDate.getFullYear() - birth.getFullYear();
  let months = referenceDate.getMonth() - birth.getMonth();
  let days = referenceDate.getDate() - birth.getDate();

  if (days < 0) {
    const prevMonth = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 0);
    days += prevMonth.getDate();
    months -= 1;
  }

  if (months < 0) {
    months += 12;
    years -= 1;
  }

  return {
    years,
    months,
    days,
    label: `${years} thn ${months} bln`,
    valid: true,
  };
}

export interface NISNVerificationResult {
  valid: boolean;
  status: 'Terverifikasi' | 'Tidak Valid' | 'Peringatan';
  parsedBirthYearPrefix?: string;
  message: string;
}

export function verifyNISN(nisn: string, birthDateStr?: string): NISNVerificationResult {
  const clean = nisn.replace(/\s+/g, '');
  if (!/^\d{10}$/.test(clean)) {
    return {
      valid: false,
      status: 'Tidak Valid',
      message: 'NISN wajib terdiri dari tepat 10 digit angka.',
    };
  }

  if (/^(\d)\1{9}$/.test(clean)) {
    return {
      valid: false,
      status: 'Tidak Valid',
      message: 'NISN tidak boleh berupa angka berulang identik.',
    };
  }

  // Standard Kemendikbud NISN starts with 3 digits derived from birth year (e.g., 012 -> 2012, 009 -> 2009, 998 -> 1998) or 3xx for Kemenag/Khusus
  const prefix3 = clean.slice(0, 3);
  let inferredYear: number | null = null;
  const numPrefix = Number(prefix3);
  if (prefix3.startsWith('0')) {
    inferredYear = 2000 + Number(prefix3.slice(1));
  } else if (prefix3.startsWith('9')) {
    inferredYear = 1900 + Number(prefix3.slice(1));
  } else if (numPrefix >= 300 && numPrefix <= 325) {
    inferredYear = null; // Kemenag / khusus
  }

  if (birthDateStr && /^\d{4}-\d{2}-\d{2}$/.test(birthDateStr)) {
    const actualYear = Number(birthDateStr.slice(0, 4));
    if (inferredYear !== null && Math.abs(inferredYear - actualYear) > 1) {
      return {
        valid: false,
        status: 'Peringatan',
        parsedBirthYearPrefix: String(inferredYear),
        message: `Prefiks NISN (${prefix3} → tahun ~${inferredYear}) tidak selaras dengan tahun lahir (${actualYear}).`,
      };
    }
  }

  return {
    valid: true,
    status: 'Terverifikasi',
    parsedBirthYearPrefix: inferredYear ? String(inferredYear) : prefix3,
    message: inferredYear
      ? `NISN 10 digit valid (registrasi angkatan lahir ${inferredYear}).`
      : 'NISN 10 digit valid (format khusus/lintas kementerian).',
  };
}

export interface NIPVerificationResult {
  valid: boolean;
  kind: 'NIP' | 'NIPPPK' | 'NON_ASN' | 'INVALID';
  birthDate?: string;
  appointmentPeriod?: string;
  gender?: 'L' | 'P';
  sequence?: string;
  message: string;
}

export function verifyNIPorNIPPPK(
  rawCode: string,
  employmentStatus?: 'PNS' | 'PPPK' | 'GTT' | 'PTT'
): NIPVerificationResult {
  const clean = rawCode.replace(/[\s.-]/g, '');

  if (employmentStatus === 'GTT' || employmentStatus === 'PTT') {
    if (!clean || clean === '-') {
      return {
        valid: true,
        kind: 'NON_ASN',
        message: 'Pegawai Non-ASN (GTT/PTT) tidak wajib memiliki NIP/NIPPPK.',
      };
    }
  }

  if (!/^\d{18}$/.test(clean)) {
    return {
      valid: false,
      kind: 'INVALID',
      message: 'NIP / NIPPPK resmi ASN wajib terdiri dari tepat 18 digit angka.',
    };
  }

  const birthYear = Number(clean.slice(0, 4));
  const birthMonth = Number(clean.slice(4, 6));
  const birthDay = Number(clean.slice(6, 8));
  const appYear = Number(clean.slice(8, 12));
  const appMonthOrCode = Number(clean.slice(12, 14));
  const middlePair = clean.slice(12, 14);
  const genderDigit = clean.slice(14, 15);
  const sequence = clean.slice(15, 18);

  const birthObj = new Date(birthYear, birthMonth - 1, birthDay);
  const isValidBirth =
    birthYear >= 1945 &&
    birthYear <= 2010 &&
    birthObj.getFullYear() === birthYear &&
    birthObj.getMonth() === birthMonth - 1 &&
    birthObj.getDate() === birthDay;

  if (!isValidBirth) {
    return {
      valid: false,
      kind: 'INVALID',
      message: '8 digit pertama tanggal lahir pada NIP/NIPPPK tidak valid.',
    };
  }

  if (appYear < birthYear + 17 || appYear > 2035) {
    return {
      valid: false,
      kind: 'INVALID',
      message: `Tahun pengangkatan (${appYear}) tidak logis terhadap tahun lahir (${birthYear}).`,
    };
  }

  if (genderDigit !== '1' && genderDigit !== '2') {
    return {
      valid: false,
      kind: 'INVALID',
      message: 'Digit ke-15 kode jenis kelamin wajib 1 (Laki-laki) atau 2 (Perempuan).',
    };
  }

  const birthDate = `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  const gender: 'L' | 'P' = genderDigit === '1' ? 'L' : 'P';

  // NIPPPK uses code 21 / 22 (formasi PPPK) in digits 13-14, whereas NIP PNS uses month 01-12
  const isPppkCode = middlePair === '21' || middlePair === '22' || employmentStatus === 'PPPK';

  if (isPppkCode && (middlePair === '21' || middlePair === '22')) {
    return {
      valid: true,
      kind: 'NIPPPK',
      birthDate,
      appointmentPeriod: `Formasi Tahun ${appYear} (Kode ${middlePair})`,
      gender,
      sequence,
      message: `NIPPPK Terverifikasi: Lahir ${birthDate}, Formasi PPPK ${appYear}, ${gender === 'L' ? 'Laki-laki' : 'Perempuan'}, Urut #${sequence}.`,
    };
  }

  if (appMonthOrCode >= 1 && appMonthOrCode <= 12) {
    return {
      valid: true,
      kind: 'NIP',
      birthDate,
      appointmentPeriod: `TMT ${String(appMonthOrCode).padStart(2, '0')}/${appYear}`,
      gender,
      sequence,
      message: `NIP PNS Terverifikasi: Lahir ${birthDate}, TMT ${String(appMonthOrCode).padStart(2, '0')}/${appYear}, ${gender === 'L' ? 'Laki-laki' : 'Perempuan'}, Urut #${sequence}.`,
    };
  }

  return {
    valid: false,
    kind: 'INVALID',
    message: 'Digit ke 13-14 tidak sesuai format bulan TMT (01-12) atau kode formasi PPPK (21/22).',
  };
}

export interface NIKVerificationResult {
  valid: boolean;
  provinceName?: string;
  birthDate?: string;
  gender?: 'L' | 'P';
  message: string;
}

const PROVINCE_MAP: Record<string, string> = {
  '11': 'Aceh',
  '12': 'Sumatera Utara',
  '13': 'Sumatera Barat',
  '31': 'DKI Jakarta',
  '32': 'Jawa Barat',
  '33': 'Jawa Tengah',
  '34': 'DI Yogyakarta',
  '35': 'Jawa Timur',
  '36': 'Banten',
  '51': 'Bali',
  '52': 'Nusa Tenggara Barat',
  '53': 'Nusa Tenggara Timur',
  '61': 'Kalimantan Barat',
  '73': 'Sulawesi Selatan',
};

export function verifyNIK(nik: string): NIKVerificationResult {
  const clean = nik.replace(/\s+/g, '');
  if (!/^\d{16}$/.test(clean)) {
    return { valid: false, message: 'NIK wajib terdiri dari tepat 16 digit angka.' };
  }

  const provCode = clean.slice(0, 2);
  let day = Number(clean.slice(6, 8));
  const month = Number(clean.slice(8, 10));
  const yearShort = Number(clean.slice(10, 12));

  let gender: 'L' | 'P' = 'L';
  if (day > 40) {
    gender = 'P';
    day -= 40;
  }

  if (day < 1 || day > 31 || month < 1 || month > 12) {
    return { valid: false, message: 'Kode tanggal lahir pada NIK tidak valid.' };
  }

  const currentYearShort = new Date().getFullYear() % 100;
  const fullYear = yearShort <= currentYearShort ? 2000 + yearShort : 1900 + yearShort;
  const birthDate = `${fullYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const provinceName = PROVINCE_MAP[provCode] || `Wilayah Kode ${provCode}`;

  return {
    valid: true,
    provinceName,
    birthDate,
    gender,
    message: `NIK valid (${provinceName}, ${gender === 'L' ? 'Laki-laki' : 'Perempuan'}, lahir ${birthDate}).`,
  };
}

export function sanitizeExternalUrl(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}

export function buildGoogleAddressLookupUrl(
  address: string,
  nik?: string,
  regionFallback?: string
): { mapsUrl: string; searchUrl: string; queryLabel: string } {
  const nikInfo = nik ? verifyNIK(nik) : null;
  const regionPart = nikInfo?.valid && nikInfo.provinceName ? nikInfo.provinceName : regionFallback || '';
  const queryParts = [address.trim(), regionPart].filter(Boolean);
  const query = queryParts.join(', ') || 'Indonesia';
  const encoded = encodeURIComponent(query);

  return {
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encoded}`,
    searchUrl: `https://www.google.com/search?q=${encoded}`,
    queryLabel: query,
  };
}

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function toRomanMonth(monthOneBased: number): string {
  if (monthOneBased < 1 || monthOneBased > 12) return 'I';
  return ROMAN_MONTHS[monthOneBased - 1];
}

export function generateOfficialLetterNumber(params: {
  klasifikasiKode: string;
  nomorUrut: number;
  kodeSuratSekolah: string;
  tanggalSurat: string;
}): string {
  const kode = params.klasifikasiKode.trim() || '421.2';
  const urut = String(Math.max(1, Math.floor(params.nomorUrut))).padStart(3, '0');
  const sekolah = (params.kodeSuratSekolah.trim() || 'SKL').toUpperCase();

  let month = new Date().getMonth() + 1;
  let year = new Date().getFullYear();

  if (/^\d{4}-\d{2}-\d{2}$/.test(params.tanggalSurat)) {
    year = Number(params.tanggalSurat.slice(0, 4));
    month = Number(params.tanggalSurat.slice(5, 7));
  }

  return `${kode}/${urut}/${sekolah}/${toRomanMonth(month)}/${year}`;
}

/**
 * Extracts the sequence integer from common Indonesian official letter number formats
 * such as "421.2/146/SDN1-DPS/XII/2026", "005/042/SMPN1/I/2026", "145/SDN1/2026", or "145".
 */
export function extractSequenceFromLetterNumber(nomorSurat?: string | null): number | null {
  if (!nomorSurat) return null;
  const trimmed = nomorSurat.trim();
  if (!trimmed) return null;

  const normalizeSeq = (raw: string): number | null => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 999999) return null;
    return parsed;
  };

  if (trimmed.includes('/')) {
    const parts = trimmed.split('/').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      // Standard format: {klasifikasi}/{nomorUrut}/{kodeSekolah}/{bulan}/{tahun}
      const secondMatch = parts[1].match(/^0*(\d{1,6})(?:$|[^0-9])/);
      if (secondMatch) {
        const val = normalizeSeq(secondMatch[1]);
        if (val !== null) return val;
      }

      // Alternative leading number format: {nomorUrut}/{kodeSekolah}/{tahun}
      const firstPureMatch = parts[0].match(/^0*(\d{1,6})$/);
      if (firstPureMatch) {
        const val = normalizeSeq(firstPureMatch[1]);
        if (val !== null) return val;
      }

      // Fallback to intermediate purely numeric segments (excluding final year segment)
      for (let i = 1; i < parts.length - 1; i += 1) {
        const midMatch = parts[i].match(/^0*(\d{1,6})$/);
        if (midMatch) {
          const val = normalizeSeq(midMatch[1]);
          if (val !== null) return val;
        }
      }
    }
    return null;
  }

  const singleMatch = trimmed.match(/^(?:NO\.?\s*)?0*(\d{1,6})$/i);
  return singleMatch ? normalizeSeq(singleMatch[1]) : null;
}

export interface LetterSequenceSummary {
  nextUrut: number;
  effectiveLastUrut: number;
  source: 'archive' | 'school_setting' | 'initial';
  configuredLastUrut: number;
  configuredLastLetterNumber: string;
  archiveMaxUrut: number;
  archiveLastLetter: {
    nomorSurat: string;
    nomorUrut: number;
    tanggalSurat: string;
    perihal: string;
    nomorManual: boolean;
  } | null;
}

export function computeNextLetterSequenceInfo(params: {
  letters: Array<{
    arah?: 'keluar' | 'masuk';
    nomorUrut?: number;
    nomorSurat?: string;
    nomorManual?: boolean;
    tanggalSurat?: string;
    perihal?: string;
  }>;
  lastSchoolSequence?: number | null;
  lastSchoolLetterNumber?: string | null;
}): LetterSequenceSummary {
  const configuredLastLetterNumber = (params.lastSchoolLetterNumber || '').trim();
  const explicitSeq = Math.max(0, Math.min(999999, Math.floor(Number(params.lastSchoolSequence) || 0)));
  const parsedSettingSeq =
    explicitSeq === 0 && configuredLastLetterNumber
      ? extractSequenceFromLetterNumber(configuredLastLetterNumber) || 0
      : 0;
  const configuredLastUrut = explicitSeq > 0 ? explicitSeq : parsedSettingSeq;

  let archiveMaxUrut = 0;
  let archiveLastLetter: LetterSequenceSummary['archiveLastLetter'] = null;

  for (const item of params.letters) {
    // Incoming mail uses external sender numbering and must not hijack school outgoing sequence.
    if (item.arah === 'masuk') continue;
    const rawUrut = Math.max(0, Math.floor(Number(item.nomorUrut) || 0));
    const parsedFromNumber = extractSequenceFromLetterNumber(item.nomorSurat) || 0;
    const effective = Math.max(rawUrut, parsedFromNumber);
    if (effective > archiveMaxUrut) {
      archiveMaxUrut = effective;
      archiveLastLetter = {
        nomorSurat: (item.nomorSurat || '').trim() || `#${effective}`,
        nomorUrut: effective,
        tanggalSurat: item.tanggalSurat || '-',
        perihal: item.perihal || '-',
        nomorManual: Boolean(item.nomorManual),
      };
    }
  }

  const effectiveLastUrut = Math.max(configuredLastUrut, archiveMaxUrut);
  const source: LetterSequenceSummary['source'] =
    effectiveLastUrut === 0
      ? 'initial'
      : archiveMaxUrut >= configuredLastUrut && archiveLastLetter !== null
        ? 'archive'
        : 'school_setting';

  return {
    nextUrut: effectiveLastUrut + 1,
    effectiveLastUrut,
    source,
    configuredLastUrut,
    configuredLastLetterNumber,
    archiveMaxUrut,
    archiveLastLetter,
  };
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function calculateFinanceSummary(
  entries: Array<{ jenis: 'Penerimaan' | 'Pengeluaran'; jumlah: number }>
): { totalPenerimaan: number; totalPengeluaran: number; saldoAkhir: number } {
  let totalPenerimaan = 0;
  let totalPengeluaran = 0;
  for (const entry of entries) {
    if (entry.jenis === 'Penerimaan') {
      totalPenerimaan += entry.jumlah;
    } else {
      totalPengeluaran += entry.jumlah;
    }
  }
  return {
    totalPenerimaan,
    totalPengeluaran,
    saldoAkhir: totalPenerimaan - totalPengeluaran,
  };
}

/**
 * Derives a short, uppercase alphanumeric prefix from the school's metadata
 * (letter code, NPSN, tenant slug, or school name initials) without hardcoding any school.
 */
export function deriveSchoolShortCode(
  school?: { kodeSuratSekolah?: string; npsn?: string; namaSekolah?: string },
  fallbackSchoolId?: string
): string {
  const clean = (raw?: string) => (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  const kode = clean(school?.kodeSuratSekolah);
  if (kode) return kode.slice(0, 8);

  const npsn = clean(school?.npsn);
  if (npsn) return npsn.slice(0, 8);

  const nameWords = (school?.namaSekolah || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (nameWords.length > 0) {
    const initials = clean(
      nameWords
        .map((w) => (/\d/.test(w) ? w : w[0]))
        .join('')
    );
    if (initials.length >= 2) return initials.slice(0, 8);
  }

  const fb = clean(fallbackSchoolId && fallbackSchoolId !== 'primary' ? fallbackSchoolId : '');
  if (fb) return fb.slice(0, 8);

  return 'SKL';
}

/**
 * Generates a collision-resistant uppercase reference code (e.g., for letter barcodes or BKU receipts).
 */
export function generateDocumentReferenceCode(prefix: string, randomSuffix?: string): string {
  const cleanPrefix =
    prefix
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'DOC';

  let suffix = (randomSuffix || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  if (!suffix) {
    const bytes = new Uint8Array(4);
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
      globalThis.crypto.getRandomValues(bytes);
      suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    } else {
      suffix = `${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296)
        .toString(36)
        .toUpperCase()
        .padStart(2, '0')}`;
    }
  }
  return `${cleanPrefix}-${suffix}`;
}

