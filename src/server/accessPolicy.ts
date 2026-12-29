import type {
  ChangeRequestDiffItem,
  ChangeRequestType,
  SchoolDatabaseSnapshot,
  UserRole,
} from '../types/school.ts';

/**
 * Masks sensitive personal identifiers (NIK, NUPTK, etc.) for non-admin roles
 * so collaborative users can work with up-to-date records without exposing raw PII.
 */
export function maskSensitiveIdentifier(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-') return trimmed;
  if (trimmed.includes('•')) return trimmed;
  if (trimmed.length <= 6) {
    return '•'.repeat(trimmed.length);
  }
  const head = trimmed.slice(0, 4);
  const tail = trimmed.slice(-3);
  return `${head}${'•'.repeat(Math.max(4, trimmed.length - 7))}${tail}`;
}

/**
 * Returns true if the requested action must go through Admin / Kepala Sekolah approval
 * before changing or deleting live school data.
 */
export function shouldRequireAdminApproval(
  role: UserRole,
  _actionType: ChangeRequestType
): boolean {
  return role !== 'admin';
}

export function buildDiffSummary(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  labels: Record<string, string>
): ChangeRequestDiffItem[] {
  const diffs: ChangeRequestDiffItem[] = [];
  for (const [field, label] of Object.entries(labels)) {
    if (!(field in after)) continue;
    const prevVal = String(before[field] ?? '').trim();
    const nextVal = String(after[field] ?? '').trim();
    if (prevVal === nextVal) continue;
    diffs.push({
      field,
      label,
      before: prevVal.length > 90 ? `${prevVal.slice(0, 87)}...` : prevVal || '(kosong)',
      after: nextVal.length > 90 ? `${nextVal.slice(0, 87)}...` : nextVal || '(kosong)',
    });
  }
  return diffs;
}

export const SCHOOL_DIFF_LABELS: Record<string, string> = {
  namaSekolah: 'Nama Sekolah',
  npsn: 'NPSN',
  kodeSuratSekolah: 'Kode Surat',
  nomorUrutSuratTerakhir: 'Nomor Urut Surat Terakhir',
  nomorSuratTerakhir: 'Nomor Surat Terakhir Sekolah',
  instansiInduk: 'Instansi Induk',
  dinasPendidikan: 'Dinas Pendidikan',
  alamat: 'Alamat',
  kecamatan: 'Kecamatan',
  kabupatenKota: 'Kabupaten/Kota',
  provinsi: 'Provinsi',
  kodePos: 'Kode Pos',
  telepon: 'Telepon',
  email: 'Email Sekolah',
  website: 'Website',
  faksimile: 'Faksimile',
  kepalaSekolah: 'Kepala Sekolah',
  nipKepalaSekolah: 'NIP Kepala Sekolah',
  showAksaraBali: 'Tampilkan Aksara Bali',
  logoDinasUrl: 'Lambang Dinas Pendidikan',
  logoUrl: 'Lambang Sekolah',
};

/**
 * Produces a role-appropriate snapshot:
 * - All authenticated school members (admin, operator, bendahara, guru) can view up-to-date
 *   shared records across school modules so collaboration stays synchronized.
 * - Sensitive personal identifiers (NIK, NUPTK, confidential notes) are masked for non-admins.
 * - Admin-only security panels (users, full audit logs, weekly reports, all change requests)
 *   are strictly filtered on the server.
 */
export function sanitizeSnapshotForRole(
  snapshot: SchoolDatabaseSnapshot,
  role: UserRole,
  email: string
): SchoolDatabaseSnapshot {
  const changeRequests = Array.isArray(snapshot.changeRequests) ? snapshot.changeRequests : [];

  if (role === 'admin') {
    return {
      ...snapshot,
      changeRequests,
    };
  }

  const normalizedEmail = email.trim().toLowerCase();

  return {
    school: snapshot.school,
    students: snapshot.students.map((st) => ({
      ...st,
      nik: maskSensitiveIdentifier(st.nik),
      encryptedPayloadNote: st.encryptedPayloadNote ? 'Dilindungi Admin' : undefined,
    })),
    staff: snapshot.staff.map((sf) => ({
      ...sf,
      nik: maskSensitiveIdentifier(sf.nik),
      nuptk: sf.nuptk ? maskSensitiveIdentifier(sf.nuptk) : sf.nuptk,
    })),
    letters: snapshot.letters,
    inventory: snapshot.inventory,
    finance: snapshot.finance,
    users: [],
    auditLogs: snapshot.auditLogs.filter(
      (l) => l.userEmail.trim().toLowerCase() === normalizedEmail
    ),
    weeklyReports: [],
    changeRequests: changeRequests.filter(
      (r) => r.requestedByEmail.trim().toLowerCase() === normalizedEmail
    ),
  };
}
