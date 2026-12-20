import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  normalizeExcelDate,
  parseFinanceExcelRows,
  parseInventoryExcelRows,
  parseStaffExcelRows,
  parseStudentExcelRows,
  readRawExcelRows,
} from './importEngine.ts';

describe('Excel Import Parser & Normalizer', () => {
  it('parses exported-style student workbooks and normalizes dates, numeric NISN leading zero, and grade level', () => {
    const ws = XLSX.utils.json_to_sheet([
      {
        Nama_Siswa: 'Ni Putu Ayu Lestari',
        NISN: 154829109, // 9 digits as number -> Excel stripped leading 0
        NIK: '5171015003160002',
        L_P: 'P',
        Tanggal_Lahir: '10/03/2016',
        Rombel: '4A',
        Alamat: 'Jl. Hayam Wuruk, Denpasar',
      },
      {
        Nama_Siswa: '', // Invalid missing name
        NISN: '',
      },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Siswa');
    const arrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const raw = readRawExcelRows(arrayBuffer);
    const parsed = parseStudentExcelRows(raw);

    expect(parsed.rows).toHaveLength(1);
    expect(parsed.skippedCount).toBe(1);
    expect(parsed.rows[0].nisn).toBe('0154829109');
    expect(parsed.rows[0].jenisKelamin).toBe('P');
    expect(parsed.rows[0].tanggalLahir).toBe('2016-03-10');
    expect(parsed.rows[0].kelas).toBe('4');
  });

  it('parses staff, inventory, and finance Excel rows accurately', () => {
    const staffParsed = parseStaffExcelRows([
      {
        'Nama Pegawai': 'I Made Yoga, S.Pd.',
        Status: 'PPPK',
        'NIP / NIPPPK': '199104122023211004',
        Jabatan: 'Guru PJOK',
      },
    ]);
    expect(staffParsed.rows[0].statusKepegawaian).toBe('PPPK');
    expect(staffParsed.rows[0].nipAtauNipppk).toBe('199104122023211004');

    const invParsed = parseInventoryExcelRows([
      {
        Kode_Barang: '3.10.01.02.011',
        Nama_Barang: 'Proyektor LCD Kelas',
        Kategori: 'TIK & Komputer',
        Jumlah: 2,
        Kondisi: 'Baik',
        Nilai_Perolehan_IDR: 'Rp 12.500.000',
      },
    ]);
    expect(invParsed.rows[0].jumlah).toBe(2);
    expect(invParsed.rows[0].nilaiPerolehan).toBe(12500000);

    const finParsed = parseFinanceExcelRows([
      {
        Tanggal: '2026-12-10',
        Nomor_Bukti: 'BKU-2026-099',
        Jenis: 'Penerimaan',
        Sumber_Dana: 'BOS Reguler',
        Uraian: 'Pencairan Dana BOS Tahap II',
        Nominal_IDR: 45000000,
      },
    ]);
    expect(finParsed.rows[0].jenis).toBe('Penerimaan');
    expect(finParsed.rows[0].jumlah).toBe(45000000);
    expect(normalizeExcelDate(45000)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
