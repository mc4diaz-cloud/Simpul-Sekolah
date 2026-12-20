import { describe, it, expect } from 'vitest';
import {
  BOS_ALLOWED_COMPONENTS,
  BOS_PROHIBITIONS,
  evaluateBosExpense,
  analyzeBosBudgetAllocation,
} from './bosCompliance';
import type { FinanceEntry } from '../types/school';

describe('BOS/BOSP Compliance Engine (Permendikdasmen 8/2025)', () => {
  it('contains all 12 official allowed BOS components and statutory prohibitions', () => {
    expect(BOS_ALLOWED_COMPONENTS).toHaveLength(12);
    expect(BOS_PROHIBITIONS.length).toBeGreaterThanOrEqual(8);
  });

  it('approves library book purchases and marks minimum 10% allocation guidance', () => {
    const res = evaluateBosExpense({
      uraian: 'Pembelian buku teks Kurikulum Merdeka dan pojok baca perpustakaan',
      jumlah: 15_000_000,
    });
    expect(res.status).toBe('BOLEH');
    expect(res.categoryBucket).toBe('buku');
    expect(res.batasPorsi).toContain('10%');
  });

  it('approves utility, ATK, assessment, and light maintenance expenses', () => {
    expect(
      evaluateBosExpense({ uraian: 'Pembayaran tagihan listrik PLN, air PDAM, dan internet sekolah' }).status
    ).toBe('BOLEH');
    expect(
      evaluateBosExpense({ uraian: 'Pembelian kertas HVS, tinta printer, dan ATK ujian sekolah' }).status
    ).toBe('BOLEH');
    expect(
      evaluateBosExpense({ uraian: 'Pengecatan dinding ruang kelas dan perbaikan genteng rusak ringan' }).status
    ).toBe('BOLEH');
  });

  it('blocks prohibited expenses: ASN/PPPK honor, heavy renovation, commercial finance software, and personal needs', () => {
    expect(
      evaluateBosExpense({ uraian: 'Pembayaran honor tambahan guru PNS dan PPPK semester ganjil' }).status
    ).toBe('DILARANG');
    expect(
      evaluateBosExpense({ uraian: 'Rehab berat atap kelas roboh dan bangun gedung baru 2 lantai' }).status
    ).toBe('DILARANG');
    expect(
      evaluateBosExpense({ uraian: 'Pembelian software pelaporan keuangan BOS berbayar pihak ketiga' }).status
    ).toBe('DILARANG');
    expect(
      evaluateBosExpense({ uraian: 'Pembelian seragam pribadi guru dan wisata rekreasi akhir tahun' }).status
    ).toBe('DILARANG');
    expect(
      evaluateBosExpense({ uraian: 'Transfer dana BOS ke rekening pribadi untuk pinjaman sementara' }).status
    ).toBe('DILARANG');
  });

  it('flags Non-ASN honorarium and ambiguous building repair as PERLU_CEK with exact limits', () => {
    const honorRes = evaluateBosExpense({
      uraian: 'Honor guru GTT Non-ASN bulan November',
      jumlah: 12_000_000,
      totalPaguTahunan: 100_000_000,
    });
    expect(honorRes.status).toBe('PERLU_CEK');
    expect(honorRes.categoryBucket).toBe('honor');
    expect(honorRes.batasPorsi).toContain('20%');

    const repairRes = evaluateBosExpense({
      uraian: 'Renovasi ruang kelas VIII',
    });
    expect(repairRes.status).toBe('PERLU_CEK');
    expect(repairRes.categoryBucket).toBe('pemeliharaan');
  });

  it('analyzes BOS budget allocation percentages against 10% book minimum and 20% honor/maintenance caps', () => {
    const sampleLedger: FinanceEntry[] = [
      {
        id: 'f1',
        tanggal: '2026-03-10',
        kodeRekening: '5.2.5.01',
        uraian: 'Pembelian buku teks pelajaran dan pojok baca perpustakaan',
        jenis: 'Pengeluaran',
        sumberDana: 'BOS Reguler',
        jumlah: 12_000_000,
        penanggungJawab: 'Kepala Sekolah',
        nomorBukti: 'BKK-001',
        status: 'Terverifikasi',
        createdAt: '2026-03-10',
        updatedAt: '2026-03-10',
      },
      {
        id: 'f2',
        tanggal: '2026-04-02',
        kodeRekening: '5.1.2.02',
        uraian: 'Honor guru GTT Non-ASN triwulan 1',
        jenis: 'Pengeluaran',
        sumberDana: 'BOS Reguler',
        jumlah: 25_000_000,
        penanggungJawab: 'Kepala Sekolah',
        nomorBukti: 'BKK-002',
        status: 'Terverifikasi',
        createdAt: '2026-04-02',
        updatedAt: '2026-04-02',
      },
      {
        id: 'f3',
        tanggal: '2026-05-01',
        kodeRekening: '5.1.2.03',
        uraian: 'Rehab berat atap kelas dan bangun gedung baru',
        jenis: 'Pengeluaran',
        sumberDana: 'BOS Reguler',
        jumlah: 10_000_000,
        penanggungJawab: 'Kepala Sekolah',
        nomorBukti: 'BKK-003',
        status: 'Menunggu Audit',
        createdAt: '2026-05-01',
        updatedAt: '2026-05-01',
      },
    ];

    const summary = analyzeBosBudgetAllocation(sampleLedger, 100_000_000);
    expect(summary.totalRealisasiBos).toBe(47_000_000);
    expect(summary.bukuPersen).toBe(12);
    expect(summary.bukuMemenuhiMinimal10).toBe(true);
    expect(summary.honorPersen).toBe(25);
    expect(summary.honorMelebihi20).toBe(true);
    expect(summary.flaggedProhibitedCount).toBe(1);
    expect(summary.evaluationsById['f3'].status).toBe('DILARANG');
  });
});
