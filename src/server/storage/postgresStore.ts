import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import type {
  SchoolDatabaseSnapshot,
  SchoolProfile,
  Student,
  StaffMember,
  OfficialLetter,
  InventoryItem,
  FinanceEntry,
  UserAccount,
  AuditLogEntry,
  WeeklyReportRecord,
  ChangeRequest,
  ChangeRequestDiffItem,
  ChangeRequestStatus,
  ChangeRequestType,
  UserRole,
} from '../../types/school.ts';
import { createEmptyDatabaseSnapshot } from '../defaultVaultState.ts';
import {
  type EncryptedEnvelope,
  encryptVaultPayload,
  decryptVaultPayload,
  deriveSchoolVaultKey,
  getServerVaultKey,
} from './cryptoVault.ts';
import {
  DEFAULT_SCHOOL_ID,
  normalizeSchoolId,
  toScopedRowId,
  fromScopedRowId,
} from '../tenant.ts';

export interface RlsContext {
  userId: string;
  role: UserRole | 'system';
  email: string;
  schoolId?: string;
}

export const SYSTEM_RLS_CONTEXT: RlsContext = {
  userId: 'system',
  role: 'system',
  email: 'system@simpul.local',
  schoolId: DEFAULT_SCHOOL_ID,
};

export interface RelationalVaultState extends SchoolDatabaseSnapshot {
  adminCredentialsHash?: string;
  userPasswords: Record<string, string>;
  lastWeeklyReportAt?: string;
}

let pool: Pool | null = null;
let schemaInitialized = false;

const ENC_FIELD_PREFIX = 'ENC:';

export function getPostgresConnectionUrl(): string | undefined {
  return (
    process.env.DATABASE_URL_POOLED ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL ||
    undefined
  );
}

export function isPostgresConfigured(): boolean {
  const url = getPostgresConnectionUrl();
  return Boolean(url && /^postgres(ql)?:\/\//i.test(url));
}

function shouldUseSsl(connectionString: string): boolean | { rejectUnauthorized: boolean } {
  if (/localhost|127\.0\.0\.1/i.test(connectionString) && !/sslmode=require/i.test(connectionString)) {
    return false;
  }
  return { rejectUnauthorized: true };
}

export function getPostgresPool(): Pool | null {
  if (!isPostgresConfigured()) return null;
  if (!pool) {
    const connectionString = getPostgresConnectionUrl()!;
    pool = new Pool({
      connectionString,
      ssl: shouldUseSsl(connectionString),
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return pool;
}

/**
 * Encrypts an individual sensitive column value (e.g. NIK, NUPTK, confidential note)
 * using AES-256-GCM before storing in PostgreSQL.
 */
export function encryptSensitiveField(
  plaintext: string | undefined | null,
  key: Buffer = getServerVaultKey()
): string | null {
  if (!plaintext) return null;
  const trimmed = plaintext.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(ENC_FIELD_PREFIX)) return trimmed;
  const envelope = encryptVaultPayload({ v: trimmed }, key);
  return `${ENC_FIELD_PREFIX}${envelope.iv}.${envelope.tag}.${envelope.ciphertext}`;
}

/**
 * Decrypts a field encrypted with encryptSensitiveField().
 * Returns empty string if tampered or unreadable; passes through legacy plaintext if unprefixed.
 */
export function decryptSensitiveField(
  stored: string | undefined | null,
  key: Buffer = getServerVaultKey()
): string {
  if (!stored) return '';
  if (!stored.startsWith(ENC_FIELD_PREFIX)) return stored;
  const body = stored.slice(ENC_FIELD_PREFIX.length);
  const [iv, tag, ciphertext] = body.split('.');
  if (!iv || !tag || !ciphertext) return '';
  try {
    const parsed = decryptVaultPayload<{ v: string }>(
      {
        alg: 'AES-256-GCM',
        iv,
        tag,
        ciphertext,
        updatedAt: '',
      },
      key
    );
    return typeof parsed?.v === 'string' ? parsed.v : '';
  } catch {
    return '';
  }
}

/**
 * Executes a callback inside a PostgreSQL transaction with parameterized
 * transaction-local RLS session variables (app.user_id, app.user_role, app.user_email).
 * Uses set_config(..., true) so parameters are never string-interpolated into SQL.
 */
export async function withRlsTransaction<T>(
  ctx: RlsContext,
  fn: (client: PoolClient) => Promise<T>,
  customClient?: PoolClient
): Promise<T> {
  const client = customClient || (await getPostgresPool()?.connect());
  if (!client) {
    throw new Error('Prisma Postgres belum dikonfigurasi.');
  }

  const shouldRelease = !customClient;
  const schoolId = normalizeSchoolId(ctx.schoolId);
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.user_id', $1, true)`, [ctx.userId || '']);
    await client.query(`SELECT set_config('app.user_role', $1, true)`, [ctx.role || 'anonymous']);
    await client.query(`SELECT set_config('app.user_email', $1, true)`, [
      (ctx.email || '').toLowerCase(),
    ]);
    await client.query(`SELECT set_config('app.school_id', $1, true)`, [schoolId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    if (shouldRelease) {
      client.release();
    }
  }
}

export async function initPostgresSchema(): Promise<boolean> {
  if (schemaInitialized) return true;
  const activePool = getPostgresPool();
  if (!activePool) return false;

  const schemaPath = path.resolve(process.cwd(), 'prisma', 'schema.sql');
  if (!fs.existsSync(schemaPath)) return false;

  try {
    const ddl = fs.readFileSync(schemaPath, 'utf8');
    await activePool.query(ddl);
    schemaInitialized = true;
    return true;
  } catch (err) {
    // On least-privilege production roles (where schema is already provisioned manually),
    // verify the core table is accessible before continuing.
    try {
      await activePool.query('SELECT 1 FROM public.app_users LIMIT 1');
      schemaInitialized = true;
      return true;
    } catch {
      console.error('Prisma Postgres schema init error:', err);
      return false;
    }
  }
}

function mapSchoolRow(row: Record<string, unknown>, fallback: SchoolProfile): SchoolProfile {
  return {
    npsn: String(row.npsn ?? fallback.npsn),
    namaSekolah: String(row.nama_sekolah ?? fallback.namaSekolah),
    jenjang: (row.jenjang as SchoolProfile['jenjang']) || fallback.jenjang,
    status: (row.status as SchoolProfile['status']) || fallback.status,
    akreditasi: (row.akreditasi as SchoolProfile['akreditasi']) || fallback.akreditasi,
    kodeSuratSekolah: String(row.kode_surat_sekolah ?? fallback.kodeSuratSekolah),
    nomorUrutSuratTerakhir: Math.max(
      0,
      Number(row.nomor_urut_surat_terakhir ?? fallback.nomorUrutSuratTerakhir ?? 0) || 0
    ),
    nomorSuratTerakhir:
      row.nomor_surat_terakhir !== undefined && row.nomor_surat_terakhir !== null
        ? String(row.nomor_surat_terakhir)
        : fallback.nomorSuratTerakhir || '',
    instansiInduk: String(row.instansi_induk ?? fallback.instansiInduk),
    dinasPendidikan: String(row.dinas_pendidikan ?? fallback.dinasPendidikan),
    aksaraBaliInstansi: String(row.aksara_bali_instansi ?? fallback.aksaraBaliInstansi),
    aksaraBaliDinas: String(row.aksara_bali_dinas ?? fallback.aksaraBaliDinas),
    aksaraBaliSekolah: String(row.aksara_bali_sekolah ?? fallback.aksaraBaliSekolah),
    alamat: String(row.alamat ?? fallback.alamat),
    kelurahan: String(row.kelurahan ?? ''),
    kecamatan: String(row.kecamatan ?? ''),
    kabupatenKota: String(row.kabupaten_kota ?? ''),
    provinsi: String(row.provinsi ?? ''),
    kodePos: String(row.kode_pos ?? ''),
    telepon: String(row.telepon ?? ''),
    email: String(row.email ?? ''),
    website: String(row.website ?? ''),
    kepalaSekolah: String(row.kepala_sekolah ?? fallback.kepalaSekolah),
    nipKepalaSekolah: String(row.nip_kepala_sekolah ?? fallback.nipKepalaSekolah),
    logoUrl: String(row.logo_url ?? fallback.logoUrl),
    logoDinasUrl: row.logo_dinas_url ? String(row.logo_dinas_url) : fallback.logoDinasUrl || '',
    showAksaraBali:
      typeof row.show_aksara_bali === 'boolean'
        ? row.show_aksara_bali
        : fallback.showAksaraBali !== false,
    faksimile: row.faksimile ? String(row.faksimile) : fallback.faksimile || '',
    githubRepoUrl: row.github_repo_url ? String(row.github_repo_url) : undefined,
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : fallback.updatedAt,
  };
}

function decryptTenantSensitiveField(
  stored: string | undefined | null,
  schoolId: string
): string {
  if (!stored) return '';
  if (!stored.startsWith(ENC_FIELD_PREFIX)) return stored;
  const derived = decryptSensitiveField(stored, deriveSchoolVaultKey(schoolId));
  if (derived) return derived;
  // Seamless fallback only for legacy single-school 'primary' columns encrypted with bare master key
  if (normalizeSchoolId(schoolId) === DEFAULT_SCHOOL_ID) {
    return decryptSensitiveField(stored, getServerVaultKey());
  }
  return '';
}

function mapStudentRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): Student {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    nama: String(row.nama),
    nisn: String(row.nisn),
    nik: decryptTenantSensitiveField(row.nik_encrypted as string | null, schoolId),
    jenisKelamin: row.jenis_kelamin === 'P' ? 'P' : 'L',
    tempatLahir: String(row.tempat_lahir ?? ''),
    tanggalLahir: String(row.tanggal_lahir ?? ''),
    agama: String(row.agama ?? ''),
    kelas: String(row.kelas ?? ''),
    rombel: String(row.rombel ?? ''),
    alamat: String(row.alamat ?? ''),
    namaWali: String(row.nama_wali ?? ''),
    teleponWali: String(row.telepon_wali ?? ''),
    photoUrl: row.photo_url ? String(row.photo_url) : undefined,
    statusDapodik: (row.status_dapodik as Student['statusDapodik']) || 'Terverifikasi',
    encryptedPayloadNote: row.encrypted_payload_note
      ? decryptTenantSensitiveField(String(row.encrypted_payload_note), schoolId)
      : undefined,
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

function mapStaffRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): StaffMember {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    nama: String(row.nama),
    statusKepegawaian: (row.status_kepegawaian as StaffMember['statusKepegawaian']) || 'GTT',
    nipAtauNipppk: String(row.nip_atau_nipppk ?? ''),
    nik: decryptTenantSensitiveField(row.nik_encrypted as string | null, schoolId),
    nuptk: row.nuptk_encrypted ? decryptTenantSensitiveField(String(row.nuptk_encrypted), schoolId) : undefined,
    jenisKelamin: row.jenis_kelamin === 'P' ? 'P' : 'L',
    tempatLahir: String(row.tempat_lahir ?? ''),
    tanggalLahir: String(row.tanggal_lahir ?? ''),
    jabatan: String(row.jabatan ?? ''),
    pangkatGolongan: String(row.pangkat_golongan ?? ''),
    tmtPengangkatan: String(row.tmt_pengangkatan ?? ''),
    alamat: String(row.alamat ?? ''),
    email: String(row.email ?? ''),
    telepon: String(row.telepon ?? ''),
    photoUrl: row.photo_url ? String(row.photo_url) : undefined,
    pendidikanTerakhir: String(row.pendidikan_terakhir ?? ''),
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

function mapLetterRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): OfficialLetter {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    arah: row.arah === 'masuk' ? 'masuk' : 'keluar',
    templateId: row.template_id ? String(row.template_id) : undefined,
    kategoriFormat: (row.kategori_format as OfficialLetter['kategoriFormat']) || undefined,
    judulDokumen: row.judul_dokumen ? String(row.judul_dokumen) : undefined,
    barcodeCode: String(row.barcode_code),
    klasifikasiKode: String(row.klasifikasi_kode),
    nomorUrut: Number(row.nomor_urut || 1),
    nomorSurat: String(row.nomor_surat),
    nomorManual: Boolean(row.nomor_manual),
    kopStyle: row.kop_style === 'aksara_bali' ? 'aksara_bali' : 'biasa',
    tanggalSurat: String(row.tanggal_surat ?? ''),
    lampiran: String(row.lampiran ?? ''),
    sifat: (row.sifat as OfficialLetter['sifat']) || 'Biasa',
    perihal: String(row.perihal ?? ''),
    tujuanAtauPengirim: String(row.tujuan_atau_pengirim ?? ''),
    isiSurat: String(row.isi_surat ?? ''),
    ukuranKertas: row.ukuran_kertas === 'F4' ? 'F4' : 'A4',
    status: (row.status as OfficialLetter['status']) || 'Draf',
    catatanPersetujuan: row.catatan_persetujuan ? String(row.catatan_persetujuan) : undefined,
    createdBy: String(row.created_by ?? ''),
    approvedBy: row.approved_by ? String(row.approved_by) : undefined,
    digitalSignature: (row.digital_signature as OfficialLetter['digitalSignature']) || undefined,
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

function mapInventoryRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): InventoryItem {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    kodeBarang: String(row.kode_barang),
    namaBarang: String(row.nama_barang),
    kategori: (row.kategori as InventoryItem['kategori']) || 'Sarpras Lainnya',
    jumlah: Number(row.jumlah || 0),
    satuan: String(row.satuan ?? 'Unit'),
    kondisi: (row.kondisi as InventoryItem['kondisi']) || 'Baik',
    lokasiRuang: String(row.lokasi_ruang ?? ''),
    sumberDana: (row.sumber_dana as InventoryItem['sumberDana']) || 'BOS',
    nilaiPerolehan: Number(row.nilai_perolehan || 0),
    tanggalPerolehan: String(row.tanggal_perolehan ?? ''),
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

function mapFinanceRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): FinanceEntry {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    tanggal: String(row.tanggal ?? ''),
    kodeRekening: String(row.kode_rekening ?? ''),
    uraian: String(row.uraian ?? ''),
    jenis: row.jenis === 'Penerimaan' ? 'Penerimaan' : 'Pengeluaran',
    sumberDana: (row.sumber_dana as FinanceEntry['sumberDana']) || 'BOS Reguler',
    jumlah: Number(row.jumlah || 0),
    penanggungJawab: String(row.penanggung_jawab ?? ''),
    nomorBukti: String(row.nomor_bukti ?? ''),
    status: (row.status as FinanceEntry['status']) || 'Terverifikasi',
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

function mapUserRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): UserAccount {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    name: String(row.name),
    email: String(row.email),
    role: (row.role as UserRole) || 'guru',
    nip: row.nip ? String(row.nip) : undefined,
    avatarInitials: String(row.avatar_initials ?? 'U'),
    active: Boolean(row.active),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : undefined,
    lastLocation: (row.last_location as UserAccount['lastLocation']) || undefined,
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
  };
}

function mapAuditLogRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): AuditLogEntry {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    timestamp: row.timestamp ? new Date(String(row.timestamp)).toISOString() : new Date().toISOString(),
    userId: String(row.user_id),
    userEmail: String(row.user_email),
    userName: String(row.user_name),
    role: (row.role as AuditLogEntry['role']) || 'unknown',
    action: String(row.action),
    module: String(row.module),
    detail: String(row.detail),
    status: (row.status as AuditLogEntry['status']) || 'ALLOWED',
    location: (row.location as AuditLogEntry['location']) || undefined,
    ipAddress: String(row.ip_address ?? ''),
    userAgent: String(row.user_agent ?? ''),
    prevHash: String(row.prev_hash ?? ''),
    entryHash: String(row.entry_hash ?? ''),
  };
}

function mapWeeklyReportRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): WeeklyReportRecord {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    generatedAt: row.generated_at ? new Date(String(row.generated_at)).toISOString() : new Date().toISOString(),
    periodStart: String(row.period_start ?? ''),
    periodEnd: String(row.period_end ?? ''),
    recipientEmail: String(row.recipient_email ?? ''),
    totalLogins: Number(row.total_logins || 0),
    totalActions: Number(row.total_actions || 0),
    blockedAttempts: Number(row.blocked_attempts || 0),
    activeUsersCount: Number(row.active_users_count || 0),
    deliveryStatus: (row.delivery_status as WeeklyReportRecord['deliveryStatus']) || 'Pratinjau Lokal (SMTP Belum Dikonfigurasi)',
    summaryText: String(row.summary_text ?? ''),
  };
}

function mapChangeRequestRow(row: Record<string, unknown>, schoolId: string = DEFAULT_SCHOOL_ID): ChangeRequest {
  return {
    id: fromScopedRowId(schoolId, String(row.id)),
    actionType: (row.action_type as ChangeRequestType) || 'SENSITIVE_ACCESS',
    module: String(row.module ?? ''),
    targetId: String(row.target_id ?? ''),
    targetLabel: String(row.target_label ?? ''),
    summary: String(row.summary ?? ''),
    payload: (row.payload as Record<string, unknown>) || undefined,
    diff: Array.isArray(row.diff) ? (row.diff as ChangeRequestDiffItem[]) : [],
    requestedById: String(row.requested_by_id ?? ''),
    requestedByEmail: String(row.requested_by_email ?? ''),
    requestedByName: String(row.requested_by_name ?? ''),
    requestedByRole: (row.requested_by_role as UserRole) || 'guru',
    requestedAt: row.requested_at ? new Date(String(row.requested_at)).toISOString() : new Date().toISOString(),
    status: (row.status as ChangeRequestStatus) || 'Menunggu',
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : undefined,
    reviewedAt: row.reviewed_at ? new Date(String(row.reviewed_at)).toISOString() : undefined,
    reviewNote: row.review_note ? String(row.review_note) : undefined,
  };
}

/**
 * Loads the authorized school snapshot directly from PostgreSQL under the caller's RLS context.
 * Because FORCE ROW LEVEL SECURITY is enabled on all tables, PostgreSQL itself enforces
 * both tenant isolation (app.school_id) and per-role row visibility.
 */
export async function loadAuthorizedSnapshotFromPostgres(
  ctx: RlsContext,
  customClient?: PoolClient
): Promise<SchoolDatabaseSnapshot | null> {
  if (!customClient && !isPostgresConfigured()) return null;
  if (!customClient) {
    const ready = await initPostgresSchema();
    if (!ready) return null;
  }

  const schoolId = normalizeSchoolId(ctx.schoolId);
  const defaults = createEmptyDatabaseSnapshot();

  return withRlsTransaction(
    { ...ctx, schoolId },
    async (client) => {
      const [
        schoolRes,
        studentsRes,
        staffRes,
        lettersRes,
        inventoryRes,
        financeRes,
        usersRes,
        logsRes,
        reportsRes,
        requestsRes,
      ] = await Promise.all([
        client.query(`SELECT * FROM public.schools WHERE id = $1 LIMIT 1`, [schoolId]),
        client.query(`SELECT * FROM public.students WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.staff WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.letters WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.inventory WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.finance WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.app_users WHERE school_id = $1 ORDER BY created_at ASC`, [schoolId]),
        client.query(`SELECT * FROM public.audit_logs WHERE school_id = $1 ORDER BY timestamp DESC LIMIT 400`, [schoolId]),
        client.query(`SELECT * FROM public.weekly_reports WHERE school_id = $1 ORDER BY generated_at DESC LIMIT 30`, [schoolId]),
        client
          .query(`SELECT * FROM public.change_requests WHERE school_id = $1 ORDER BY requested_at DESC LIMIT 200`, [schoolId])
          .catch(() => ({ rows: [] })),
      ]);

      return {
        school: schoolRes.rows[0] ? mapSchoolRow(schoolRes.rows[0], defaults.school) : defaults.school,
        students: studentsRes.rows.map((r) => mapStudentRow(r, schoolId)),
        staff: staffRes.rows.map((r) => mapStaffRow(r, schoolId)),
        letters: lettersRes.rows.map((r) => mapLetterRow(r, schoolId)),
        inventory: inventoryRes.rows.map((r) => mapInventoryRow(r, schoolId)),
        finance: financeRes.rows.map((r) => mapFinanceRow(r, schoolId)),
        users: usersRes.rows.map((r) => mapUserRow(r, schoolId)),
        auditLogs: logsRes.rows.map((r) => mapAuditLogRow(r, schoolId)),
        weeklyReports: reportsRes.rows.map((r) => mapWeeklyReportRow(r, schoolId)),
        changeRequests: requestsRes.rows.map((r) => mapChangeRequestRow(r, schoolId)),
      };
    },
    customClient
  );
}

/**
 * Hydrates full server vault state for a single school tenant (including password hashes and admin settings)
 * using the server-internal `system` RLS context strictly scoped to `schoolId`.
 */
export async function loadVaultStateFromPostgres(
  schoolIdInput: string = DEFAULT_SCHOOL_ID
): Promise<RelationalVaultState | null> {
  if (!isPostgresConfigured()) return null;
  const ready = await initPostgresSchema();
  if (!ready) return null;

  const schoolId = normalizeSchoolId(schoolIdInput);
  try {
    const defaults = createEmptyDatabaseSnapshot();
    return await withRlsTransaction({ ...SYSTEM_RLS_CONTEXT, schoolId }, async (client) => {
      const [
        schoolRes,
        studentsRes,
        staffRes,
        lettersRes,
        inventoryRes,
        financeRes,
        usersRes,
        settingsRes,
        logsRes,
        reportsRes,
        requestsRes,
      ] = await Promise.all([
        client.query(`SELECT * FROM public.schools WHERE id = $1 LIMIT 1`, [schoolId]),
        client.query(`SELECT * FROM public.students WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.staff WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.letters WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.inventory WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.finance WHERE school_id = $1 ORDER BY created_at DESC`, [schoolId]),
        client.query(`SELECT * FROM public.app_users WHERE school_id = $1 ORDER BY created_at ASC`, [schoolId]),
        client.query(`SELECT * FROM public.app_settings WHERE id = $1 LIMIT 1`, [schoolId]),
        client.query(`SELECT * FROM public.audit_logs WHERE school_id = $1 ORDER BY timestamp DESC LIMIT 400`, [schoolId]),
        client.query(`SELECT * FROM public.weekly_reports WHERE school_id = $1 ORDER BY generated_at DESC LIMIT 30`, [schoolId]),
        client
          .query(`SELECT * FROM public.change_requests WHERE school_id = $1 ORDER BY requested_at DESC LIMIT 200`, [schoolId])
          .catch(() => ({ rows: [] })),
      ]);

      // Avoid overwriting a fresh empty local/bootstrap state with an uninitialized DB
      if (
        schoolRes.rows.length === 0 &&
        usersRes.rows.length === 0 &&
        studentsRes.rows.length === 0 &&
        settingsRes.rows.length === 0
      ) {
        return null;
      }

      const userPasswords: Record<string, string> = {};
      for (const row of usersRes.rows) {
        if (row.password_hash && row.email) {
          userPasswords[String(row.email).toLowerCase()] = String(row.password_hash);
        }
      }

      const settingsRow = settingsRes.rows[0];
      return {
        school: schoolRes.rows[0] ? mapSchoolRow(schoolRes.rows[0], defaults.school) : defaults.school,
        students: studentsRes.rows.map((r) => mapStudentRow(r, schoolId)),
        staff: staffRes.rows.map((r) => mapStaffRow(r, schoolId)),
        letters: lettersRes.rows.map((r) => mapLetterRow(r, schoolId)),
        inventory: inventoryRes.rows.map((r) => mapInventoryRow(r, schoolId)),
        finance: financeRes.rows.map((r) => mapFinanceRow(r, schoolId)),
        users: usersRes.rows.map((r) => mapUserRow(r, schoolId)),
        auditLogs: logsRes.rows.map((r) => mapAuditLogRow(r, schoolId)),
        weeklyReports: reportsRes.rows.map((r) => mapWeeklyReportRow(r, schoolId)),
        changeRequests: requestsRes.rows.map((r) => mapChangeRequestRow(r, schoolId)),
        userPasswords,
        adminCredentialsHash: settingsRow?.admin_credentials_hash
          ? String(settingsRow.admin_credentials_hash)
          : undefined,
        lastWeeklyReportAt: settingsRow?.last_weekly_report_at
          ? String(settingsRow.last_weekly_report_at)
          : undefined,
      };
    });
  } catch (err) {
    console.error('Prisma Postgres vault load error:', err);
    return null;
  }
}

async function pruneMissingIds(
  client: PoolClient,
  tableName:
    | 'public.students'
    | 'public.staff'
    | 'public.letters'
    | 'public.inventory'
    | 'public.finance'
    | 'public.app_users'
    | 'public.weekly_reports'
    | 'public.change_requests',
  schoolId: string,
  keepIds: string[]
): Promise<void> {
  if (keepIds.length === 0) {
    await client.query(`DELETE FROM ${tableName} WHERE school_id = $1`, [schoolId]);
    return;
  }
  await client.query(
    `DELETE FROM ${tableName} WHERE school_id = $1 AND NOT (id = ANY($2::text[]))`,
    [schoolId, keepIds]
  );
}

/**
 * Atomically syncs a single school's vault state into relational PostgreSQL tables
 * inside a single RLS transaction with per-school AES-256-GCM field encryption and scoped IDs.
 * Audit logs are strictly append-only (ON CONFLICT DO NOTHING).
 */
export async function syncVaultStateToPostgres(
  state: RelationalVaultState,
  ctx: RlsContext = SYSTEM_RLS_CONTEXT
): Promise<boolean> {
  if (!isPostgresConfigured()) return false;
  const ready = await initPostgresSchema();
  if (!ready) return false;

  const schoolId = normalizeSchoolId(ctx.schoolId);
  const schoolKey = deriveSchoolVaultKey(schoolId);

  try {
    await withRlsTransaction({ ...ctx, schoolId }, async (client) => {
      // 1. School profile (keyed by schoolId)
      const s = state.school;
      await client.query(
        `INSERT INTO public.schools (
          id, npsn, nama_sekolah, jenjang, status, akreditasi, kode_surat_sekolah,
          nomor_urut_surat_terakhir, nomor_surat_terakhir,
          instansi_induk, dinas_pendidikan, aksara_bali_instansi, aksara_bali_dinas, aksara_bali_sekolah,
          alamat, kelurahan, kecamatan, kabupaten_kota, provinsi, kode_pos,
          telepon, email, website, kepala_sekolah, nip_kepala_sekolah, logo_url,
          logo_dinas_url, show_aksara_bali, faksimile, github_repo_url, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9,
          $10, $11, $12, $13, $14,
          $15, $16, $17, $18, $19, $20,
          $21, $22, $23, $24, $25, $26,
          $27, $28, $29, $30, $31
        )
        ON CONFLICT (id) DO UPDATE SET
          npsn = EXCLUDED.npsn, nama_sekolah = EXCLUDED.nama_sekolah, jenjang = EXCLUDED.jenjang,
          status = EXCLUDED.status, akreditasi = EXCLUDED.akreditasi, kode_surat_sekolah = EXCLUDED.kode_surat_sekolah,
          nomor_urut_surat_terakhir = EXCLUDED.nomor_urut_surat_terakhir,
          nomor_surat_terakhir = EXCLUDED.nomor_surat_terakhir,
          instansi_induk = EXCLUDED.instansi_induk, dinas_pendidikan = EXCLUDED.dinas_pendidikan,
          aksara_bali_instansi = EXCLUDED.aksara_bali_instansi, aksara_bali_dinas = EXCLUDED.aksara_bali_dinas,
          aksara_bali_sekolah = EXCLUDED.aksara_bali_sekolah, alamat = EXCLUDED.alamat, kelurahan = EXCLUDED.kelurahan,
          kecamatan = EXCLUDED.kecamatan, kabupaten_kota = EXCLUDED.kabupaten_kota, provinsi = EXCLUDED.provinsi,
          kode_pos = EXCLUDED.kode_pos, telepon = EXCLUDED.telepon, email = EXCLUDED.email, website = EXCLUDED.website,
          kepala_sekolah = EXCLUDED.kepala_sekolah, nip_kepala_sekolah = EXCLUDED.nip_kepala_sekolah,
          logo_url = EXCLUDED.logo_url, logo_dinas_url = EXCLUDED.logo_dinas_url,
          show_aksara_bali = EXCLUDED.show_aksara_bali, faksimile = EXCLUDED.faksimile,
          github_repo_url = EXCLUDED.github_repo_url, updated_at = EXCLUDED.updated_at`,
        [
          schoolId, s.npsn, s.namaSekolah, s.jenjang, s.status, s.akreditasi, s.kodeSuratSekolah,
          Math.max(0, Math.floor(Number(s.nomorUrutSuratTerakhir) || 0)),
          (s.nomorSuratTerakhir || '').trim(),
          s.instansiInduk, s.dinasPendidikan, s.aksaraBaliInstansi, s.aksaraBaliDinas, s.aksaraBaliSekolah,
          s.alamat, s.kelurahan, s.kecamatan, s.kabupatenKota, s.provinsi, s.kodePos,
          s.telepon, s.email, s.website, s.kepalaSekolah, s.nipKepalaSekolah, s.logoUrl,
          s.logoDinasUrl ?? '', s.showAksaraBali !== false, s.faksimile ?? '',
          s.githubRepoUrl ?? null, s.updatedAt || new Date().toISOString(),
        ]
      );

      // 2. Students (NIK & confidential note encrypted with school-specific key)
      const studentKeepIds: string[] = [];
      for (const st of state.students) {
        const scopedId = toScopedRowId(schoolId, st.id);
        studentKeepIds.push(scopedId);
        await client.query(
          `INSERT INTO public.students (
            id, school_id, nama, nisn, nik_encrypted, jenis_kelamin, tempat_lahir, tanggal_lahir,
            agama, kelas, rombel, alamat, nama_wali, telepon_wali, photo_url,
            status_dapodik, encrypted_payload_note, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8,
            $9, $10, $11, $12, $13, $14, $15,
            $16, $17, $18, $19
          )
          ON CONFLICT (id) DO UPDATE SET
            school_id = EXCLUDED.school_id,
            nama = EXCLUDED.nama, nisn = EXCLUDED.nisn, nik_encrypted = EXCLUDED.nik_encrypted,
            jenis_kelamin = EXCLUDED.jenis_kelamin, tempat_lahir = EXCLUDED.tempat_lahir,
            tanggal_lahir = EXCLUDED.tanggal_lahir, agama = EXCLUDED.agama, kelas = EXCLUDED.kelas,
            rombel = EXCLUDED.rombel, alamat = EXCLUDED.alamat, nama_wali = EXCLUDED.nama_wali,
            telepon_wali = EXCLUDED.telepon_wali, photo_url = EXCLUDED.photo_url,
            status_dapodik = EXCLUDED.status_dapodik, encrypted_payload_note = EXCLUDED.encrypted_payload_note,
            updated_at = EXCLUDED.updated_at`,
          [
            scopedId, schoolId, st.nama, st.nisn, encryptSensitiveField(st.nik, schoolKey), st.jenisKelamin,
            st.tempatLahir, st.tanggalLahir, st.agama, st.kelas, st.rombel,
            st.alamat, st.namaWali, st.teleponWali, st.photoUrl ?? null,
            st.statusDapodik, encryptSensitiveField(st.encryptedPayloadNote, schoolKey),
            st.createdAt || new Date().toISOString(), st.updatedAt || new Date().toISOString(),
          ]
        );
      }
      await pruneMissingIds(client, 'public.students', schoolId, studentKeepIds);

      // 3. Staff (NIK & NUPTK encrypted with school-specific key)
      const staffKeepIds: string[] = [];
      for (const m of state.staff) {
        const scopedId = toScopedRowId(schoolId, m.id);
        staffKeepIds.push(scopedId);
        await client.query(
          `INSERT INTO public.staff (
            id, school_id, nama, status_kepegawaian, nip_atau_nipppk, nik_encrypted, nuptk_encrypted,
            jenis_kelamin, tempat_lahir, tanggal_lahir, jabatan, pangkat_golongan,
            tmt_pengangkatan, alamat, email, telepon, photo_url, pendidikan_terakhir,
            created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12,
            $13, $14, $15, $16, $17, $18,
            $19, $20
          )
          ON CONFLICT (id) DO UPDATE SET
            school_id = EXCLUDED.school_id,
            nama = EXCLUDED.nama, status_kepegawaian = EXCLUDED.status_kepegawaian,
            nip_atau_nipppk = EXCLUDED.nip_atau_nipppk, nik_encrypted = EXCLUDED.nik_encrypted,
            nuptk_encrypted = EXCLUDED.nuptk_encrypted, jenis_kelamin = EXCLUDED.jenis_kelamin,
            tempat_lahir = EXCLUDED.tempat_lahir, tanggal_lahir = EXCLUDED.tanggal_lahir,
            jabatan = EXCLUDED.jabatan, pangkat_golongan = EXCLUDED.pangkat_golongan,
            tmt_pengangkatan = EXCLUDED.tmt_pengangkatan, alamat = EXCLUDED.alamat,
            email = EXCLUDED.email, telepon = EXCLUDED.telepon, photo_url = EXCLUDED.photo_url,
            pendidikan_terakhir = EXCLUDED.pendidikan_terakhir, updated_at = EXCLUDED.updated_at`,
          [
            scopedId, schoolId, m.nama, m.statusKepegawaian, m.nipAtauNipppk,
            encryptSensitiveField(m.nik, schoolKey), encryptSensitiveField(m.nuptk, schoolKey),
            m.jenisKelamin, m.tempatLahir, m.tanggalLahir, m.jabatan, m.pangkatGolongan,
            m.tmtPengangkatan, m.alamat, m.email, m.telepon, m.photoUrl ?? null, m.pendidikanTerakhir,
            m.createdAt || new Date().toISOString(), m.updatedAt || new Date().toISOString(),
          ]
        );
      }
      await pruneMissingIds(client, 'public.staff', schoolId, staffKeepIds);

      // 4. Official letters
      const letterKeepIds: string[] = [];
      for (const l of state.letters) {
        const scopedId = toScopedRowId(schoolId, l.id);
        letterKeepIds.push(scopedId);
        await client.query(
          `INSERT INTO public.letters (
            id, school_id, arah, template_id, kategori_format, judul_dokumen, barcode_code,
            klasifikasi_kode, nomor_urut, nomor_surat, nomor_manual, kop_style,
            tanggal_surat, lampiran, sifat, perihal, tujuan_atau_pengirim, isi_surat,
            ukuran_kertas, status, catatan_persetujuan, created_by, approved_by,
            digital_signature, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12,
            $13, $14, $15, $16, $17, $18,
            $19, $20, $21, $22, $23,
            $24::jsonb, $25, $26
          )
          ON CONFLICT (id) DO UPDATE SET
            school_id = EXCLUDED.school_id,
            arah = EXCLUDED.arah, template_id = EXCLUDED.template_id, kategori_format = EXCLUDED.kategori_format,
            judul_dokumen = EXCLUDED.judul_dokumen, barcode_code = EXCLUDED.barcode_code,
            klasifikasi_kode = EXCLUDED.klasifikasi_kode, nomor_urut = EXCLUDED.nomor_urut,
            nomor_surat = EXCLUDED.nomor_surat, nomor_manual = EXCLUDED.nomor_manual, kop_style = EXCLUDED.kop_style,
            tanggal_surat = EXCLUDED.tanggal_surat, lampiran = EXCLUDED.lampiran, sifat = EXCLUDED.sifat,
            perihal = EXCLUDED.perihal, tujuan_atau_pengirim = EXCLUDED.tujuan_atau_pengirim,
            isi_surat = EXCLUDED.isi_surat, ukuran_kertas = EXCLUDED.ukuran_kertas, status = EXCLUDED.status,
            catatan_persetujuan = EXCLUDED.catatan_persetujuan, approved_by = EXCLUDED.approved_by,
            digital_signature = EXCLUDED.digital_signature, updated_at = EXCLUDED.updated_at`,
          [
            scopedId, schoolId, l.arah, l.templateId ?? null, l.kategoriFormat ?? null, l.judulDokumen ?? null,
            l.barcodeCode, l.klasifikasiKode, l.nomorUrut, l.nomorSurat, l.nomorManual, l.kopStyle,
            l.tanggalSurat, l.lampiran, l.sifat, l.perihal, l.tujuanAtauPengirim, l.isiSurat,
            l.ukuranKertas, l.status, l.catatanPersetujuan ?? null, l.createdBy, l.approvedBy ?? null,
            l.digitalSignature ? JSON.stringify(l.digitalSignature) : null,
            l.createdAt || new Date().toISOString(), l.updatedAt || new Date().toISOString(),
          ]
        );
      }
      await pruneMissingIds(client, 'public.letters', schoolId, letterKeepIds);

      // 5. Inventory
      const inventoryKeepIds: string[] = [];
      for (const inv of state.inventory) {
        const scopedId = toScopedRowId(schoolId, inv.id);
        inventoryKeepIds.push(scopedId);
        await client.query(
          `INSERT INTO public.inventory (
            id, school_id, kode_barang, nama_barang, kategori, jumlah, satuan, kondisi,
            lokasi_ruang, sumber_dana, nilai_perolehan, tanggal_perolehan, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          ON CONFLICT (id) DO UPDATE SET
            school_id = EXCLUDED.school_id,
            kode_barang = EXCLUDED.kode_barang, nama_barang = EXCLUDED.nama_barang, kategori = EXCLUDED.kategori,
            jumlah = EXCLUDED.jumlah, satuan = EXCLUDED.satuan, kondisi = EXCLUDED.kondisi,
            lokasi_ruang = EXCLUDED.lokasi_ruang, sumber_dana = EXCLUDED.sumber_dana,
            nilai_perolehan = EXCLUDED.nilai_perolehan, tanggal_perolehan = EXCLUDED.tanggal_perolehan,
            updated_at = EXCLUDED.updated_at`,
          [
            scopedId, schoolId, inv.kodeBarang, inv.namaBarang, inv.kategori, inv.jumlah, inv.satuan, inv.kondisi,
            inv.lokasiRuang, inv.sumberDana, inv.nilaiPerolehan, inv.tanggalPerolehan,
            inv.createdAt || new Date().toISOString(), inv.updatedAt || new Date().toISOString(),
          ]
        );
      }
      await pruneMissingIds(client, 'public.inventory', schoolId, inventoryKeepIds);

      // 6. Finance
      const financeKeepIds: string[] = [];
      for (const fin of state.finance) {
        const scopedId = toScopedRowId(schoolId, fin.id);
        financeKeepIds.push(scopedId);
        await client.query(
          `INSERT INTO public.finance (
            id, school_id, tanggal, kode_rekening, uraian, jenis, sumber_dana, jumlah,
            penanggung_jawab, nomor_bukti, status, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
          ON CONFLICT (id) DO UPDATE SET
            school_id = EXCLUDED.school_id,
            tanggal = EXCLUDED.tanggal, kode_rekening = EXCLUDED.kode_rekening, uraian = EXCLUDED.uraian,
            jenis = EXCLUDED.jenis, sumber_dana = EXCLUDED.sumber_dana, jumlah = EXCLUDED.jumlah,
            penanggung_jawab = EXCLUDED.penanggung_jawab, nomor_bukti = EXCLUDED.nomor_bukti,
            status = EXCLUDED.status, updated_at = EXCLUDED.updated_at`,
          [
            scopedId, schoolId, fin.tanggal, fin.kodeRekening, fin.uraian, fin.jenis, fin.sumberDana, fin.jumlah,
            fin.penanggungJawab, fin.nomorBukti, fin.status,
            fin.createdAt || new Date().toISOString(), fin.updatedAt || new Date().toISOString(),
          ]
        );
      }
      await pruneMissingIds(client, 'public.finance', schoolId, financeKeepIds);

      // 7. App users & scrypt password hashes
      const userKeepIds: string[] = [];
      for (const u of state.users) {
        const scopedId = toScopedRowId(schoolId, u.id);
        userKeepIds.push(scopedId);
        const passHash = state.userPasswords[u.email.toLowerCase()] ?? null;
        await client.query(
          `INSERT INTO public.app_users (
            id, school_id, name, email, role, nip, avatar_initials, active,
            last_login_at, last_location, password_hash, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)
          ON CONFLICT (id) DO UPDATE SET
            school_id = EXCLUDED.school_id,
            name = EXCLUDED.name, email = EXCLUDED.email, role = EXCLUDED.role, nip = EXCLUDED.nip,
            avatar_initials = EXCLUDED.avatar_initials, active = EXCLUDED.active,
            last_login_at = EXCLUDED.last_login_at, last_location = EXCLUDED.last_location,
            password_hash = COALESCE(EXCLUDED.password_hash, public.app_users.password_hash)`,
          [
            scopedId, schoolId, u.name, u.email.toLowerCase(), u.role, u.nip ?? null, u.avatarInitials, u.active,
            u.lastLoginAt ?? null, u.lastLocation ? JSON.stringify(u.lastLocation) : null, passHash,
            u.createdAt || new Date().toISOString(),
          ]
        );
      }
      await pruneMissingIds(client, 'public.app_users', schoolId, userKeepIds);

      // 8. Server security settings (keyed by schoolId)
      await client.query(
        `INSERT INTO public.app_settings (id, admin_credentials_hash, last_weekly_report_at, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (id) DO UPDATE SET
           admin_credentials_hash = EXCLUDED.admin_credentials_hash,
           last_weekly_report_at = EXCLUDED.last_weekly_report_at,
           updated_at = now()`,
        [schoolId, state.adminCredentialsHash ?? null, state.lastWeeklyReportAt ?? null]
      );

      // 9. Audit logs (strictly append-only to protect hash chain per school)
      for (const log of state.auditLogs) {
        const scopedId = toScopedRowId(schoolId, log.id);
        await client.query(
          `INSERT INTO public.audit_logs (
            id, school_id, timestamp, user_id, user_email, user_name, role, action, module,
            detail, status, location, ip_address, user_agent, prev_hash, entry_hash
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12::jsonb, $13, $14, $15, $16
          )
          ON CONFLICT (id) DO NOTHING`,
          [
            scopedId, schoolId, log.timestamp, log.userId, log.userEmail, log.userName, log.role,
            log.action, log.module, log.detail, log.status,
            log.location ? JSON.stringify(log.location) : null,
            log.ipAddress, log.userAgent, log.prevHash, log.entryHash,
          ]
        );
      }

      // 10. Weekly reports
      const reportKeepIds: string[] = [];
      for (const wr of state.weeklyReports) {
        const scopedId = toScopedRowId(schoolId, wr.id);
        reportKeepIds.push(scopedId);
        await client.query(
          `INSERT INTO public.weekly_reports (
            id, school_id, generated_at, period_start, period_end, recipient_email,
            total_logins, total_actions, blocked_attempts, active_users_count,
            delivery_status, summary_text
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          ON CONFLICT (id) DO NOTHING`,
          [
            scopedId, schoolId, wr.generatedAt, wr.periodStart, wr.periodEnd, wr.recipientEmail,
            wr.totalLogins, wr.totalActions, wr.blockedAttempts, wr.activeUsersCount,
            wr.deliveryStatus, wr.summaryText,
          ]
        );
      }
      await pruneMissingIds(client, 'public.weekly_reports', schoolId, reportKeepIds);

      // 11. Approval-gated collaborative change requests
      const requests = Array.isArray(state.changeRequests) ? state.changeRequests : [];
      const requestKeepIds: string[] = [];
      for (const cr of requests) {
        const scopedId = toScopedRowId(schoolId, cr.id);
        requestKeepIds.push(scopedId);
        await client.query(
          `INSERT INTO public.change_requests (
            id, school_id, action_type, module, target_id, target_label, summary, payload, diff,
            requested_by_id, requested_by_email, requested_by_name, requested_by_role,
            requested_at, status, reviewed_by, reviewed_at, review_note
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb,
            $10, $11, $12, $13, $14, $15, $16, $17, $18
          )
          ON CONFLICT (id) DO UPDATE SET
            school_id = EXCLUDED.school_id,
            status = EXCLUDED.status,
            reviewed_by = EXCLUDED.reviewed_by,
            reviewed_at = EXCLUDED.reviewed_at,
            review_note = EXCLUDED.review_note`,
          [
            scopedId,
            schoolId,
            cr.actionType,
            cr.module,
            cr.targetId,
            cr.targetLabel,
            cr.summary,
            cr.payload ? JSON.stringify(cr.payload) : null,
            JSON.stringify(cr.diff || []),
            cr.requestedById,
            cr.requestedByEmail,
            cr.requestedByName,
            cr.requestedByRole,
            cr.requestedAt,
            cr.status,
            cr.reviewedBy ?? null,
            cr.reviewedAt ?? null,
            cr.reviewNote ?? null,
          ]
        );
      }
      await pruneMissingIds(client, 'public.change_requests', schoolId, requestKeepIds);
    });
    return true;
  } catch (err) {
    console.error('Prisma Postgres vault sync error:', err);
    return false;
  }
}

export async function save2FAChallengePostgres(
  challengeId: string,
  userEmail: string,
  encryptedChallenge: EncryptedEnvelope,
  expiresAtMs: number,
  schoolIdInput: string = DEFAULT_SCHOOL_ID
): Promise<boolean> {
  if (!isPostgresConfigured()) return false;
  const ready = await initPostgresSchema();
  if (!ready) return false;

  const schoolId = normalizeSchoolId(schoolIdInput);
  try {
    await withRlsTransaction({ ...SYSTEM_RLS_CONTEXT, schoolId }, async (client) => {
      await client.query(`DELETE FROM public.auth_2fa_challenges WHERE expires_at < now()`);
      await client.query(
        `INSERT INTO public.auth_2fa_challenges (challenge_id, school_id, user_email, payload_encrypted, expires_at)
         VALUES ($1, $2, $3, $4::jsonb, $5)
         ON CONFLICT (challenge_id) DO UPDATE SET
           school_id = EXCLUDED.school_id,
           user_email = EXCLUDED.user_email,
           payload_encrypted = EXCLUDED.payload_encrypted,
           expires_at = EXCLUDED.expires_at`,
        [
          challengeId,
          schoolId,
          userEmail.toLowerCase(),
          JSON.stringify(encryptedChallenge),
          new Date(expiresAtMs).toISOString(),
        ]
      );
    });
    return true;
  } catch (err) {
    console.error('Prisma Postgres 2FA save error:', err);
    return false;
  }
}

export async function consume2FAChallengePostgres(
  challengeId: string,
  schoolIdInput: string = DEFAULT_SCHOOL_ID
): Promise<EncryptedEnvelope | null> {
  if (!isPostgresConfigured()) return null;
  const ready = await initPostgresSchema();
  if (!ready) return null;

  const schoolId = normalizeSchoolId(schoolIdInput);
  try {
    return await withRlsTransaction({ ...SYSTEM_RLS_CONTEXT, schoolId }, async (client) => {
      const res = await client.query(
        `DELETE FROM public.auth_2fa_challenges
         WHERE challenge_id = $1 AND school_id = $2
         RETURNING payload_encrypted, expires_at`,
        [challengeId, schoolId]
      );
      const row = res.rows[0];
      if (!row?.payload_encrypted) return null;
      if (new Date(String(row.expires_at)).getTime() < Date.now()) return null;
      return row.payload_encrypted as EncryptedEnvelope;
    });
  } catch (err) {
    console.error('Prisma Postgres 2FA consume error:', err);
    return null;
  }
}

export async function listSchoolIdsFromPostgres(): Promise<string[]> {
  if (!isPostgresConfigured()) return [];
  const ready = await initPostgresSchema();
  if (!ready) return [];

  try {
    return await withRlsTransaction(SYSTEM_RLS_CONTEXT, async (client) => {
      const res = await client.query(`SELECT id FROM public.schools ORDER BY id ASC`);
      return res.rows
        .map((row) => String(row.id || '').trim())
        .filter(Boolean)
        .map((id) => normalizeSchoolId(id));
    });
  } catch (err) {
    console.error('Prisma Postgres list schools error:', err);
    return [];
  }
}

