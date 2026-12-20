import * as XLSX from 'xlsx';
import type { FinanceEntry, InventoryItem, StaffMember, Student } from '../types/school';
import { verifyNISN } from './schoolLogic';
import { normalizeGradeLevel } from './studentSummary';

export type ImportedStudentRow = Omit<Student, 'id' | 'createdAt' | 'updatedAt'>;
export type ImportedStaffRow = Omit<StaffMember, 'id' | 'createdAt' | 'updatedAt'>;
export type ImportedInventoryRow = Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>;
export type ImportedFinanceRow = Omit<FinanceEntry, 'id' | 'createdAt' | 'updatedAt' | 'status'>;

export interface ExcelParseResult<T> {
  rows: T[];
  skippedCount: number;
  warnings: string[];
}

function normalizeHeaderKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeRowMap(rawRow: Record<string, unknown>): Record<string, unknown> {
  const mapped: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawRow)) {
    mapped[normalizeHeaderKey(k)] = v;
  }
  return mapped;
}

function pickValue(row: Record<string, unknown>, aliases: string[]): unknown {
  for (const alias of aliases) {
    const key = normalizeHeaderKey(alias);
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return undefined;
}

function pickString(row: Record<string, unknown>, aliases: string[], fallback = ''): string {
  const val = pickValue(row, aliases);
  if (val === undefined) return fallback;
  return String(val).trim();
}

export function normalizeExcelDate(val: unknown, fallback = '2015-01-01'): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof val === 'number' && val > 1000 && val < 100000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  const str = String(val ?? '').trim();
  if (!str) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  return fallback;
}

export function parseNumericValue(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  const raw = String(val ?? '').trim();
  if (!raw) return fallback;
  const cleaned = raw.replace(/[^0-9,-]/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isNaN(num) ? fallback : num;
}

function normalizeGender(raw: string): 'L' | 'P' {
  const upper = raw.trim().toUpperCase();
  if (upper.startsWith('P') || upper.includes('PEREMPUAN') || upper.includes('WANITA')) {
    return 'P';
  }
  return 'L';
}

export function readRawExcelRows(buffer: ArrayBuffer): Array<Record<string, unknown>> {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const worksheet = workbook.Sheets[firstSheet];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });
}

export function parseStudentExcelRows(rawRows: Array<Record<string, unknown>>): ExcelParseResult<ImportedStudentRow> {
  const rows: ImportedStudentRow[] = [];
  let skippedCount = 0;
  const warnings: string[] = [];

  rawRows.forEach((raw, idx) => {
    const r = normalizeRowMap(raw);
    const nama = pickString(r, ['Nama_Siswa', 'Nama Siswa', 'Nama Lengkap', 'Nama']);
    const rawNisn = pickValue(r, ['NISN']);
    let nisn = rawNisn !== undefined ? String(rawNisn).replace(/\s+/g, '') : '';
    if (typeof rawNisn === 'number' && /^\d{9}$/.test(nisn)) {
      nisn = `0${nisn}`;
    }

    if (!nama || !nisn) {
      skippedCount += 1;
      if (warnings.length < 5) {
        warnings.push(`Baris ${idx + 2}: Nama atau NISN kosong dilewati.`);
      }
      return;
    }

    const nik = pickString(r, ['NIK']);
    const jenisKelamin = normalizeGender(pickString(r, ['L_P', 'L/P', 'JK', 'Jenis_Kelamin', 'Jenis Kelamin'], 'L'));
    const tempatLahir = pickString(r, ['Tempat_Lahir', 'Tempat Lahir'], 'Denpasar');
    const tanggalLahir = normalizeExcelDate(
      pickValue(r, ['Tanggal_Lahir', 'Tanggal Lahir', 'Tgl_Lahir', 'Tgl Lahir']),
      '2015-01-01'
    );
    const agama = pickString(r, ['Agama'], 'Hindu');
    const rombel = pickString(r, ['Rombel', 'Kelas_Rombel', 'Kelas'], '1A');
    const kelasRaw = pickString(r, ['Kelas', 'Tingkat'], '');
    const kelas = normalizeGradeLevel(kelasRaw, rombel);
    const alamat = pickString(r, ['Alamat', 'Alamat_Domisili', 'Alamat Domisili'], '');
    const namaWali = pickString(r, ['Nama_Wali', 'Nama Wali', 'Wali', 'Nama_Ortu'], '');
    const teleponWali = pickString(r, ['Telepon_Wali', 'Telepon Wali', 'HP', 'Telepon', 'No_HP'], '');
    const statusRaw = pickString(r, ['Status_Dapodik', 'Status_NISN', 'Status'], '');
    const nisnCheck = verifyNISN(nisn, tanggalLahir);
    const statusDapodik: Student['statusDapodik'] =
      statusRaw === 'Sinkron'
        ? 'Sinkron'
        : nisnCheck.valid
        ? 'Terverifikasi'
        : 'Perlu Verifikasi';

    rows.push({
      nama,
      nisn,
      nik,
      jenisKelamin,
      tempatLahir,
      tanggalLahir,
      agama,
      kelas,
      rombel,
      alamat,
      namaWali,
      teleponWali,
      statusDapodik,
    });
  });

  return { rows, skippedCount, warnings };
}

export function parseStaffExcelRows(rawRows: Array<Record<string, unknown>>): ExcelParseResult<ImportedStaffRow> {
  const rows: ImportedStaffRow[] = [];
  let skippedCount = 0;
  const warnings: string[] = [];

  rawRows.forEach((raw, idx) => {
    const r = normalizeRowMap(raw);
    const nama = pickString(r, ['Nama_Pegawai', 'Nama Pegawai', 'Nama Lengkap', 'Nama']);
    const jabatan = pickString(r, ['Jabatan', 'Tugas'], 'Guru Kelas');

    if (!nama) {
      skippedCount += 1;
      if (warnings.length < 5) {
        warnings.push(`Baris ${idx + 2}: Nama pegawai kosong dilewati.`);
      }
      return;
    }

    const statusRaw = pickString(r, ['Status', 'Status_Kepegawaian', 'Status Kepegawaian'], 'PNS').toUpperCase();
    const statusKepegawaian: StaffMember['statusKepegawaian'] =
      statusRaw === 'PPPK' || statusRaw === 'GTT' || statusRaw === 'PTT' ? statusRaw : 'PNS';

    const nipAtauNipppk = pickString(r, ['NIP_NIPPPK', 'NIP / NIPPPK', 'NIP', 'NIPPPK'], '-');
    const nik = pickString(r, ['NIK']);
    const nuptk = pickString(r, ['NUPTK']);
    const jenisKelamin = normalizeGender(pickString(r, ['L_P', 'L/P', 'JK', 'Jenis_Kelamin'], 'L'));
    const tempatLahir = pickString(r, ['Tempat_Lahir', 'Tempat Lahir'], 'Denpasar');
    const tanggalLahir = normalizeExcelDate(
      pickValue(r, ['Tanggal_Lahir', 'Tanggal Lahir', 'Tgl_Lahir']),
      '1985-01-01'
    );
    const pangkatGolongan = pickString(r, ['Pangkat_Golongan', 'Pangkat Golongan', 'Golongan', 'Pangkat'], '-');
    const tmtPengangkatan = normalizeExcelDate(
      pickValue(r, ['TMT_Pengangkatan', 'TMT']),
      '2020-01-01'
    );
    const alamat = pickString(r, ['Alamat', 'Alamat_Domisili']);
    const email = pickString(r, ['Email', 'Pos_el']);
    const telepon = pickString(r, ['Telepon', 'HP', 'No_HP']);
    const pendidikanTerakhir = pickString(r, ['Pendidikan_Terakhir', 'Pendidikan'], 'S1');

    rows.push({
      nama,
      statusKepegawaian,
      nipAtauNipppk,
      nik,
      nuptk,
      jenisKelamin,
      tempatLahir,
      tanggalLahir,
      jabatan,
      pangkatGolongan,
      tmtPengangkatan,
      alamat,
      email,
      telepon,
      pendidikanTerakhir,
    });
  });

  return { rows, skippedCount, warnings };
}

export function parseInventoryExcelRows(rawRows: Array<Record<string, unknown>>): ExcelParseResult<ImportedInventoryRow> {
  const rows: ImportedInventoryRow[] = [];
  let skippedCount = 0;
  const warnings: string[] = [];

  const validCategories: InventoryItem['kategori'][] = [
    'TIK & Komputer',
    'Mebelair',
    'Laboratorium',
    'Perpustakaan',
    'Sarpras Lainnya',
  ];
  const validConditions: InventoryItem['kondisi'][] = ['Baik', 'Rusak Ringan', 'Rusak Berat'];
  const validSources: InventoryItem['sumberDana'][] = ['BOS', 'APBD', 'Komite', 'Hibah'];

  rawRows.forEach((raw, idx) => {
    const r = normalizeRowMap(raw);
    const kodeBarang = pickString(r, ['Kode_Barang', 'Kode Barang', 'Kode_BMD', 'Kode']);
    const namaBarang = pickString(r, ['Nama_Barang', 'Nama Barang', 'Nama_Aset', 'Nama']);

    if (!kodeBarang || !namaBarang) {
      skippedCount += 1;
      if (warnings.length < 5) {
        warnings.push(`Baris ${idx + 2}: Kode barang atau nama barang kosong dilewati.`);
      }
      return;
    }

    const catRaw = pickString(r, ['Kategori'], 'Sarpras Lainnya');
    const kategori = validCategories.find((c) => c.toLowerCase() === catRaw.toLowerCase()) || 'Sarpras Lainnya';
    const condRaw = pickString(r, ['Kondisi'], 'Baik');
    const kondisi = validConditions.find((c) => c.toLowerCase() === condRaw.toLowerCase()) || 'Baik';
    const srcRaw = pickString(r, ['Sumber_Dana', 'Sumber Dana', 'Sumber'], 'BOS');
    const sumberDana = validSources.find((s) => s.toLowerCase() === srcRaw.toLowerCase()) || 'BOS';

    rows.push({
      kodeBarang,
      namaBarang,
      kategori,
      jumlah: Math.max(1, Math.round(parseNumericValue(pickValue(r, ['Jumlah', 'Qty']), 1))),
      satuan: pickString(r, ['Satuan'], 'Unit'),
      kondisi,
      lokasiRuang: pickString(r, ['Lokasi_Ruang', 'Lokasi Ruang', 'Ruang', 'Lokasi'], 'Ruang Kelas'),
      sumberDana,
      nilaiPerolehan: Math.max(0, Math.round(parseNumericValue(pickValue(r, ['Nilai_Perolehan_IDR', 'Nilai_Perolehan', 'Nilai Perolehan', 'Nilai_Aset', 'Harga']), 0))),
      tanggalPerolehan: normalizeExcelDate(
        pickValue(r, ['Tanggal_Perolehan', 'Tanggal Perolehan', 'Tanggal']),
        new Date().toISOString().slice(0, 10)
      ),
    });
  });

  return { rows, skippedCount, warnings };
}

export function parseFinanceExcelRows(rawRows: Array<Record<string, unknown>>): ExcelParseResult<ImportedFinanceRow> {
  const rows: ImportedFinanceRow[] = [];
  let skippedCount = 0;
  const warnings: string[] = [];

  const validSources: FinanceEntry['sumberDana'][] = [
    'BOS Reguler',
    'BOS Kinerja',
    'APBD',
    'Komite Sekolah',
  ];

  rawRows.forEach((raw, idx) => {
    const r = normalizeRowMap(raw);
    const uraian = pickString(r, ['Uraian', 'Uraian_Transaksi', 'Keterangan']);
    const jumlah = Math.round(parseNumericValue(pickValue(r, ['Nominal_IDR', 'Nominal', 'Jumlah', 'Nilai']), -1));

    if (!uraian || jumlah < 0) {
      skippedCount += 1;
      if (warnings.length < 5) {
        warnings.push(`Baris ${idx + 2}: Uraian kosong atau nominal tidak valid dilewati.`);
      }
      return;
    }

    const jenisRaw = pickString(r, ['Jenis', 'Jenis_Transaksi'], 'Pengeluaran').toLowerCase();
    const jenis: FinanceEntry['jenis'] =
      jenisRaw.includes('penerimaan') || jenisRaw.includes('terima') || jenisRaw.includes('masuk')
        ? 'Penerimaan'
        : 'Pengeluaran';

    const srcRaw = pickString(r, ['Sumber_Dana', 'Sumber Dana', 'Sumber'], 'BOS Reguler');
    const sumberDana = validSources.find((s) => s.toLowerCase() === srcRaw.toLowerCase()) || 'BOS Reguler';

    rows.push({
      tanggal: normalizeExcelDate(pickValue(r, ['Tanggal', 'Tgl']), new Date().toISOString().slice(0, 10)),
      kodeRekening: pickString(r, ['Kode_Rekening', 'Kode Rekening', 'Rekening'], '5.1.2.01'),
      uraian,
      jenis,
      sumberDana,
      jumlah,
      penanggungJawab: pickString(r, ['Penanggung_Jawab', 'Penanggung Jawab', 'PJ'], 'Bendahara Sekolah'),
      nomorBukti: pickString(r, ['Nomor_Bukti', 'Nomor Bukti', 'No_Bukti', 'Bukti'], `IMP-${Date.now().toString().slice(-4)}-${idx + 1}`),
    });
  });

  return { rows, skippedCount, warnings };
}
