import { describe, expect, it } from 'vitest';
import type { Student } from '../types/school';
import {
  buildStudentSummaryReport,
  detectStudentRegion,
  extractTargetRegionKeyword,
  getDefaultAgeBrackets,
  normalizeGradeLevel,
} from './studentSummary.ts';

function makeStudent(overrides: Partial<Student>): Student {
  return {
    id: 'st-1',
    nama: 'I Putu Arya',
    nisn: '0154829101',
    nik: '5171011405150001',
    jenisKelamin: 'L',
    tempatLahir: 'Denpasar',
    tanggalLahir: '2015-05-14',
    agama: 'Hindu',
    kelas: '5',
    rombel: '5A',
    alamat: 'Jl. Puputan Renon, Denpasar',
    namaWali: 'I Wayan Arya',
    teleponWali: '081234567890',
    statusDapodik: 'Terverifikasi',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Student Summary by Tingkat, Kelas/Rombel, Age & KK Region', () => {
  const refDate = new Date('2026-12-18T00:00:00.000Z');

  it('normalizes grade levels across numeric and Roman numeral formats', () => {
    expect(normalizeGradeLevel('5', '5A')).toBe('5');
    expect(normalizeGradeLevel('', 'VII-B')).toBe('7');
    expect(normalizeGradeLevel('X IPA 1', 'X IPA 1')).toBe('10');
    expect(extractTargetRegionKeyword('Kota Denpasar')).toBe('Denpasar');
  });

  it('detects KK Denpasar (NIK 5171) vs Luar Denpasar accurately even when address varies', () => {
    const kkDenpasar = makeStudent({
      nik: '5171021208160002',
      alamat: 'Jl. Raya Sesetan',
    });
    const kkBadung = makeStudent({
      nik: '5103051208160001',
      alamat: 'Jl. Tukad Yeh Aya, Denpasar Selatan',
    });
    const kkSurabaya = makeStudent({
      nik: '3578011208160003',
      alamat: 'Denpasar Timur',
    });

    const r1 = detectStudentRegion(kkDenpasar, 'Denpasar', 'nik_dan_alamat');
    const r2 = detectStudentRegion(kkBadung, 'Denpasar', 'nik_dan_alamat');
    const r3 = detectStudentRegion(kkSurabaya, 'Denpasar', 'nik_dan_alamat');
    const r2DomisiliOnly = detectStudentRegion(kkBadung, 'Denpasar', 'alamat_saja');

    expect(r1.isTargetRegion).toBe(true);
    expect(r1.label).toContain('KK Denpasar');
    expect(r2.isTargetRegion).toBe(false);
    expect(r2.label).toContain('Kabupaten Badung');
    expect(r3.isTargetRegion).toBe(false);
    expect(r2DomisiliOnly.isTargetRegion).toBe(true);
  });

  it('aggregates age brackets, custom age range, gender, and KK Denpasar per tingkat SD and per rombel', () => {
    const students: Student[] = [
      makeStudent({
        id: 's1',
        nama: 'Siswa 1A',
        kelas: '1',
        rombel: '1A',
        tanggalLahir: '2019-06-10', // 7 yrs
        jenisKelamin: 'L',
        nik: '5171011006190001', // KK Denpasar
        agama: 'Hindu',
      }),
      makeStudent({
        id: 's2',
        nama: 'Siswa 1B',
        kelas: '1',
        rombel: '1B',
        tanggalLahir: '2020-02-15', // 6 yrs
        jenisKelamin: 'P',
        nik: '5103015502200001', // Badung (Luar Denpasar)
        agama: 'Islam',
      }),
      makeStudent({
        id: 's3',
        nama: 'Siswa 5A',
        kelas: '5',
        rombel: '5A',
        tanggalLahir: '2015-05-14', // 11 yrs
        jenisKelamin: 'L',
        nik: '5171011405150002', // KK Denpasar
        agama: 'Hindu',
      }),
    ];

    const reportTingkat = buildStudentSummaryReport(students, {
      jenjang: 'SD',
      groupBy: 'tingkat',
      dimension: 'rentang_umur',
      targetRegionKeyword: 'Denpasar',
      regionSourceMode: 'nik_dan_alamat',
      customAgeMin: 7,
      customAgeMax: 11,
      referenceDate: refDate,
    });

    // Standard SD grades 1..6 are all present
    expect(reportTingkat.rows).toHaveLength(6);
    const kelas1 = reportTingkat.rows.find((r) => r.key === '1')!;
    expect(kelas1.total).toBe(2);
    expect(kelas1.lakiLaki).toBe(1);
    expect(kelas1.perempuan).toBe(1);
    expect(kelas1.umurMin).toBe(6);
    expect(kelas1.umurMax).toBe(7);
    expect(kelas1.umurBrackets.u_lt_7).toBe(1);
    expect(kelas1.umurBrackets.u_7_9).toBe(1);
    expect(kelas1.targetRegionCount).toBe(1);
    expect(kelas1.outsideRegionCount).toBe(1);
    expect(kelas1.customAgeMatchCount).toBe(1); // 7 yrs matches [7..11]

    expect(reportTingkat.totals.total).toBe(3);
    expect(reportTingkat.totals.targetRegionCount).toBe(2);
    expect(reportTingkat.totals.outsideRegionCount).toBe(1);
    expect(reportTingkat.totals.customAgeMatchCount).toBe(2); // 7 & 11 yrs

    const reportRombel = buildStudentSummaryReport(students, {
      jenjang: 'SD',
      groupBy: 'rombel',
      dimension: 'wilayah_kk',
      targetRegionKeyword: 'Denpasar',
      regionSourceMode: 'nik_dan_alamat',
      referenceDate: refDate,
    });
    expect(reportRombel.rows.map((r) => r.key)).toEqual(['1A', '1B', '5A']);
    expect(getDefaultAgeBrackets('SMP')).toHaveLength(3);
    expect(getDefaultAgeBrackets('SMA')).toHaveLength(3);
  });
});
