import { describe, expect, it } from 'vitest';
import {
  buildDiffSummary,
  maskSensitiveIdentifier,
  sanitizeSnapshotForRole,
  SCHOOL_DIFF_LABELS,
  shouldRequireAdminApproval,
} from './accessPolicy';
import { createEmptyDatabaseSnapshot } from './defaultVaultState';

describe('Collaborative Access Policy & Approval Gate', () => {
  it('masks sensitive identifiers for non-admin roles', () => {
    expect(maskSensitiveIdentifier('5171012345670001')).toBe('5171•••••••••001');
    expect(maskSensitiveIdentifier('12345')).toBe('•••••');
    expect(maskSensitiveIdentifier('-')).toBe('-');
    expect(maskSensitiveIdentifier('')).toBe('');
  });

  it('requires admin approval for sensitive actions when caller is not admin', () => {
    expect(shouldRequireAdminApproval('admin', 'DELETE_STUDENT')).toBe(false);
    expect(shouldRequireAdminApproval('admin', 'UPDATE_SCHOOL')).toBe(false);
    expect(shouldRequireAdminApproval('guru', 'DELETE_STUDENT')).toBe(true);
    expect(shouldRequireAdminApproval('operator', 'DELETE_STAFF')).toBe(true);
    expect(shouldRequireAdminApproval('bendahara', 'UPDATE_SCHOOL')).toBe(true);
    expect(shouldRequireAdminApproval('operator', 'SENSITIVE_ACCESS')).toBe(true);
  });

  it('shares up-to-date school records with all roles while masking PII and scoping admin-only records', () => {
    const base = createEmptyDatabaseSnapshot();
    base.students = [
      {
        id: 'stu-1',
        nama: 'Ni Putu Sari',
        nisn: '0123456789',
        nik: '5171012345670001',
        jenisKelamin: 'P',
        tempatLahir: 'Denpasar',
        tanggalLahir: '2015-05-01',
        agama: 'Hindu',
        kelas: '5',
        rombel: '5A',
        alamat: 'Renon',
        namaWali: 'Wayan',
        teleponWali: '08123456789',
        statusDapodik: 'Terverifikasi',
        encryptedPayloadNote: 'Catatan rahasia',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    base.finance = [
      {
        id: 'fin-1',
        tanggal: '2026-12-01',
        kodeRekening: '5.1.2.01',
        uraian: 'ATK Sekolah',
        jenis: 'Pengeluaran',
        sumberDana: 'BOS Reguler',
        jumlah: 500000,
        penanggungJawab: 'Bendahara',
        nomorBukti: 'BKT-01',
        status: 'Terverifikasi',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    base.changeRequests = [
      {
        id: 'cr-guru',
        actionType: 'DELETE_STUDENT',
        module: 'Data Siswa',
        targetId: 'stu-1',
        targetLabel: 'Ni Putu Sari',
        summary: 'Hapus siswa pindah',
        diff: [],
        requestedById: 'u-guru',
        requestedByEmail: 'guru@sekolah.id',
        requestedByName: 'Guru',
        requestedByRole: 'guru',
        requestedAt: '2026-12-01T00:00:00Z',
        status: 'Menunggu',
      },
      {
        id: 'cr-other',
        actionType: 'UPDATE_SCHOOL',
        module: 'Data Sekolah',
        targetId: 'primary',
        targetLabel: 'SDN 1',
        summary: 'Ubah alamat',
        diff: [],
        requestedById: 'u-op',
        requestedByEmail: 'operator@sekolah.id',
        requestedByName: 'Operator',
        requestedByRole: 'operator',
        requestedAt: '2026-12-01T00:00:00Z',
        status: 'Menunggu',
      },
    ];

    const guruView = sanitizeSnapshotForRole(base, 'guru', 'guru@sekolah.id');
    expect(guruView.students).toHaveLength(1);
    expect(guruView.students[0].nik).toContain('•');
    expect(guruView.students[0].encryptedPayloadNote).toBe('Dilindungi Admin');
    expect(guruView.finance).toHaveLength(1);
    expect(guruView.users).toHaveLength(0);
    expect(guruView.weeklyReports).toHaveLength(0);
    expect(guruView.changeRequests.map((r) => r.id)).toEqual(['cr-guru']);

    const adminView = sanitizeSnapshotForRole(base, 'admin', 'mc4diaz@gmail.com');
    expect(adminView.students[0].nik).toBe('5171012345670001');
    expect(adminView.users.length).toBeGreaterThan(0);
    expect(adminView.changeRequests).toHaveLength(2);
  });

  it('builds readable diff summaries for school profile updates', () => {
    const diffs = buildDiffSummary(
      { namaSekolah: 'SDN 1 Renon', alamat: 'Jl. Lama', telepon: '0361-1' },
      { namaSekolah: 'SDN 1 Renon', alamat: 'Jl. Baru', telepon: '0361-2' },
      SCHOOL_DIFF_LABELS
    );
    expect(diffs).toHaveLength(2);
    expect(diffs[0]).toMatchObject({ field: 'alamat', before: 'Jl. Lama', after: 'Jl. Baru' });
    expect(diffs[1]).toMatchObject({ field: 'telepon', before: '0361-1', after: '0361-2' });
  });
});
