import type { SchoolProfile, Student } from '../types/school';
import { calculateAge } from './schoolLogic';

export type JenjangType = SchoolProfile['jenjang'];
export type SummaryDimension =
  | 'umum'
  | 'rentang_umur'
  | 'wilayah_kk'
  | 'agama'
  | 'dapodik';

export interface AgeBracket {
  id: string;
  label: string;
  min: number;
  max: number;
}

export interface RegionDetectionResult {
  isTargetRegion: boolean;
  label: string;
  nikRegionName: string;
  source: 'NIK' | 'Alamat' | 'Tidak Diketahui';
}

export interface StudentSummaryConfig {
  jenjang: JenjangType;
  groupBy: 'tingkat' | 'rombel';
  dimension: SummaryDimension;
  targetRegionKeyword: string;
  regionSourceMode: 'nik_dan_alamat' | 'alamat_saja';
  customAgeMin?: number;
  customAgeMax?: number;
  tingkatFilter?: string;
  genderFilter?: 'ALL' | 'L' | 'P';
  regionFilter?: 'ALL' | 'target' | 'outside';
  keywordFilter?: string;
  includeEmptyStandardGrades?: boolean;
  referenceDate?: Date;
}

export interface StudentSummaryRow {
  key: string;
  label: string;
  tingkat: string;
  total: number;
  lakiLaki: number;
  perempuan: number;
  nisnTerverifikasi: number;
  umurMin: number | null;
  umurMax: number | null;
  umurRataRata: number | null;
  umurBrackets: Record<string, number>;
  customAgeMatchCount: number;
  customAgeOutsideCount: number;
  targetRegionCount: number;
  outsideRegionCount: number;
  religionCounts: Record<string, number>;
  dapodikCounts: {
    Terverifikasi: number;
    'Perlu Verifikasi': number;
    Sinkron: number;
  };
  students: Student[];
}

export interface StudentSummaryReport {
  rows: StudentSummaryRow[];
  totals: StudentSummaryRow;
  ageBrackets: AgeBracket[];
  religionKeys: string[];
  filteredTotalStudents: number;
}

const KABUPATEN_KOTA_NIK_MAP: Record<string, string> = {
  '5101': 'Kabupaten Jembrana',
  '5102': 'Kabupaten Tabanan',
  '5103': 'Kabupaten Badung',
  '5104': 'Kabupaten Gianyar',
  '5105': 'Kabupaten Klungkung',
  '5106': 'Kabupaten Bangli',
  '5107': 'Kabupaten Karangasem',
  '5108': 'Kabupaten Buleleng',
  '5171': 'Kota Denpasar',
  '3171': 'Jakarta Pusat',
  '3172': 'Jakarta Utara',
  '3173': 'Jakarta Barat',
  '3174': 'Jakarta Selatan',
  '3175': 'Jakarta Timur',
  '3273': 'Kota Bandung',
  '3374': 'Kota Semarang',
  '3471': 'Kota Yogyakarta',
  '3578': 'Kota Surabaya',
  '5271': 'Kota Mataram',
};

const ROMAN_TO_GRADE: Record<string, string> = {
  I: '1',
  II: '2',
  III: '3',
  IV: '4',
  V: '5',
  VI: '6',
  VII: '7',
  VIII: '8',
  IX: '9',
  X: '10',
  XI: '11',
  XII: '12',
};

export function normalizeGradeLevel(rawKelas?: string, rawRombel?: string): string {
  const candidates = [rawKelas || '', rawRombel || ''];
  for (const raw of candidates) {
    const trimmed = raw.trim().toUpperCase().replace(/^KELAS\s+/, '');
    if (!trimmed) continue;

    const leadingRoman = trimmed.match(/^(XII|XI|X|IX|VIII|VII|VI|IV|V|III|II|I)(?=$|[\s\-_.])/);
    if (leadingRoman && ROMAN_TO_GRADE[leadingRoman[1]]) {
      return ROMAN_TO_GRADE[leadingRoman[1]];
    }

    const leadingNum = trimmed.match(/^(1[0-2]|[1-9])(?=$|[\s\-_.A-Z])/);
    if (leadingNum) {
      return leadingNum[1];
    }

    const fallbackNum = trimmed.match(/(1[0-2]|[1-9])/);
    if (fallbackNum) {
      return fallbackNum[1];
    }
  }
  return (rawKelas || rawRombel || 'Lainnya').trim() || 'Lainnya';
}

export function getExpectedGradesForJenjang(jenjang: JenjangType): string[] {
  switch (jenjang) {
    case 'SD':
      return ['1', '2', '3', '4', '5', '6'];
    case 'SMP':
      return ['7', '8', '9'];
    case 'SMA':
    case 'SMK':
      return ['10', '11', '12'];
  }
}

export function formatGradeLabel(tingkat: string, jenjang: JenjangType): string {
  if (jenjang === 'SMP') {
    const map: Record<string, string> = { '7': 'Kelas VII (7)', '8': 'Kelas VIII (8)', '9': 'Kelas IX (9)' };
    return map[tingkat] || `Kelas ${tingkat}`;
  }
  if (jenjang === 'SMA' || jenjang === 'SMK') {
    const map: Record<string, string> = { '10': 'Kelas X (10)', '11': 'Kelas XI (11)', '12': 'Kelas XII (12)' };
    return map[tingkat] || `Kelas ${tingkat}`;
  }
  return `Kelas ${tingkat}`;
}

export function getDefaultAgeBrackets(jenjang: JenjangType): AgeBracket[] {
  if (jenjang === 'SMP') {
    return [
      { id: 'u_lt_13', label: '< 13 Thn', min: 0, max: 12 },
      { id: 'u_13_15', label: '13–15 Thn', min: 13, max: 15 },
      { id: 'u_gt_15', label: '> 15 Thn', min: 16, max: 99 },
    ];
  }
  if (jenjang === 'SMA' || jenjang === 'SMK') {
    return [
      { id: 'u_lt_16', label: '< 16 Thn', min: 0, max: 15 },
      { id: 'u_16_18', label: '16–18 Thn', min: 16, max: 18 },
      { id: 'u_gt_18', label: '> 18 Thn', min: 19, max: 99 },
    ];
  }
  return [
    { id: 'u_lt_7', label: '< 7 Thn', min: 0, max: 6 },
    { id: 'u_7_9', label: '7–9 Thn', min: 7, max: 9 },
    { id: 'u_10_12', label: '10–12 Thn', min: 10, max: 12 },
    { id: 'u_gt_12', label: '> 12 Thn', min: 13, max: 99 },
  ];
}

export function extractTargetRegionKeyword(kabupatenKota?: string): string {
  const clean = (kabupatenKota || 'Denpasar')
    .replace(/^(kota|kabupaten|kab\.?)\s+/i, '')
    .trim();
  return clean || 'Denpasar';
}

export function detectStudentRegion(
  student: Student,
  targetRegionKeyword = 'Denpasar',
  mode: 'nik_dan_alamat' | 'alamat_saja' = 'nik_dan_alamat'
): RegionDetectionResult {
  const target = (targetRegionKeyword || 'Denpasar').trim().toLowerCase();
  const displayTarget = targetRegionKeyword.trim() || 'Denpasar';
  const cleanNik = (student.nik || '').replace(/\s+/g, '');
  const kabCode = /^\d{4}/.test(cleanNik) ? cleanNik.slice(0, 4) : '';
  const provCode = /^\d{2}/.test(cleanNik) ? cleanNik.slice(0, 2) : '';
  const mappedRegion =
    KABUPATEN_KOTA_NIK_MAP[kabCode] || (provCode === '51' ? 'Bali (Kabupaten Lain)' : '');
  const addressLower = (student.alamat || '').toLowerCase();

  if (mode === 'alamat_saja') {
    const inAddr = Boolean(target) && addressLower.includes(target);
    return {
      isTargetRegion: inAddr,
      label: inAddr ? `Domisili ${displayTarget}` : `Luar ${displayTarget}`,
      nikRegionName: mappedRegion || 'Tidak terdeteksi',
      source: 'Alamat',
    };
  }

  // In NIK + Alamat mode: if NIK encodes a known regency/city AND the target is a regency/province-level name, prefer NIK KK authority
  const knownCityKeyword = Object.values(KABUPATEN_KOTA_NIK_MAP).some((v) =>
    v.toLowerCase().includes(target)
  );

  if (target === 'bali' && provCode) {
    const isBali = provCode === '51';
    return {
      isTargetRegion: isBali,
      label: isBali ? 'KK Provinsi Bali' : `Luar Bali (${mappedRegion || `Kode ${provCode}`})`,
      nikRegionName: mappedRegion || `Wilayah Kode ${kabCode}`,
      source: 'NIK',
    };
  }

  if (kabCode && knownCityKeyword && KABUPATEN_KOTA_NIK_MAP[kabCode]) {
    const regionName = KABUPATEN_KOTA_NIK_MAP[kabCode];
    const matchNik = regionName.toLowerCase().includes(target);
    return {
      isTargetRegion: matchNik,
      label: matchNik ? `KK ${displayTarget}` : `Luar ${displayTarget} (${regionName})`,
      nikRegionName: regionName,
      source: 'NIK',
    };
  }

  if (kabCode && provCode !== '51' && knownCityKeyword) {
    // Non-Bali NIK code while target is a known city (e.g. Denpasar/Badung)
    return {
      isTargetRegion: false,
      label: `Luar ${displayTarget} (${mappedRegion || `Kode ${kabCode}`})`,
      nikRegionName: mappedRegion || `Wilayah Kode ${kabCode}`,
      source: 'NIK',
    };
  }

  // Fallback to address match (e.g. kecamatan/kelurahan keyword or unmapped NIK)
  if (addressLower) {
    const inAddr = Boolean(target) && addressLower.includes(target);
    return {
      isTargetRegion: inAddr,
      label: inAddr ? `Wilayah ${displayTarget}` : `Luar ${displayTarget}`,
      nikRegionName: mappedRegion || 'Dari Alamat',
      source: 'Alamat',
    };
  }

  return {
    isTargetRegion: false,
    label: `Luar ${displayTarget}`,
    nikRegionName: mappedRegion || 'Tidak Diketahui',
    source: 'Tidak Diketahui',
  };
}

function createEmptyRow(
  key: string,
  label: string,
  tingkat: string,
  ageBrackets: AgeBracket[]
): StudentSummaryRow {
  const brackets: Record<string, number> = {};
  for (const b of ageBrackets) {
    brackets[b.id] = 0;
  }
  return {
    key,
    label,
    tingkat,
    total: 0,
    lakiLaki: 0,
    perempuan: 0,
    nisnTerverifikasi: 0,
    umurMin: null,
    umurMax: null,
    umurRataRata: null,
    umurBrackets: brackets,
    customAgeMatchCount: 0,
    customAgeOutsideCount: 0,
    targetRegionCount: 0,
    outsideRegionCount: 0,
    religionCounts: {},
    dapodikCounts: {
      Terverifikasi: 0,
      'Perlu Verifikasi': 0,
      Sinkron: 0,
    },
    students: [],
  };
}

function matchesStudentFilters(
  student: Student,
  config: StudentSummaryConfig
): boolean {
  const tingkat = normalizeGradeLevel(student.kelas, student.rombel);
  if (config.tingkatFilter && config.tingkatFilter !== 'ALL' && tingkat !== config.tingkatFilter) {
    return false;
  }
  if (config.genderFilter && config.genderFilter !== 'ALL' && student.jenisKelamin !== config.genderFilter) {
    return false;
  }
  if (config.regionFilter && config.regionFilter !== 'ALL') {
    const reg = detectStudentRegion(student, config.targetRegionKeyword, config.regionSourceMode);
    if (config.regionFilter === 'target' && !reg.isTargetRegion) return false;
    if (config.regionFilter === 'outside' && reg.isTargetRegion) return false;
  }
  if (config.keywordFilter && config.keywordFilter.trim()) {
    const q = config.keywordFilter.trim().toLowerCase();
    const haystack = [
      student.nama,
      student.nisn,
      student.nik,
      student.tempatLahir,
      student.agama,
      student.kelas,
      student.rombel,
      student.alamat,
      student.namaWali,
      student.statusDapodik,
    ]
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

export function buildStudentSummaryReport(
  allStudents: Student[],
  config: StudentSummaryConfig
): StudentSummaryReport {
  const refDate = config.referenceDate || new Date();
  const ageBrackets = getDefaultAgeBrackets(config.jenjang);
  const hasCustomRange =
    typeof config.customAgeMin === 'number' &&
    typeof config.customAgeMax === 'number' &&
    !Number.isNaN(config.customAgeMin) &&
    !Number.isNaN(config.customAgeMax);
  const minCustom = hasCustomRange ? Math.min(config.customAgeMin!, config.customAgeMax!) : 0;
  const maxCustom = hasCustomRange ? Math.max(config.customAgeMin!, config.customAgeMax!) : 99;

  const filteredStudents = allStudents.filter((s) => matchesStudentFilters(s, config));
  const rowMap = new Map<string, StudentSummaryRow>();
  const religionSet = new Set<string>();

  if (config.groupBy === 'tingkat' && config.includeEmptyStandardGrades !== false) {
    const expected = getExpectedGradesForJenjang(config.jenjang);
    for (const tingkat of expected) {
      if (config.tingkatFilter && config.tingkatFilter !== 'ALL' && tingkat !== config.tingkatFilter) {
        continue;
      }
      rowMap.set(tingkat, createEmptyRow(tingkat, formatGradeLabel(tingkat, config.jenjang), tingkat, ageBrackets));
    }
  }

  for (const s of filteredStudents) {
    const tingkat = normalizeGradeLevel(s.kelas, s.rombel);
    const groupKey =
      config.groupBy === 'rombel'
        ? (s.rombel || `Kelas ${tingkat}`).trim().toUpperCase()
        : tingkat;
    const groupLabel =
      config.groupBy === 'rombel'
        ? `Rombel ${groupKey}`
        : formatGradeLabel(tingkat, config.jenjang);

    if (!rowMap.has(groupKey)) {
      rowMap.set(groupKey, createEmptyRow(groupKey, groupLabel, tingkat, ageBrackets));
    }
    const row = rowMap.get(groupKey)!;
    row.students.push(s);
    row.total += 1;
    if (s.jenisKelamin === 'L') row.lakiLaki += 1;
    else row.perempuan += 1;

    if (s.statusDapodik === 'Terverifikasi') row.nisnTerverifikasi += 1;
    if (s.statusDapodik in row.dapodikCounts) {
      row.dapodikCounts[s.statusDapodik] += 1;
    }

    const religion = (s.agama || 'Lainnya').trim() || 'Lainnya';
    religionSet.add(religion);
    row.religionCounts[religion] = (row.religionCounts[religion] || 0) + 1;

    const reg = detectStudentRegion(s, config.targetRegionKeyword, config.regionSourceMode);
    if (reg.isTargetRegion) row.targetRegionCount += 1;
    else row.outsideRegionCount += 1;

    const age = calculateAge(s.tanggalLahir, refDate);
    if (age.valid) {
      row.umurMin = row.umurMin === null ? age.years : Math.min(row.umurMin, age.years);
      row.umurMax = row.umurMax === null ? age.years : Math.max(row.umurMax, age.years);
      for (const b of ageBrackets) {
        if (age.years >= b.min && age.years <= b.max) {
          row.umurBrackets[b.id] = (row.umurBrackets[b.id] || 0) + 1;
          break;
        }
      }
      if (hasCustomRange) {
        if (age.years >= minCustom && age.years <= maxCustom) {
          row.customAgeMatchCount += 1;
        } else {
          row.customAgeOutsideCount += 1;
        }
      }
    }
  }

  const sortedRows = Array.from(rowMap.values()).sort((a, b) => {
    const numA = Number(a.tingkat);
    const numB = Number(b.tingkat);
    if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
      return numA - numB;
    }
    return a.key.localeCompare(b.key, 'id-ID', { numeric: true });
  });

  // Compute average age per row & aggregate totals
  const totals = createEmptyRow('TOTAL', `Total Seluruh ${config.jenjang}`, 'ALL', ageBrackets);
  let totalValidAges = 0;
  let totalAgeYearsSum = 0;

  for (const row of sortedRows) {
    let validCount = 0;
    let sumYears = 0;
    for (const s of row.students) {
      const age = calculateAge(s.tanggalLahir, refDate);
      if (age.valid) {
        validCount += 1;
        sumYears += age.years;
        totalValidAges += 1;
        totalAgeYearsSum += age.years;
      }
    }
    row.umurRataRata = validCount > 0 ? Number((sumYears / validCount).toFixed(1)) : null;

    totals.total += row.total;
    totals.lakiLaki += row.lakiLaki;
    totals.perempuan += row.perempuan;
    totals.nisnTerverifikasi += row.nisnTerverifikasi;
    totals.customAgeMatchCount += row.customAgeMatchCount;
    totals.customAgeOutsideCount += row.customAgeOutsideCount;
    totals.targetRegionCount += row.targetRegionCount;
    totals.outsideRegionCount += row.outsideRegionCount;
    totals.dapodikCounts.Terverifikasi += row.dapodikCounts.Terverifikasi;
    totals.dapodikCounts['Perlu Verifikasi'] += row.dapodikCounts['Perlu Verifikasi'];
    totals.dapodikCounts.Sinkron += row.dapodikCounts.Sinkron;

    if (row.umurMin !== null) {
      totals.umurMin = totals.umurMin === null ? row.umurMin : Math.min(totals.umurMin, row.umurMin);
    }
    if (row.umurMax !== null) {
      totals.umurMax = totals.umurMax === null ? row.umurMax : Math.max(totals.umurMax, row.umurMax);
    }
    for (const b of ageBrackets) {
      totals.umurBrackets[b.id] = (totals.umurBrackets[b.id] || 0) + (row.umurBrackets[b.id] || 0);
    }
    for (const [rel, count] of Object.entries(row.religionCounts)) {
      totals.religionCounts[rel] = (totals.religionCounts[rel] || 0) + count;
    }
    totals.students.push(...row.students);
  }

  totals.umurRataRata =
    totalValidAges > 0 ? Number((totalAgeYearsSum / totalValidAges).toFixed(1)) : null;

  return {
    rows: sortedRows,
    totals,
    ageBrackets,
    religionKeys: Array.from(religionSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
    filteredTotalStudents: filteredStudents.length,
  };
}
