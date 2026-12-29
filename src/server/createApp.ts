import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type {
  SchoolDatabaseSnapshot,
  UserAccount,
  UserRole,
  UserLocation,
  AuditLogEntry,
  WeeklyReportRecord,
  Student,
  StaffMember,
  OfficialLetter,
  InventoryItem,
  FinanceEntry,
  SchoolProfile,
  ChangeRequest,
  ChangeRequestDiffItem,
  ChangeRequestType,
} from '../types/school.ts';
import { createEmptyDatabaseSnapshot } from './defaultVaultState.ts';
import { buildSchoolKopData, isSafeEmblemUrl } from '../utils/aksaraBali.ts';
import {
  SCHOOL_DIFF_LABELS,
  buildDiffSummary,
  sanitizeSnapshotForRole,
  shouldRequireAdminApproval,
} from './accessPolicy.ts';
import {
  type EncryptedEnvelope,
  encryptSchoolVaultPayload,
  decryptSchoolVaultPayload,
  hashSecret,
  verifySecret,
} from './storage/cryptoVault.ts';
import {
  DEFAULT_SCHOOL_ID,
  normalizeSchoolId,
  isValidSchoolIdInput,
  getTenantVaultFilename,
} from './tenant.ts';
import {
  SYSTEM_RLS_CONTEXT,
  isPostgresConfigured,
  loadVaultStateFromPostgres,
  syncVaultStateToPostgres,
  loadAuthorizedSnapshotFromPostgres,
  save2FAChallengePostgres,
  consume2FAChallengePostgres,
  listSchoolIdsFromPostgres,
  type RelationalVaultState,
} from './storage/postgresStore.ts';
import {
  isTursoConfigured,
  readEncryptedReadCacheTurso,
  writeEncryptedReadCacheTurso,
} from './storage/tursoCache.ts';
import { isCloudinaryConfigured, signCloudinaryUpload } from './storage/cloudinarySigner.ts';
import {
  isAllowedGitHubDownloadUrl,
  resolveGitHubDownloadTarget,
  resolveGitHubReleaseAssets,
} from './storage/githubReleaseResolver.ts';
import {
  deriveSchoolShortCode,
  generateDocumentReferenceCode,
  extractSequenceFromLetterNumber,
  computeNextLetterSequenceInfo,
} from '../utils/schoolLogic.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.join(DATA_DIR, 'vault.enc.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET env var is unset; using ephemeral in-memory signing key.');
}
const ALLOWED_USER_ROLES = new Set<UserRole>(['admin', 'operator', 'bendahara', 'guru']);
const ALLOWED_LETTER_APPROVAL_STATUSES = new Set<OfficialLetter['status']>([
  'Draf',
  'Menunggu Persetujuan',
  'Disetujui',
  'Ditolak',
  'Diarsipkan',
]);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export type PersistedVaultState = RelationalVaultState;

function createInitialVault(): PersistedVaultState {
  return {
    ...createEmptyDatabaseSnapshot(),
    userPasswords: {},
  };
}

function resolveTenantVaultFile(schoolId: string, customBaseFile?: string): string {
  const sid = normalizeSchoolId(schoolId);
  if (!customBaseFile) {
    return path.join(DATA_DIR, getTenantVaultFilename(sid));
  }
  if (sid === DEFAULT_SCHOOL_ID) return customBaseFile;
  const dir = path.dirname(customBaseFile);
  const ext = path.extname(customBaseFile) || '.json';
  const base = path.basename(customBaseFile, ext);
  return path.join(dir, `${base}.${sid}${ext}`);
}

function loadLocalVault(schoolId: string, vaultFile: string): PersistedVaultState | null {
  try {
    if (fs.existsSync(vaultFile)) {
      const raw = fs.readFileSync(vaultFile, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedEnvelope;
      return decryptSchoolVaultPayload<PersistedVaultState>(schoolId, envelope);
    }
  } catch {
    return null;
  }
  return null;
}

function saveLocalVault(envelope: EncryptedEnvelope, vaultFile: string): void {
  try {
    const dir = path.dirname(vaultFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(vaultFile, JSON.stringify(envelope), { mode: 0o600 });
  } catch {
    // Expected on read-only serverless filesystems (Vercel); Prisma Postgres & Turso handle persistence
  }
}

function resolveSchoolIdInput(raw: unknown): { ok: true; schoolId: string } | { ok: false; error: string } {
  if (!isValidSchoolIdInput(raw)) {
    return {
      ok: false,
      error:
        'Kode Sekolah / NPSN tidak valid. Gunakan 3–48 karakter huruf, angka, spasi, atau tanda hubung (tanpa simbol berbahaya seperti /, \\, :, atau ..).',
    };
  }
  return { ok: true, schoolId: normalizeSchoolId(raw) };
}

interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  schoolId: string;
  location: UserLocation;
  consentGranted: boolean;
  exp: number;
}

function signSessionToken(payload: SessionPayload): string {
  const normalized: SessionPayload = {
    ...payload,
    schoolId: normalizeSchoolId(payload.schoolId),
  };
  const body = Buffer.from(JSON.stringify(normalized), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  try {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (Date.now() > parsed.exp) return null;
    return {
      ...parsed,
      schoolId: normalizeSchoolId(parsed.schoolId),
    };
  } catch {
    return null;
  }
}

interface Pending2FAChallenge {
  challengeId: string;
  schoolId: string;
  email: string;
  userId: string;
  role: UserRole;
  name: string;
  otpHash: string;
  encryptedEnvelope: string;
  location: UserLocation;
  consentGranted: boolean;
  expiresAt: number;
  attempts?: number;
  pendingAdminClaim?: {
    passwordHash: string;
  };
  pendingRegistration?: {
    passwordHash: string;
  };
}

function createEncrypted2FACode(schoolId: string, email: string, otp: string): string {
  const env = encryptSchoolVaultPayload(schoolId, {
    schoolId: normalizeSchoolId(schoolId),
    email,
    otp,
    nonce: crypto.randomBytes(8).toString('hex'),
    issuedAt: new Date().toISOString(),
  });
  return `2FA.${env.iv}.${env.tag}.${env.ciphertext}`;
}

function isSmtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

type SmtpStatus = 'sent' | 'unconfigured' | 'send_failed';

async function sendEmailWithStatus(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<SmtpStatus> {
  if (!isSmtpConfigured()) return 'unconfigured';
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT || 587) === 465,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return 'sent';
  } catch (err) {
    console.error('SMTP email dispatch error:', err);
    return 'send_failed';
  }
}

async function sendEmailIfConfigured(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<boolean> {
  return (await sendEmailWithStatus(params)) === 'sent';
}

function build2FAEmailContent(params: { otp: string; purpose: 'claim' | 'login' | 'register' }) {
  const heading =
    params.purpose === 'register'
      ? 'Verifikasi Pendaftaran Akun Baru'
      : params.purpose === 'claim'
        ? 'Verifikasi Aktivasi Akun Admin'
        : 'Verifikasi Masuk Akun';

  const subject = `[Simpul Sekolah] Kode OTP 2FA — ${heading}`;
  const text = [
    'Halo,',
    '',
    `Gunakan kode OTP 2FA berikut untuk ${heading.toLowerCase()} di Simpul Sekolah:`,
    '',
    `    ${params.otp}`,
    '',
    'Kode ini berlaku selama 5 menit.',
    'PERINGATAN KEAMANAN: Jangan bagikan kode ini kepada siapa pun, termasuk pihak yang mengatasnamakan Admin atau sekolah.',
    'Jika Anda tidak merasa melakukan permintaan ini, abaikan email ini dan segera ubah kata sandi akun Anda.',
  ].join('\n');

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;background:#ffffff">
      <h2 style="margin:0 0 8px;font-size:18px;color:#1e3a8a">Simpul Sekolah</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#475569">${heading}</p>
      <p style="margin:0 0 12px;font-size:14px">Gunakan kode OTP 2FA berikut untuk melanjutkan:</p>
      <div style="margin:16px 0;padding:16px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;text-align:center">
        <span style="font-family:'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:6px;color:#1e3a8a">${params.otp}</span>
      </div>
      <p style="margin:0 0 12px;font-size:13px;color:#334155">Kode ini berlaku selama <strong>5 menit</strong>.</p>
      <div style="margin-top:16px;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:12px;color:#991b1b;line-height:1.5">
        <strong>Peringatan Keamanan:</strong> Jangan bagikan kode ini kepada orang lain, termasuk pihak yang mengatasnamakan Admin atau sekolah. Jika Anda tidak merasa meminta kode ini, abaikan email ini.
      </div>
    </div>
  `.trim();

  return { subject, text, html };
}

interface AuthedRequest extends express.Request {
  session?: SessionPayload;
}

interface TenantRuntime {
  schoolId: string;
  vaultFile: string;
  state: PersistedVaultState;
  hydrated: boolean;
}

export function createExpressApp(options?: { vaultFilePath?: string }) {
  const customBaseVaultFile = options?.vaultFilePath;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  const tenants = new Map<string, TenantRuntime>();
  const persistQueues = new Map<string, Promise<void>>();
  const pending2FAMemory = new Map<string, Pending2FAChallenge>();
  const sseClients = new Set<{ id: string; schoolId: string; res: express.Response }>();
  const collabSseClients = new Set<{ id: string; schoolId: string; res: express.Response }>();

  function getTenant(schoolIdInput: string = DEFAULT_SCHOOL_ID): TenantRuntime {
    const schoolId = normalizeSchoolId(schoolIdInput);
    const existing = tenants.get(schoolId);
    if (existing) return existing;

    const vaultFile = resolveTenantVaultFile(schoolId, customBaseVaultFile);
    const loaded = loadLocalVault(schoolId, vaultFile) || createInitialVault();
    if (!Array.isArray(loaded.changeRequests)) loaded.changeRequests = [];
    const runtime: TenantRuntime = {
      schoolId,
      vaultFile,
      state: loaded,
      hydrated: false,
    };
    tenants.set(schoolId, runtime);
    return runtime;
  }

  // Warm default tenant synchronously so legacy single-school files load immediately
  getTenant(DEFAULT_SCHOOL_ID);

  async function ensureTenantHydrated(schoolIdInput: string = DEFAULT_SCHOOL_ID): Promise<TenantRuntime> {
    const tenant = getTenant(schoolIdInput);
    if (tenant.hydrated) return tenant;
    tenant.hydrated = true;

    // 1. Prefer relational Prisma Postgres primary database (enforces RLS & per-school field encryption)
    if (isPostgresConfigured()) {
      const pgState = await loadVaultStateFromPostgres(tenant.schoolId);
      if (pgState) {
        tenant.state = pgState;
        if (!Array.isArray(tenant.state.changeRequests)) tenant.state.changeRequests = [];
        await writeEncryptedReadCacheTurso(
          'primary_snapshot',
          encryptSchoolVaultPayload(tenant.schoolId, pgState),
          tenant.schoolId
        );
        return tenant;
      }
    }

    // 2. Fallback to fast encrypted read-cache in Turso strictly scoped to tenant.schoolId
    const tursoEnv = await readEncryptedReadCacheTurso('primary_snapshot', tenant.schoolId);
    if (tursoEnv) {
      try {
        tenant.state = decryptSchoolVaultPayload<PersistedVaultState>(tenant.schoolId, tursoEnv);
        if (!Array.isArray(tenant.state.changeRequests)) tenant.state.changeRequests = [];
        return tenant;
      } catch {
        // Keep local encrypted vault fallback
      }
    }
    return tenant;
  }

  async function persistTenant(tenant: TenantRuntime): Promise<void> {
    const key = tenant.schoolId;
    const prev = persistQueues.get(key) || Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        const envelope = encryptSchoolVaultPayload(tenant.schoolId, tenant.state);
        saveLocalVault(envelope, tenant.vaultFile);
        await Promise.all([
          syncVaultStateToPostgres(tenant.state, {
            ...SYSTEM_RLS_CONTEXT,
            schoolId: tenant.schoolId,
          }),
          writeEncryptedReadCacheTurso('primary_snapshot', envelope, tenant.schoolId),
        ]);
      });
    persistQueues.set(key, next);
    await next;
  }

  function broadcastAuditEntry(schoolId: string, entry: AuditLogEntry): void {
    const sid = normalizeSchoolId(schoolId);
    const data = `data: ${JSON.stringify(entry)}\n\n`;
    for (const client of sseClients) {
      if (client.schoolId !== sid) continue;
      try {
        client.res.write(data);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  function broadcastCollabEvent(
    schoolId: string,
    event: {
      type: 'DATA_UPDATED' | 'CHANGE_REQUEST_CREATED' | 'CHANGE_REQUEST_RESOLVED';
      module: string;
      summary: string;
    }
  ): void {
    const sid = normalizeSchoolId(schoolId);
    const payload = `data: ${JSON.stringify({ ...event, timestamp: new Date().toISOString() })}\n\n`;
    for (const client of collabSseClients) {
      if (client.schoolId !== sid) continue;
      try {
        client.res.write(payload);
      } catch {
        collabSseClients.delete(client);
      }
    }
  }

  async function createChangeRequest(params: {
    tenant: TenantRuntime;
    session: SessionPayload;
    type: ChangeRequestType;
    module: string;
    targetId: string;
    targetLabel: string;
    summary: string;
    diff?: ChangeRequestDiffItem[];
    payload?: Record<string, unknown>;
    req: express.Request;
  }): Promise<ChangeRequest> {
    const { tenant } = params;
    if (!Array.isArray(tenant.state.changeRequests)) tenant.state.changeRequests = [];
    const request: ChangeRequest = {
      id: `cr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      actionType: params.type,
      module: params.module,
      targetId: params.targetId,
      targetLabel: params.targetLabel,
      summary: params.summary,
      diff: params.diff || [],
      payload: params.payload,
      status: 'Menunggu',
      requestedById: params.session.userId,
      requestedByEmail: params.session.email,
      requestedByName: params.session.name,
      requestedByRole: params.session.role,
      requestedAt: new Date().toISOString(),
    };
    tenant.state.changeRequests = [request, ...tenant.state.changeRequests].slice(0, 300);
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: params.session.userId,
      userEmail: params.session.email,
      userName: params.session.name,
      role: params.session.role,
      action: 'CHANGE_REQUEST_CREATED',
      module: params.module,
      detail: `Usulan persetujuan (${params.type}): ${params.summary}`,
      status: 'ALERT',
      location: params.session.location,
      req: params.req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'CHANGE_REQUEST_CREATED',
      module: params.module,
      summary: params.summary,
    });
    return request;
  }

  function sanitizeSchoolPayload(body: Partial<SchoolProfile>, base: SchoolProfile): SchoolProfile {
    const nextLogoUrl =
      typeof body.logoUrl === 'string'
        ? body.logoUrl.trim() === ''
          ? ''
          : isSafeEmblemUrl(body.logoUrl)
            ? body.logoUrl.trim()
            : base.logoUrl
        : base.logoUrl;

    const nextLogoDinasUrl =
      typeof body.logoDinasUrl === 'string'
        ? body.logoDinasUrl.trim() === ''
          ? ''
          : isSafeEmblemUrl(body.logoDinasUrl)
            ? body.logoDinasUrl.trim()
            : base.logoDinasUrl || ''
        : base.logoDinasUrl || '';

    const rawLastLetterNumber =
      typeof body.nomorSuratTerakhir === 'string'
        ? body.nomorSuratTerakhir.trim().slice(0, 120)
        : base.nomorSuratTerakhir || '';

    const parsedSeqFromLastLetter = extractSequenceFromLetterNumber(rawLastLetterNumber);
    let nextLastSeq = Math.max(0, Math.min(999999, Math.floor(Number(base.nomorUrutSuratTerakhir) || 0)));
    if (body.nomorUrutSuratTerakhir !== undefined && body.nomorUrutSuratTerakhir !== null) {
      const n = Number(body.nomorUrutSuratTerakhir);
      nextLastSeq = Number.isFinite(n) ? Math.max(0, Math.min(999999, Math.floor(n))) : nextLastSeq;
    } else if (typeof body.nomorSuratTerakhir === 'string') {
      nextLastSeq = parsedSeqFromLastLetter ?? 0;
    }

    const merged: SchoolProfile = {
      ...base,
      ...body,
      nomorUrutSuratTerakhir: nextLastSeq,
      nomorSuratTerakhir: rawLastLetterNumber,
      logoUrl: nextLogoUrl,
      logoDinasUrl: nextLogoDinasUrl,
      showAksaraBali:
        typeof body.showAksaraBali === 'boolean'
          ? body.showAksaraBali
          : base.showAksaraBali !== false,
      updatedAt: new Date().toISOString(),
    };

    const kop = buildSchoolKopData(merged);
    return {
      ...merged,
      aksaraBaliInstansi: kop.aksaraPemda,
      aksaraBaliDinas: kop.aksaraDinas,
      aksaraBaliSekolah: kop.aksaraSekolah,
    };
  }

  function appendAuditLog(
    tenant: TenantRuntime,
    params: {
      userId: string;
      userEmail: string;
      userName: string;
      role: UserRole | 'unknown';
      action: string;
      module: string;
      detail: string;
      status: 'ALLOWED' | 'BLOCKED' | 'ALERT';
      location?: UserLocation;
      req: express.Request;
    }
  ): AuditLogEntry {
    const prevHash =
      tenant.state.auditLogs.length > 0
        ? tenant.state.auditLogs[0].entryHash
        : '00000000000000000000000000000000';

    const timestamp = new Date().toISOString();
    const id = `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const ipAddress =
      (params.req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      params.req.socket.remoteAddress ||
      '127.0.0.1';
    const userAgent = String(params.req.headers['user-agent'] || 'Unknown').slice(0, 120);

    const hashInput = `${tenant.schoolId}|${prevHash}|${timestamp}|${params.userEmail}|${params.action}|${params.status}|${params.detail}`;
    const entryHash = crypto.createHash('sha256').update(hashInput).digest('hex').slice(0, 32);

    const entry: AuditLogEntry = {
      id,
      timestamp,
      userId: params.userId,
      userEmail: params.userEmail,
      userName: params.userName,
      role: params.role,
      action: params.action,
      module: params.module,
      detail: params.detail,
      status: params.status,
      location: params.location,
      ipAddress,
      userAgent,
      prevHash,
      entryHash,
    };

    tenant.state.auditLogs = [entry, ...tenant.state.auditLogs].slice(0, 400);
    persistTenant(tenant).catch(() => {});
    broadcastAuditEntry(tenant.schoolId, entry);
    return entry;
  }

  async function generateAndSendWeeklyReport(
    recipientOverride?: string,
    schoolIdInput: string = DEFAULT_SCHOOL_ID
  ): Promise<WeeklyReportRecord> {
    const tenant = await ensureTenantHydrated(schoolIdInput);
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const logsInWindow = tenant.state.auditLogs.filter(
      (l) => new Date(l.timestamp).getTime() >= weekAgo.getTime()
    );

    const totalLogins = logsInWindow.filter((l) => l.action === 'LOGIN_VERIFIED').length;
    const blockedAttempts = logsInWindow.filter((l) => l.status === 'BLOCKED').length;
    const activeEmails = new Set(
      logsInWindow.filter((l) => l.status === 'ALLOWED').map((l) => l.userEmail)
    );

    const adminUser = tenant.state.users.find((u) => {
      if (u.role !== 'admin' || u.active === false) return false;
      // Avoid sending reports for an unclaimed non-primary school to the template placeholder admin email
      if (
        tenant.schoolId !== DEFAULT_SCHOOL_ID &&
        !tenant.state.adminCredentialsHash &&
        u.id === 'usr-admin'
      ) {
        return false;
      }
      return true;
    });
    const recipientEmail = (recipientOverride?.trim() || adminUser?.email || '').toLowerCase();

    const summaryText = [
      `Laporan Aktivitas Mingguan — ${tenant.state.school.namaSekolah} (Ruang: ${tenant.schoolId})`,
      `Periode: ${weekAgo.toLocaleDateString('id-ID')} s.d. ${now.toLocaleDateString('id-ID')}`,
      `Total Login Terverifikasi: ${totalLogins}`,
      `Total Aktivitas Tercatat: ${logsInWindow.length}`,
      `Pengguna Aktif Unik: ${activeEmails.size}`,
      `Percobaan Akses Diblokir (Tolak Lokasi/Izin): ${blockedAttempts}`,
      `Total Siswa: ${tenant.state.students.length} | Total Pegawai: ${tenant.state.staff.length} | Surat: ${tenant.state.letters.length}`,
    ].join('\n');

    let deliveryStatus: WeeklyReportRecord['deliveryStatus'] = 'Dilewati (Belum Ada Email Admin)';
    if (recipientEmail) {
      const sent = await sendEmailIfConfigured({
        to: recipientEmail,
        subject: `[Simpul Sekolah] Laporan Aktivitas Mingguan (${now.toLocaleDateString('id-ID')})`,
        text: summaryText,
        html: `<div style="font-family:sans-serif;padding:16px"><h2>${escapeHtml(tenant.state.school.namaSekolah)}</h2><pre>${escapeHtml(summaryText)}</pre></div>`,
      });
      deliveryStatus = sent
        ? 'Terkirim via SMTP'
        : 'Pratinjau Lokal (SMTP Belum Dikonfigurasi)';
    }

    const record: WeeklyReportRecord = {
      id: `rep-${crypto.randomUUID().slice(0, 12)}`,
      generatedAt: now.toISOString(),
      periodStart: weekAgo.toISOString(),
      periodEnd: now.toISOString(),
      recipientEmail,
      totalLogins,
      totalActions: logsInWindow.length,
      blockedAttempts,
      activeUsersCount: activeEmails.size,
      deliveryStatus,
      summaryText,
    };

    tenant.state.weeklyReports = [record, ...tenant.state.weeklyReports].slice(0, 30);
    tenant.state.lastWeeklyReportAt = now.toISOString();
    await persistTenant(tenant);
    return record;
  }

  function requireAuth(allowedRoles?: UserRole[]) {
    return async (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
      const authHeader = req.headers.authorization;
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
      if (!token) {
        res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk terlebih dahulu.' });
        return;
      }

      const session = verifySessionToken(token);
      if (!session) {
        res.status(401).json({ error: 'Token sesi kedaluwarsa atau tidak valid.' });
        return;
      }

      const tenant = await ensureTenantHydrated(session.schoolId);

      // Verify the user is still active and enforce their latest role (immediate revocation)
      const liveUser = tenant.state.users.find(
        (u) => u.id === session.userId || u.email.toLowerCase() === session.email.toLowerCase()
      );
      if (!liveUser || liveUser.active === false) {
        appendAuditLog(tenant, {
          userId: session.userId,
          userEmail: session.email,
          userName: session.name,
          role: session.role,
          action: 'ACCESS_BLOCKED_USER_REVOKED',
          module: 'Keamanan',
          detail: 'Akses ditolak karena akun pengguna sudah dinonaktifkan atau dihapus.',
          status: 'BLOCKED',
          location: session.location,
          req,
        });
        res.status(401).json({
          error: 'Akun Anda telah dinonaktifkan atau dihapus. Silakan hubungi Admin/Kepala Sekolah.',
        });
        return;
      }
      const effectiveSession: SessionPayload = {
        ...session,
        userId: liveUser.id,
        role: liveUser.role,
        name: liveUser.name,
      };

      if (!effectiveSession.consentGranted || !effectiveSession.location) {
        appendAuditLog(tenant, {
          userId: effectiveSession.userId,
          userEmail: effectiveSession.email,
          userName: effectiveSession.name,
          role: effectiveSession.role,
          action: 'ACCESS_BLOCKED_NO_CONSENT',
          module: 'Keamanan',
          detail: 'Akses ditolak karena pengguna tidak membagikan lokasi & catatan aktivitas.',
          status: 'BLOCKED',
          req,
        });
        res.status(403).json({
          error: 'Akses diblokir: berbagi lokasi dan pencatatan aktivitas wajib diaktifkan.',
        });
        return;
      }

      if (allowedRoles && !allowedRoles.includes(effectiveSession.role)) {
        appendAuditLog(tenant, {
          userId: effectiveSession.userId,
          userEmail: effectiveSession.email,
          userName: effectiveSession.name,
          role: effectiveSession.role,
          action: 'RBAC_DENIED',
          module: 'Otorisasi',
          detail: `Peran ${effectiveSession.role} mencoba mengakses endpoint terbatas.`,
          status: 'ALERT',
          location: effectiveSession.location,
          req,
        });
        res.status(403).json({ error: 'Hak akses tidak mencukupi untuk tindakan ini.' });
        return;
      }

      req.session = effectiveSession;
      next();
    };
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      encryptedVault: 'AES-256-GCM',
      multiTenantIsolation: true,
      databaseProvider: isPostgresConfigured() ? 'prisma-postgres' : 'local-vault',
      postgresConfigured: isPostgresConfigured(),
      rlsEnabled: isPostgresConfigured(),
      tursoConfigured: isTursoConfigured(),
      cloudinaryConfigured: isCloudinaryConfigured(),
      smtpConfigured: isSmtpConfigured(),
      twoFactorStore: isPostgresConfigured() ? 'prisma-postgres' : 'local-memory',
    });
  });

  app.get('/api/auth/bootstrap-status', async (req, res) => {
    const schoolCheck = resolveSchoolIdInput(req.query.schoolId);
    if (!schoolCheck.ok) {
      res.status(400).json({ error: schoolCheck.error });
      return;
    }
    const tenant = await ensureTenantHydrated(schoolCheck.schoolId);
    const hasClaimedAdmin = Boolean(tenant.state.adminCredentialsHash);
    res.json({
      schoolId: tenant.schoolId,
      requiresFirstRunClaim: !hasClaimedAdmin,
      smtpConfigured: isSmtpConfigured(),
      googleClientIdConfigured: Boolean(process.env.VITE_GOOGLE_CLIENT_ID),
      accountsHint: [],
    });
  });

  app.get('/api/github/release-assets', async (req, res) => {
    const schoolCheck = resolveSchoolIdInput(req.query.schoolId);
    const tenant = await ensureTenantHydrated(schoolCheck.ok ? schoolCheck.schoolId : DEFAULT_SCHOOL_ID);
    const result = await resolveGitHubReleaseAssets({
      repoInput: req.query.repo,
      schoolRepoUrl: tenant.state.school.githubRepoUrl,
      envRepo: process.env.VITE_GITHUB_REPO,
    });
    res.json(result);
  });

  app.get('/api/github/release-download', async (req, res) => {
    const schoolCheck = resolveSchoolIdInput(req.query.schoolId);
    const tenant = await ensureTenantHydrated(schoolCheck.ok ? schoolCheck.schoolId : DEFAULT_SCHOOL_ID);
    const target = await resolveGitHubDownloadTarget({
      repoInput: req.query.repo,
      schoolRepoUrl: tenant.state.school.githubRepoUrl,
      envRepo: process.env.VITE_GITHUB_REPO,
    });
    if (!target || !isAllowedGitHubDownloadUrl(target.fetchUrl)) {
      res.status(404).json({ error: 'Paket rilis GitHub belum tersedia untuk diunduh.' });
      return;
    }

    try {
      let upstream = await fetch(target.fetchUrl, {
        headers: target.headers,
        redirect: 'manual',
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location') || '';
        if (!isAllowedGitHubDownloadUrl(location)) {
          res.status(502).json({ error: 'URL pengalihan rilis GitHub tidak diizinkan.' });
          return;
        }
        // Signed GitHub release CDN URLs must be fetched without the Authorization header
        upstream = await fetch(location, { redirect: 'manual' });
      }

      if (!upstream.ok || !upstream.body) {
        res.status(502).json({ error: 'Gagal mengunduh berkas rilis dari GitHub.' });
        return;
      }

      const safeName = target.filename.replace(/[^A-Za-z0-9._-]/g, '_') || 'simpul-sekolah-assets.zip';
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'public, max-age=300');
      const arrayBuf = await upstream.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch {
      res.status(502).json({ error: 'Koneksi ke server rilis GitHub gagal.' });
    }
  });

  app.post('/api/auth/claim-admin', async (req, res) => {
    const { schoolId: rawSchoolId, email, passcode, consentGranted, location } = req.body as {
      schoolId?: string;
      email?: string;
      passcode?: string;
      consentGranted?: boolean;
      location?: UserLocation;
    };
    const schoolCheck = resolveSchoolIdInput(rawSchoolId);
    if (!schoolCheck.ok) {
      res.status(400).json({ error: schoolCheck.error });
      return;
    }
    const tenant = await ensureTenantHydrated(schoolCheck.schoolId);

    if (tenant.state.adminCredentialsHash) {
      res.status(409).json({
        error: `Kredensial admin untuk ruang sekolah "${tenant.schoolId}" sudah diklaim sebelumnya.`,
      });
      return;
    }

    if (!consentGranted || !location || typeof location.latitude !== 'number') {
      appendAuditLog(tenant, {
        userId: 'anonymous',
        userEmail: email || 'unknown',
        userName: 'Pengguna Baru',
        role: 'unknown',
        action: 'BLOCKED_REFUSED_LOCATION',
        module: 'Keamanan',
        detail: 'Pengguna menolak berbagi lokasi/aktivitas saat klaim admin.',
        status: 'BLOCKED',
        req,
      });
      res.status(403).json({
        error: 'Akses diblokir: Anda wajib menyetujui pencatatan lokasi, login, dan aktivitas.',
      });
      return;
    }

    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail.includes('@') || !passcode || passcode.length < 6) {
      res.status(400).json({ error: 'Email Google valid dan sandi minimal 6 karakter wajib diisi.' });
      return;
    }

    // Keep admin claim pending until 2FA email ownership is verified (prevents unverified takeover)
    const hash = hashSecret(passcode);
    const existingAdmin = tenant.state.users.find((u) => u.email.toLowerCase() === cleanEmail);
    const adminUserId = existingAdmin?.id || `usr-${crypto.randomUUID().slice(0, 12)}`;
    const adminUserName = existingAdmin?.name || 'Kepala Sekolah / Admin Utama';

    const otp = String(crypto.randomInt(100000, 999999));
    const challengeId = crypto.randomUUID();
    const encryptedEnvelope = createEncrypted2FACode(tenant.schoolId, cleanEmail, otp);

    const challengeObj: Pending2FAChallenge = {
      challengeId,
      schoolId: tenant.schoolId,
      email: cleanEmail,
      userId: adminUserId,
      role: 'admin',
      name: adminUserName,
      otpHash: crypto.createHash('sha256').update(otp).digest('hex'),
      encryptedEnvelope,
      location,
      consentGranted: true,
      expiresAt: Date.now() + 5 * 60 * 1000,
      attempts: 0,
      pendingAdminClaim: {
        passwordHash: hash,
      },
    };
    const emailContent = build2FAEmailContent({ otp, purpose: 'claim' });
    const smtpStatus = await sendEmailWithStatus({
      to: cleanEmail,
      ...emailContent,
    });
    if (smtpStatus === 'send_failed') {
      appendAuditLog(tenant, {
        userId: adminUserId,
        userEmail: cleanEmail,
        userName: adminUserName,
        role: 'admin',
        action: 'ADMIN_CLAIM_SMTP_FAILED',
        module: 'Autentikasi',
        detail: `Pengiriman kode OTP klaim admin ke ${cleanEmail} gagal (SMTP).`,
        status: 'ALERT',
        location,
        req,
      });
      res.status(503).json({
        error: 'Gagal mengirim kode OTP 2FA melalui email. Silakan coba beberapa saat lagi.',
        sentViaSmtp: false,
        smtpStatus,
      });
      return;
    }

    const savedInPostgres = await save2FAChallengePostgres(
      challengeId,
      cleanEmail,
      encryptSchoolVaultPayload(tenant.schoolId, challengeObj),
      challengeObj.expiresAt,
      tenant.schoolId
    );
    if (!savedInPostgres) {
      pending2FAMemory.set(challengeId, challengeObj);
    }

    const sentViaSmtp = smtpStatus === 'sent';
    appendAuditLog(tenant, {
      userId: adminUserId,
      userEmail: cleanEmail,
      userName: adminUserName,
      role: 'admin',
      action: 'ADMIN_CLAIM_2FA_SENT',
      module: 'Autentikasi',
      detail: `Kode enkripsi 2FA diterbitkan untuk verifikasi klaim admin ruang "${tenant.schoolId}".`,
      status: 'ALLOWED',
      location,
      req,
    });

    res.json({
      schoolId: tenant.schoolId,
      challengeId,
      email: cleanEmail,
      sentViaSmtp,
      smtpStatus,
      encryptedEnvelope,
      previewOtp: smtpStatus === 'unconfigured' ? otp : undefined,
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const {
      schoolId: rawSchoolId,
      email,
      identifier,
      passcode,
      googleIdToken,
      googleAccessToken,
      consentGranted,
      location,
    } = req.body as {
      schoolId?: string;
      email?: string;
      identifier?: string;
      passcode?: string;
      googleIdToken?: string;
      googleAccessToken?: string;
      consentGranted?: boolean;
      location?: UserLocation;
    };

    const schoolCheck = resolveSchoolIdInput(rawSchoolId);
    if (!schoolCheck.ok) {
      res.status(400).json({ error: schoolCheck.error });
      return;
    }
    const tenant = await ensureTenantHydrated(schoolCheck.schoolId);

    const cleanIdentifier = (identifier || email || '').trim().toLowerCase();

    if (!consentGranted || !location || typeof location.latitude !== 'number') {
      appendAuditLog(tenant, {
        userId: 'anonymous',
        userEmail: cleanIdentifier || 'tidak-diketahui',
        userName: 'Pengguna',
        role: 'unknown',
        action: 'LOGIN_BLOCKED_NO_LOCATION',
        module: 'Keamanan',
        detail: 'Pengguna mencoba masuk tanpa izin berbagi lokasi, login, dan aktivitas.',
        status: 'BLOCKED',
        req,
      });
      res.status(403).json({
        error: 'Akses diblokir oleh kebijakan keamanan: wajib berbagi lokasi & catatan aktivitas.',
      });
      return;
    }

    let verifiedEmail = cleanIdentifier;

    if (googleIdToken) {
      try {
        const gRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(googleIdToken)}`
        );
        if (!gRes.ok) {
          res.status(401).json({ error: 'Token Google Email tidak valid.' });
          return;
        }
        const gData = (await gRes.json()) as {
          email?: string;
          email_verified?: string | boolean;
          aud?: string;
        };
        const expectedAud = process.env.VITE_GOOGLE_CLIENT_ID?.trim();
        if (expectedAud && gData.aud !== expectedAud) {
          res.status(401).json({ error: 'Token Google tidak ditujukan untuk aplikasi ini.' });
          return;
        }
        const isVerified = gData.email_verified === 'true' || gData.email_verified === true;
        if (!gData.email || !isVerified) {
          res.status(401).json({ error: 'Email Google belum terverifikasi.' });
          return;
        }
        verifiedEmail = gData.email.toLowerCase();
      } catch {
        res.status(502).json({ error: 'Gagal memverifikasi token Google.' });
        return;
      }
    } else if (googleAccessToken) {
      try {
        const gRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${googleAccessToken}` },
        });
        if (!gRes.ok) {
          res.status(401).json({ error: 'Sesi Google OAuth tidak valid.' });
          return;
        }
        const gData = (await gRes.json()) as { email?: string; email_verified?: boolean };
        if (!gData.email || !gData.email_verified) {
          res.status(401).json({ error: 'Email Google belum terverifikasi.' });
          return;
        }
        verifiedEmail = gData.email.toLowerCase();
      } catch {
        res.status(502).json({ error: 'Gagal memverifikasi akun Google.' });
        return;
      }
    }

    let user = tenant.state.users.find(
      (u) => u.email.toLowerCase() === verifiedEmail || u.id.toLowerCase() === verifiedEmail
    );
    if (!user && !googleIdToken && !googleAccessToken) {
      const roleMatches = tenant.state.users.filter(
        (u) => u.role.toLowerCase() === verifiedEmail
      );
      if (roleMatches.length > 1) {
        res.status(400).json({
          error: `Terdapat ${roleMatches.length} akun dengan peran "${verifiedEmail}". Silakan masuk menggunakan alamat email atau ID pengguna spesifik Anda.`,
        });
        return;
      }
      user = roleMatches[0];
    }
    if (!user) {
      appendAuditLog(tenant, {
        userId: 'unknown',
        userEmail: verifiedEmail || 'unknown',
        userName: 'Belum Terdaftar',
        role: 'unknown',
        action: 'LOGIN_UNREGISTERED_REDIRECT',
        module: 'Autentikasi',
        detail: `Akun ${verifiedEmail || '(kosong)'} tidak terdaftar di ruang "${tenant.schoolId}"; diarahkan ke pendaftaran mandiri.`,
        status: 'ALERT',
        location,
        req,
      });
      res.status(404).json({
        error: `ID Pengguna / Email belum terdaftar pada ruang sekolah "${tenant.schoolId}". Silakan daftarkan akun baru.`,
        accountNotRegistered: true,
        suggestedIdentifier: verifiedEmail,
      });
      return;
    }

    if (!user.active) {
      appendAuditLog(tenant, {
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        role: user.role,
        action: 'LOGIN_REJECTED_DISABLED',
        module: 'Autentikasi',
        detail: `Akun ${verifiedEmail} dinonaktifkan oleh Admin.`,
        status: 'BLOCKED',
        location,
        req,
      });
      res.status(401).json({ error: 'Akun ini telah dinonaktifkan oleh Admin.' });
      return;
    }

    verifiedEmail = user.email.toLowerCase();

    if (!googleIdToken && !googleAccessToken) {
      if (!passcode) {
        res.status(400).json({ error: 'Kata sandi keamanan wajib diisi.' });
        return;
      }
      const storedUserHash =
        tenant.state.userPasswords[verifiedEmail] ||
        (user.role === 'admin' ? tenant.state.adminCredentialsHash : undefined);

      const validPass = storedUserHash ? verifySecret(passcode, storedUserHash) : false;

      if (!validPass) {
        appendAuditLog(tenant, {
          userId: user.id,
          userEmail: user.email,
          userName: user.name,
          role: user.role,
          action: 'LOGIN_WRONG_PASSCODE',
          module: 'Autentikasi',
          detail: 'Percobaan login dengan sandi tidak cocok.',
          status: 'ALERT',
          location,
          req,
        });
        res.status(401).json({ error: 'Email atau kata sandi keamanan salah.' });
        return;
      }
    }

    const otp = String(crypto.randomInt(100000, 999999));
    const challengeId = crypto.randomUUID();
    const encryptedEnvelope = createEncrypted2FACode(tenant.schoolId, user.email, otp);

    const challengeObj: Pending2FAChallenge = {
      challengeId,
      schoolId: tenant.schoolId,
      email: user.email,
      userId: user.id,
      role: user.role,
      name: user.name,
      otpHash: crypto.createHash('sha256').update(otp).digest('hex'),
      encryptedEnvelope,
      location,
      consentGranted: true,
      expiresAt: Date.now() + 5 * 60 * 1000,
      attempts: 0,
    };
    const emailContent = build2FAEmailContent({ otp, purpose: 'login' });
    const smtpStatus = await sendEmailWithStatus({
      to: user.email,
      ...emailContent,
    });
    if (smtpStatus === 'send_failed') {
      appendAuditLog(tenant, {
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        role: user.role,
        action: 'LOGIN_2FA_SMTP_FAILED',
        module: 'Autentikasi',
        detail: `Gagal mengirim kode OTP 2FA ke ${user.email} (SMTP).`,
        status: 'ALERT',
        location,
        req,
      });
      res.status(503).json({
        error: 'Gagal mengirim kode OTP 2FA melalui email. Silakan coba beberapa saat lagi.',
        sentViaSmtp: false,
        smtpStatus,
      });
      return;
    }

    const savedInPostgres = await save2FAChallengePostgres(
      challengeId,
      user.email,
      encryptSchoolVaultPayload(tenant.schoolId, challengeObj),
      challengeObj.expiresAt,
      tenant.schoolId
    );
    if (!savedInPostgres) {
      pending2FAMemory.set(challengeId, challengeObj);
    }

    const sentViaSmtp = smtpStatus === 'sent';
    appendAuditLog(tenant, {
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      role: user.role,
      action: '2FA_CHALLENGE_ISSUED',
      module: 'Autentikasi',
      detail: `Kode enkripsi 2FA dikirim ke ${user.email} (ruang "${tenant.schoolId}").`,
      status: 'ALLOWED',
      location,
      req,
    });

    res.json({
      schoolId: tenant.schoolId,
      challengeId,
      email: user.email,
      sentViaSmtp,
      smtpStatus,
      encryptedEnvelope,
      previewOtp: smtpStatus === 'unconfigured' ? otp : undefined,
      isNewRegistration: false,
    });
  });

  app.post('/api/auth/register', async (req, res) => {
    const { schoolId: rawSchoolId, identifier, email, password, confirmPassword, consentGranted, location } =
      req.body as {
        schoolId?: string;
        identifier?: string;
        email?: string;
        password?: string;
        confirmPassword?: string;
        consentGranted?: boolean;
        location?: UserLocation;
      };

    const schoolCheck = resolveSchoolIdInput(rawSchoolId);
    if (!schoolCheck.ok) {
      res.status(400).json({ error: schoolCheck.error });
      return;
    }
    const tenant = await ensureTenantHydrated(schoolCheck.schoolId);

    const cleanIdentifier = (identifier || email || '').trim().toLowerCase();

    if (!consentGranted || !location || typeof location.latitude !== 'number') {
      appendAuditLog(tenant, {
        userId: 'anonymous',
        userEmail: cleanIdentifier || 'tidak-diketahui',
        userName: 'Calon Pengguna',
        role: 'unknown',
        action: 'REGISTER_BLOCKED_NO_LOCATION',
        module: 'Keamanan',
        detail: 'Percobaan daftar akun baru tanpa persetujuan berbagi lokasi & aktivitas.',
        status: 'BLOCKED',
        req,
      });
      res.status(403).json({
        error: 'Akses diblokir oleh kebijakan keamanan: wajib berbagi lokasi & catatan aktivitas.',
      });
      return;
    }

    if (!cleanIdentifier || cleanIdentifier.length < 3 || /\s/.test(cleanIdentifier)) {
      res.status(400).json({ error: 'ID Pengguna / Email minimal 3 karakter dan tidak boleh mengandung spasi.' });
      return;
    }

    if (!password || password.trim().length < 6) {
      res.status(400).json({ error: 'Kata sandi wajib diisi minimal 6 karakter non-spasi.' });
      return;
    }

    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Kata sandi dan pengulangan kata sandi tidak sama.' });
      return;
    }

    if (isSmtpConfigured() && !cleanIdentifier.includes('@')) {
      res.status(400).json({ error: 'Harap gunakan alamat Email yang valid untuk menerima kode 2FA.' });
      return;
    }

    const existingUser = tenant.state.users.find(
      (u) =>
        u.email.toLowerCase() === cleanIdentifier ||
        u.id.toLowerCase() === cleanIdentifier ||
        u.role.toLowerCase() === cleanIdentifier
    );
    if (existingUser) {
      res.status(409).json({
        error: `ID Pengguna / Email sudah terdaftar di ruang sekolah "${tenant.schoolId}". Silakan masuk melalui halaman login.`,
      });
      return;
    }

    const rawLocalPart = cleanIdentifier.includes('@')
      ? cleanIdentifier.split('@')[0]
      : cleanIdentifier;
    const displayName =
      rawLocalPart
        .replace(/[._-]+/g, ' ')
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase()) || 'Pengguna Baru';

    const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const otp = String(crypto.randomInt(100000, 999999));
    const challengeId = crypto.randomUUID();
    const encryptedEnvelope = createEncrypted2FACode(tenant.schoolId, cleanIdentifier, otp);

    const challengeObj: Pending2FAChallenge = {
      challengeId,
      schoolId: tenant.schoolId,
      email: cleanIdentifier,
      userId,
      role: 'guru',
      name: displayName,
      otpHash: crypto.createHash('sha256').update(otp).digest('hex'),
      encryptedEnvelope,
      location,
      consentGranted: true,
      expiresAt: Date.now() + 5 * 60 * 1000,
      attempts: 0,
      pendingRegistration: {
        passwordHash: hashSecret(password),
      },
    };

    const regEmailContent = build2FAEmailContent({ otp, purpose: 'register' });
    const smtpStatus: SmtpStatus = cleanIdentifier.includes('@')
      ? await sendEmailWithStatus({
          to: cleanIdentifier,
          ...regEmailContent,
        })
      : 'unconfigured';
    if (smtpStatus === 'send_failed') {
      appendAuditLog(tenant, {
        userId,
        userEmail: cleanIdentifier,
        userName: displayName,
        role: 'guru',
        action: 'REGISTER_2FA_SMTP_FAILED',
        module: 'Autentikasi',
        detail: `Gagal mengirim kode OTP pendaftaran ke ${cleanIdentifier} (SMTP).`,
        status: 'ALERT',
        location,
        req,
      });
      res.status(503).json({
        error: 'Gagal mengirim kode OTP 2FA melalui email. Silakan coba beberapa saat lagi.',
        sentViaSmtp: false,
        smtpStatus,
      });
      return;
    }

    const savedInPostgres = await save2FAChallengePostgres(
      challengeId,
      cleanIdentifier,
      encryptSchoolVaultPayload(tenant.schoolId, challengeObj),
      challengeObj.expiresAt,
      tenant.schoolId
    );
    if (!savedInPostgres) {
      pending2FAMemory.set(challengeId, challengeObj);
    }

    const sentViaSmtp = smtpStatus === 'sent';
    appendAuditLog(tenant, {
      userId,
      userEmail: cleanIdentifier,
      userName: displayName,
      role: 'guru',
      action: 'REGISTER_2FA_ISSUED',
      module: 'Autentikasi',
      detail: `Kode 2FA pendaftaran akun baru diterbitkan untuk ${cleanIdentifier} (ruang "${tenant.schoolId}").`,
      status: 'ALLOWED',
      location,
      req,
    });

    res.json({
      schoolId: tenant.schoolId,
      challengeId,
      email: cleanIdentifier,
      sentViaSmtp,
      smtpStatus,
      encryptedEnvelope,
      previewOtp: smtpStatus === 'unconfigured' ? otp : undefined,
      isNewRegistration: true,
    });
  });

  app.post('/api/auth/2fa/verify', async (req, res) => {
    const { schoolId: rawSchoolId, challengeId, otp } = req.body as {
      schoolId?: string;
      challengeId?: string;
      otp?: string;
    };
    if (!challengeId || !otp) {
      res.status(400).json({ error: 'Challenge ID dan kode OTP wajib diisi.' });
      return;
    }

    const schoolCheck = resolveSchoolIdInput(rawSchoolId);
    if (!schoolCheck.ok) {
      res.status(400).json({ error: schoolCheck.error });
      return;
    }
    const hintSchoolId = schoolCheck.schoolId;

    let challenge: Pending2FAChallenge | undefined;

    if (isPostgresConfigured()) {
      const pgEnc = await consume2FAChallengePostgres(challengeId, hintSchoolId);
      if (pgEnc) {
        try {
          challenge = decryptSchoolVaultPayload<Pending2FAChallenge>(hintSchoolId, pgEnc);
        } catch {
          challenge = undefined;
        }
      }
    }

    if (!challenge) {
      const mem = pending2FAMemory.get(challengeId);
      if (mem) {
        if (rawSchoolId && normalizeSchoolId(mem.schoolId) !== hintSchoolId) {
          res.status(401).json({ error: 'Kode verifikasi tidak cocok dengan ruang sekolah yang dipilih.' });
          return;
        }
        challenge = mem;
        pending2FAMemory.delete(challengeId);
      }
    }

    if (!challenge || Date.now() > challenge.expiresAt) {
      res.status(401).json({ error: 'Sesi verifikasi 2FA kedaluwarsa. Silakan ulangi login.' });
      return;
    }

    const tenant = await ensureTenantHydrated(challenge.schoolId);

    const MAX_2FA_ATTEMPTS = 3;
    const incomingHash = crypto.createHash('sha256').update(otp.trim()).digest('hex');
    const a = Buffer.from(incomingHash);
    const b = Buffer.from(challenge.otpHash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      const nextAttempts = (challenge.attempts || 0) + 1;
      const remaining = Math.max(0, MAX_2FA_ATTEMPTS - nextAttempts);
      if (remaining > 0) {
        const retryChallenge: Pending2FAChallenge = {
          ...challenge,
          attempts: nextAttempts,
        };
        const savedRetry = await save2FAChallengePostgres(
          challenge.challengeId,
          challenge.email,
          encryptSchoolVaultPayload(challenge.schoolId, retryChallenge),
          challenge.expiresAt,
          challenge.schoolId
        );
        if (!savedRetry) {
          pending2FAMemory.set(challenge.challengeId, retryChallenge);
        }
      }

      appendAuditLog(tenant, {
        userId: challenge.userId,
        userEmail: challenge.email,
        userName: challenge.name,
        role: challenge.role,
        action: remaining > 0 ? '2FA_INVALID_CODE' : '2FA_MAX_ATTEMPTS_EXCEEDED',
        module: 'Autentikasi',
        detail:
          remaining > 0
            ? `Kode verifikasi 2FA salah (percobaan ${nextAttempts}/${MAX_2FA_ATTEMPTS}).`
            : `Batas ${MAX_2FA_ATTEMPTS} percobaan kode 2FA terlampaui; sesi dihanguskan.`,
        status: 'ALERT',
        location: challenge.location,
        req,
      });
      res.status(401).json({
        error:
          remaining > 0
            ? `Kode enkripsi 2FA tidak valid. Sisa percobaan: ${remaining}.`
            : 'Batas percobaan kode 2FA habis. Silakan ulangi login.',
      });
      return;
    }

    if (challenge.pendingAdminClaim) {
      if (tenant.state.adminCredentialsHash) {
        res.status(409).json({
          error: 'Akun Admin Utama untuk ruang sekolah ini sudah aktif.',
        });
        return;
      }
      tenant.state.adminCredentialsHash = challenge.pendingAdminClaim.passwordHash;
      tenant.state.userPasswords[challenge.email.toLowerCase()] =
        challenge.pendingAdminClaim.passwordHash;

      let adminUser = tenant.state.users.find(
        (u) => u.email.toLowerCase() === challenge.email.toLowerCase()
      );
      if (!adminUser) {
        adminUser = {
          id: challenge.userId,
          name: challenge.name,
          email: challenge.email,
          role: 'admin',
          avatarInitials: challenge.email.slice(0, 2).toUpperCase(),
          active: true,
          lastLoginAt: new Date().toISOString(),
          lastLocation: challenge.location,
          createdAt: new Date().toISOString(),
        };
        tenant.state.users.unshift(adminUser);
      } else {
        adminUser.role = 'admin';
        adminUser.lastLoginAt = new Date().toISOString();
        adminUser.lastLocation = challenge.location;
      }
      await persistTenant(tenant);
    } else if (challenge.pendingRegistration) {
      const duplicate = tenant.state.users.find(
        (u) =>
          u.email.toLowerCase() === challenge.email.toLowerCase() ||
          u.id.toLowerCase() === challenge.userId.toLowerCase()
      );
      if (duplicate) {
        res.status(409).json({
          error: 'Akun ini sudah terdaftar. Silakan masuk melalui halaman login.',
        });
        return;
      }

      const initials =
        challenge.name
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() || '')
          .join('') || challenge.email.slice(0, 2).toUpperCase();

      const newUser: UserAccount = {
        id: challenge.userId,
        name: challenge.name,
        email: challenge.email,
        role: challenge.role,
        avatarInitials: initials,
        active: true,
        lastLoginAt: new Date().toISOString(),
        lastLocation: challenge.location,
        createdAt: new Date().toISOString(),
      };
      tenant.state.users.push(newUser);
      tenant.state.userPasswords[challenge.email.toLowerCase()] = challenge.pendingRegistration.passwordHash;
      await persistTenant(tenant);
    } else {
      const user = tenant.state.users.find((u) => u.id === challenge.userId);
      if (user) {
        user.lastLoginAt = new Date().toISOString();
        user.lastLocation = challenge.location;
        await persistTenant(tenant);
      }
    }

    const token = signSessionToken({
      userId: challenge.userId,
      email: challenge.email,
      name: challenge.name,
      role: challenge.role,
      schoolId: tenant.schoolId,
      location: challenge.location,
      consentGranted: true,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });

    appendAuditLog(tenant, {
      userId: challenge.userId,
      userEmail: challenge.email,
      userName: challenge.name,
      role: challenge.role,
      action: challenge.pendingAdminClaim
        ? 'ADMIN_CLAIM_2FA_VERIFIED'
        : challenge.pendingRegistration
          ? 'REGISTER_2FA_VERIFIED'
          : 'LOGIN_VERIFIED',
      module: 'Autentikasi',
      detail: challenge.pendingAdminClaim
        ? `Klaim Admin Utama + verifikasi 2FA terkonfirmasi untuk ${challenge.email} di ruang "${tenant.schoolId}".`
        : challenge.pendingRegistration
          ? `Pendaftaran mandiri + verifikasi 2FA terkonfirmasi untuk ${challenge.email} di ruang "${tenant.schoolId}" (${challenge.location.latitude.toFixed(4)}, ${challenge.location.longitude.toFixed(4)}).`
          : `Login + 2FA terverifikasi di ruang "${tenant.schoolId}" (${challenge.location.latitude.toFixed(4)}, ${challenge.location.longitude.toFixed(4)}).`,
      status: 'ALLOWED',
      location: challenge.location,
      req,
    });

    res.json({
      token,
      user: {
        id: challenge.userId,
        email: challenge.email,
        name: challenge.name,
        role: challenge.role,
        schoolId: tenant.schoolId,
        location: challenge.location,
      },
    });
  });

  app.post('/api/security/blocked-attempt', async (req, res) => {
    const { schoolId: rawSchoolId, email, reason } = req.body as {
      schoolId?: string;
      email?: string;
      reason?: string;
    };
    const schoolCheck = resolveSchoolIdInput(rawSchoolId);
    const tenant = await ensureTenantHydrated(schoolCheck.ok ? schoolCheck.schoolId : DEFAULT_SCHOOL_ID);
    const entry = appendAuditLog(tenant, {
      userId: 'blocked',
      userEmail: (email || 'anonim@pengunjung').trim(),
      userName: 'Pengguna Diblokir',
      role: 'unknown',
      action: 'BLOCKED_USER_REFUSED_TRACKING',
      module: 'Keamanan',
      detail: reason || 'Menolak berbagi lokasi GPS, catatan login, dan log aksi.',
      status: 'BLOCKED',
      req,
    });
    res.status(201).json({ recorded: true, entry });
  });

  app.post('/api/media/cloudinary-sign', requireAuth(), (req: AuthedRequest, res) => {
    if (!isCloudinaryConfigured()) {
      res.json({ configured: false });
      return;
    }
    const { folder } = (req.body || {}) as { folder?: string };
    const cleanFolder = (folder || 'simpul-sekolah').replace(/[^a-zA-Z0-9/_-]/g, '');
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryUpload({
      folder: cleanFolder,
      timestamp,
      apiSecret: process.env.CLOUDINARY_API_SECRET!,
    });
    res.json({
      configured: true,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      timestamp,
      folder: cleanFolder,
      signature,
    });
  });

  app.get('/api/data/snapshot', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);

    // When Prisma Postgres is connected, query directly under the caller's SQL RLS context
    // so PostgreSQL itself enforces per-role row visibility (Lapis 2 defense in depth).
    if (isPostgresConfigured()) {
      try {
        const rlsSnapshot = await loadAuthorizedSnapshotFromPostgres({
          userId: s.userId,
          role: s.role,
          email: s.email,
          schoolId: s.schoolId,
        });
        if (rlsSnapshot) {
          res.json({
            ...sanitizeSnapshotForRole(
              {
                schoolId: s.schoolId,
                ...rlsSnapshot,
                changeRequests: Array.isArray(rlsSnapshot.changeRequests)
                  ? rlsSnapshot.changeRequests
                  : tenant.state.changeRequests,
              },
              s.role,
              s.email
            ),
            schoolId: s.schoolId,
          });
          return;
        }
      } catch (err) {
        console.error('Prisma Postgres RLS snapshot fallback:', err);
      }
    }

    res.json({
      ...sanitizeSnapshotForRole(
        {
          schoolId: s.schoolId,
          school: tenant.state.school,
          students: tenant.state.students,
          staff: tenant.state.staff,
          letters: tenant.state.letters,
          inventory: tenant.state.inventory,
          finance: tenant.state.finance,
          users: tenant.state.users,
          auditLogs: tenant.state.auditLogs,
          weeklyReports: tenant.state.weeklyReports,
          changeRequests: Array.isArray(tenant.state.changeRequests) ? tenant.state.changeRequests : [],
        },
        s.role,
        s.email
      ),
      schoolId: s.schoolId,
    });
  });

  app.get('/api/change-requests', requireAuth(), (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const all = Array.isArray(tenant.state.changeRequests) ? tenant.state.changeRequests : [];
    const scoped =
      s.role === 'admin'
        ? all
        : all.filter((cr) => cr.requestedByEmail.toLowerCase() === s.email.toLowerCase());
    res.json(scoped);
  });

  app.post('/api/change-requests', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const body = (req.body || {}) as {
      type?: ChangeRequestType;
      module?: string;
      targetId?: string;
      targetLabel?: string;
      summary?: string;
    };
    if (body.type !== 'SENSITIVE_ACCESS' || !body.module || !body.targetId || !body.targetLabel) {
      res.status(400).json({ error: 'Permintaan akses data sensitif tidak lengkap.' });
      return;
    }
    const cleanModule = String(body.module).trim().slice(0, 60);
    const cleanTargetId = String(body.targetId).trim().slice(0, 80);
    const cleanTargetLabel = String(body.targetLabel).trim().slice(0, 120);
    const cleanSummary = String(
      body.summary || `Meminta izin melihat data sensitif ${cleanTargetLabel} (${cleanModule}).`
    )
      .trim()
      .slice(0, 240);

    const request = await createChangeRequest({
      tenant,
      session: s,
      type: 'SENSITIVE_ACCESS',
      module: cleanModule,
      targetId: cleanTargetId,
      targetLabel: cleanTargetLabel,
      summary: cleanSummary,
      req,
    });
    res.status(202).json({
      status: 'pending_approval',
      message: 'Permintaan akses data sensitif telah dikirim untuk persetujuan Admin/Kepala Sekolah.',
      request,
    });
  });

  app.put('/api/school', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const body = (req.body || {}) as Partial<SchoolProfile>;
    const updated = sanitizeSchoolPayload(body, tenant.state.school);

    if (shouldRequireAdminApproval(s.role, 'UPDATE_SCHOOL')) {
      const diff = buildDiffSummary(
        tenant.state.school as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>,
        SCHOOL_DIFF_LABELS
      );
      if (diff.length === 0) {
        res.json(tenant.state.school);
        return;
      }
      const request = await createChangeRequest({
      tenant,
        session: s,
        type: 'UPDATE_SCHOOL',
        module: 'Data Sekolah',
        targetId: updated.npsn || 'school-profile',
        targetLabel: updated.namaSekolah || 'Profil & Kop Sekolah',
        summary: `Usulan pembaruan ${diff.length} bagian pada profil & kop surat ${updated.namaSekolah}.`,
        diff,
        payload: updated as unknown as Record<string, unknown>,
        req,
      });
      res.status(202).json({
        status: 'pending_approval',
        message: 'Usulan perubahan profil & kop sekolah dikirim untuk persetujuan Admin/Kepala Sekolah.',
        request,
      });
      return;
    }

    tenant.state.school = updated;
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'UPDATE_SCHOOL_PROFILE',
      module: 'Data Sekolah',
      detail: `Memperbarui profil & kop surat ${updated.namaSekolah}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Data Sekolah',
      summary: `Profil & kop surat ${updated.namaSekolah} diperbarui.`,
    });
    res.json(updated);
  });

  app.post('/api/students', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const body = req.body as Partial<Student>;
    if (!body.nama || !body.nisn || !body.tanggalLahir) {
      res.status(400).json({ error: 'Nama, NISN, dan Tanggal Lahir wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: Student = {
      id: `stu-${crypto.randomUUID().slice(0, 12)}`,
      nama: body.nama.trim(),
      nisn: body.nisn.trim(),
      nik: (body.nik || '').trim(),
      jenisKelamin: body.jenisKelamin === 'P' ? 'P' : 'L',
      tempatLahir: (body.tempatLahir || 'Denpasar').trim(),
      tanggalLahir: body.tanggalLahir,
      agama: body.agama || 'Hindu',
      kelas: body.kelas || '1',
      rombel: body.rombel || '1A',
      alamat: (body.alamat || '').trim(),
      namaWali: (body.namaWali || '').trim(),
      teleponWali: (body.teleponWali || '').trim(),
      photoUrl: body.photoUrl || undefined,
      statusDapodik: body.statusDapodik || 'Terverifikasi',
      encryptedPayloadNote: body.encryptedPayloadNote,
      createdAt: now,
      updatedAt: now,
    };
    tenant.state.students = [created, ...tenant.state.students];
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'CREATE_STUDENT',
      module: 'Data Siswa',
      detail: `Menambah siswa ${created.nama} (NISN ${created.nisn}).`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Data Siswa',
      summary: `Siswa baru ditambahkan: ${created.nama}.`,
    });
    res.status(201).json(
      s.role === 'admin'
        ? created
        : sanitizeSnapshotForRole(
            {
              school: tenant.state.school,
              students: [created],
              staff: [],
              letters: [],
              inventory: [],
              finance: [],
              users: [],
              auditLogs: [],
              weeklyReports: [],
              changeRequests: [],
            },
            s.role,
            s.email
          ).students[0]
    );
  });

  app.post('/api/students/import', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const rows = (req.body as { rows?: Array<Partial<Student>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor siswa wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;
    let skippedExistingCount = 0;

    for (const row of rows) {
      const nama = (row.nama || '').trim();
      const nisn = (row.nisn || '').trim();
      if (!nama || !nisn) continue;
      const cleanNik = (row.nik || '').trim();

      const existingIdx = tenant.state.students.findIndex(
        (st) => st.nisn.trim() === nisn || (cleanNik !== '' && st.nik.trim() === cleanNik)
      );

      if (existingIdx >= 0) {
        if (s.role !== 'admin') {
          skippedExistingCount += 1;
          continue;
        }
        const cur = tenant.state.students[existingIdx];
        tenant.state.students[existingIdx] = {
          ...cur,
          nama,
          nisn,
          nik: cleanNik || cur.nik,
          jenisKelamin: row.jenisKelamin === 'P' ? 'P' : 'L',
          tempatLahir: (row.tempatLahir || cur.tempatLahir || 'Denpasar').trim(),
          tanggalLahir: row.tanggalLahir || cur.tanggalLahir,
          agama: (row.agama || cur.agama || 'Hindu').trim(),
          kelas: (row.kelas || cur.kelas || '1').trim(),
          rombel: (row.rombel || cur.rombel || '1A').trim(),
          alamat: (row.alamat ?? cur.alamat).trim(),
          namaWali: (row.namaWali ?? cur.namaWali).trim(),
          teleponWali: (row.teleponWali ?? cur.teleponWali).trim(),
          statusDapodik: row.statusDapodik || cur.statusDapodik,
          updatedAt: now,
        };
        updatedCount += 1;
      } else {
        const created: Student = {
          id: `stu-${crypto.randomUUID().slice(0, 8)}`,
          nama,
          nisn,
          nik: cleanNik,
          jenisKelamin: row.jenisKelamin === 'P' ? 'P' : 'L',
          tempatLahir: (row.tempatLahir || 'Denpasar').trim(),
          tanggalLahir: row.tanggalLahir || '2015-01-01',
          agama: (row.agama || 'Hindu').trim(),
          kelas: (row.kelas || '1').trim(),
          rombel: (row.rombel || '1A').trim(),
          alamat: (row.alamat || '').trim(),
          namaWali: (row.namaWali || '').trim(),
          teleponWali: (row.teleponWali || '').trim(),
          statusDapodik: row.statusDapodik || 'Terverifikasi',
          createdAt: now,
          updatedAt: now,
        };
        tenant.state.students = [created, ...tenant.state.students];
        createdCount += 1;
      }
    }

    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'IMPORT_STUDENTS_EXCEL',
      module: 'Data Siswa',
      detail: `Impor Excel siswa: ${updatedCount} diperbarui, ${createdCount} ditambahkan.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Data Siswa',
      summary: `Impor Excel siswa: ${createdCount} baru, ${updatedCount} diperbarui.`,
    });
    const safeStudents =
      s.role === 'admin'
        ? tenant.state.students
        : sanitizeSnapshotForRole(
            {
              school: tenant.state.school,
              students: tenant.state.students,
              staff: [],
              letters: [],
              inventory: [],
              finance: [],
              users: [],
              auditLogs: [],
              weeklyReports: [],
              changeRequests: [],
            },
            s.role,
            s.email
          ).students;
    res.json({ createdCount, updatedCount, skippedExistingCount, students: safeStudents });
  });

  app.delete('/api/students/:id', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const target = tenant.state.students.find((x) => x.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
      return;
    }

    if (shouldRequireAdminApproval(s.role, 'DELETE_STUDENT')) {
      const request = await createChangeRequest({
      tenant,
        session: s,
        type: 'DELETE_STUDENT',
        module: 'Data Siswa',
        targetId: target.id,
        targetLabel: `${target.nama} (NISN ${target.nisn})`,
        summary: `Usulan menghapus data siswa ${target.nama} (Kelas ${target.rombel}).`,
        diff: [
          { field: 'nama', label: 'Nama Siswa', before: target.nama, after: '(Akan Dihapus)' },
          { field: 'nisn', label: 'NISN', before: target.nisn, after: '(Akan Dihapus)' },
          { field: 'rombel', label: 'Kelas / Rombel', before: target.rombel, after: '(Akan Dihapus)' },
        ],
        req,
      });
      res.status(202).json({
        status: 'pending_approval',
        message: 'Permintaan hapus data siswa dikirim untuk persetujuan Admin/Kepala Sekolah.',
        request,
      });
      return;
    }

    tenant.state.students = tenant.state.students.filter((x) => x.id !== req.params.id);
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'DELETE_STUDENT',
      module: 'Data Siswa',
      detail: `Menghapus data siswa ${target.nama}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Data Siswa',
      summary: `Data siswa ${target.nama} dihapus oleh Admin.`,
    });
    res.json({ deleted: true });
  });

  app.post('/api/staff', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const body = req.body as Partial<StaffMember>;
    if (!body.nama || !body.jabatan) {
      res.status(400).json({ error: 'Nama pegawai dan jabatan wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: StaffMember = {
      id: `stf-${crypto.randomUUID().slice(0, 12)}`,
      nama: body.nama.trim(),
      statusKepegawaian: body.statusKepegawaian || 'PNS',
      nipAtauNipppk: (body.nipAtauNipppk || '-').trim(),
      nik: (body.nik || '').trim(),
      nuptk: body.nuptk || '',
      jenisKelamin: body.jenisKelamin === 'P' ? 'P' : 'L',
      tempatLahir: body.tempatLahir || 'Denpasar',
      tanggalLahir: body.tanggalLahir || '1985-01-01',
      jabatan: body.jabatan.trim(),
      pangkatGolongan: body.pangkatGolongan || '-',
      tmtPengangkatan: body.tmtPengangkatan || '2020-01-01',
      alamat: body.alamat || '',
      email: body.email || '',
      telepon: body.telepon || '',
      photoUrl: body.photoUrl || undefined,
      pendidikanTerakhir: body.pendidikanTerakhir || 'S1',
      createdAt: now,
      updatedAt: now,
    };
    tenant.state.staff = [created, ...tenant.state.staff];
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'CREATE_STAFF',
      module: 'Data Pegawai',
      detail: `Menambah pegawai ${created.nama} (${created.statusKepegawaian}).`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Data Pegawai',
      summary: `Pegawai baru ditambahkan: ${created.nama}.`,
    });
    res.status(201).json(
      s.role === 'admin'
        ? created
        : sanitizeSnapshotForRole(
            {
              school: tenant.state.school,
              students: [],
              staff: [created],
              letters: [],
              inventory: [],
              finance: [],
              users: [],
              auditLogs: [],
              weeklyReports: [],
              changeRequests: [],
            },
            s.role,
            s.email
          ).staff[0]
    );
  });

  app.post('/api/staff/import', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const rows = (req.body as { rows?: Array<Partial<StaffMember>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor pegawai wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;
    let skippedExistingCount = 0;

    for (const row of rows) {
      const nama = (row.nama || '').trim();
      if (!nama) continue;
      const cleanNip = (row.nipAtauNipppk || '-').trim();
      const cleanNik = (row.nik || '').trim();

      const existingIdx = tenant.state.staff.findIndex(
        (st) =>
          (cleanNip !== '' && cleanNip !== '-' && st.nipAtauNipppk.trim() === cleanNip) ||
          (cleanNik !== '' && st.nik.trim() === cleanNik) ||
          st.nama.trim().toLowerCase() === nama.toLowerCase()
      );

      if (existingIdx >= 0) {
        if (s.role !== 'admin') {
          skippedExistingCount += 1;
          continue;
        }
        const cur = tenant.state.staff[existingIdx];
        tenant.state.staff[existingIdx] = {
          ...cur,
          nama,
          statusKepegawaian: row.statusKepegawaian || cur.statusKepegawaian,
          nipAtauNipppk: cleanNip !== '-' ? cleanNip : cur.nipAtauNipppk,
          nik: cleanNik || cur.nik,
          nuptk: (row.nuptk ?? cur.nuptk ?? '').trim(),
          jenisKelamin: row.jenisKelamin || cur.jenisKelamin,
          tempatLahir: (row.tempatLahir || cur.tempatLahir || 'Denpasar').trim(),
          tanggalLahir: row.tanggalLahir || cur.tanggalLahir,
          jabatan: (row.jabatan || cur.jabatan).trim(),
          pangkatGolongan: (row.pangkatGolongan || cur.pangkatGolongan || '-').trim(),
          tmtPengangkatan: row.tmtPengangkatan || cur.tmtPengangkatan,
          alamat: (row.alamat ?? cur.alamat).trim(),
          email: (row.email ?? cur.email).trim(),
          telepon: (row.telepon ?? cur.telepon).trim(),
          pendidikanTerakhir: (row.pendidikanTerakhir || cur.pendidikanTerakhir || 'S1').trim(),
          updatedAt: now,
        };
        updatedCount += 1;
      } else {
        const created: StaffMember = {
          id: `stf-${crypto.randomUUID().slice(0, 8)}`,
          nama,
          statusKepegawaian: row.statusKepegawaian || 'PNS',
          nipAtauNipppk: cleanNip,
          nik: cleanNik,
          nuptk: (row.nuptk || '').trim(),
          jenisKelamin: row.jenisKelamin === 'P' ? 'P' : 'L',
          tempatLahir: (row.tempatLahir || 'Denpasar').trim(),
          tanggalLahir: row.tanggalLahir || '1985-01-01',
          jabatan: (row.jabatan || 'Guru Kelas').trim(),
          pangkatGolongan: (row.pangkatGolongan || '-').trim(),
          tmtPengangkatan: row.tmtPengangkatan || '2020-01-01',
          alamat: (row.alamat || '').trim(),
          email: (row.email || '').trim(),
          telepon: (row.telepon || '').trim(),
          pendidikanTerakhir: (row.pendidikanTerakhir || 'S1').trim(),
          createdAt: now,
          updatedAt: now,
        };
        tenant.state.staff = [created, ...tenant.state.staff];
        createdCount += 1;
      }
    }

    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'IMPORT_STAFF_EXCEL',
      module: 'Data Pegawai',
      detail: `Impor Excel pegawai: ${updatedCount} diperbarui, ${createdCount} ditambahkan.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Data Pegawai',
      summary: `Impor Excel pegawai: ${createdCount} baru, ${updatedCount} diperbarui.`,
    });
    const safeStaff =
      s.role === 'admin'
        ? tenant.state.staff
        : sanitizeSnapshotForRole(
            {
              school: tenant.state.school,
              students: [],
              staff: tenant.state.staff,
              letters: [],
              inventory: [],
              finance: [],
              users: [],
              auditLogs: [],
              weeklyReports: [],
              changeRequests: [],
            },
            s.role,
            s.email
          ).staff;
    res.json({ createdCount, updatedCount, skippedExistingCount, staff: safeStaff });
  });

  app.delete('/api/staff/:id', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const target = tenant.state.staff.find((x) => x.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Data pegawai tidak ditemukan.' });
      return;
    }

    if (shouldRequireAdminApproval(s.role, 'DELETE_STAFF')) {
      const request = await createChangeRequest({
      tenant,
        session: s,
        type: 'DELETE_STAFF',
        module: 'Data Pegawai',
        targetId: target.id,
        targetLabel: `${target.nama} (${target.jabatan})`,
        summary: `Usulan menghapus data pegawai ${target.nama} (${target.statusKepegawaian}).`,
        diff: [
          { field: 'nama', label: 'Nama Pegawai', before: target.nama, after: '(Akan Dihapus)' },
          { field: 'jabatan', label: 'Jabatan', before: target.jabatan, after: '(Akan Dihapus)' },
          { field: 'statusKepegawaian', label: 'Status', before: target.statusKepegawaian, after: '(Akan Dihapus)' },
        ],
        req,
      });
      res.status(202).json({
        status: 'pending_approval',
        message: 'Permintaan hapus data pegawai dikirim untuk persetujuan Admin/Kepala Sekolah.',
        request,
      });
      return;
    }

    tenant.state.staff = tenant.state.staff.filter((x) => x.id !== req.params.id);
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'DELETE_STAFF',
      module: 'Data Pegawai',
      detail: `Menghapus data pegawai ${target.nama}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Data Pegawai',
      summary: `Data pegawai ${target.nama} dihapus oleh Admin.`,
    });
    res.json({ deleted: true });
  });

  app.post('/api/letters', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const body = req.body as Partial<OfficialLetter>;
    if (!body.perihal || !body.nomorSurat) {
      res.status(400).json({ error: 'Nomor surat dan perihal wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const direction = body.arah === 'masuk' ? 'masuk' : 'keluar';
    const isManual = Boolean(body.nomorManual);
    const parsedFromNumber = extractSequenceFromLetterNumber(body.nomorSurat);
    const seqInfo = computeNextLetterSequenceInfo({
      letters: tenant.state.letters,
      lastSchoolSequence: tenant.state.school.nomorUrutSuratTerakhir,
      lastSchoolLetterNumber: tenant.state.school.nomorSuratTerakhir,
    });
    const explicitNomorUrut =
      typeof body.nomorUrut === 'number' && Number.isFinite(body.nomorUrut) && body.nomorUrut >= 1
        ? Math.min(999999, Math.floor(body.nomorUrut))
        : null;
    const resolvedNomorUrut =
      direction === 'masuk'
        ? parsedFromNumber ?? explicitNomorUrut ?? 0
        : isManual && parsedFromNumber !== null
          ? parsedFromNumber
          : explicitNomorUrut ?? seqInfo.nextUrut;

    const created: OfficialLetter = {
      id: `let-${crypto.randomUUID().slice(0, 12)}`,
      arah: direction,
      templateId: body.templateId,
      kategoriFormat: body.kategoriFormat || 'surat_dinas',
      judulDokumen: body.judulDokumen,
      barcodeCode:
        body.barcodeCode?.trim() ||
        generateDocumentReferenceCode(
          deriveSchoolShortCode(tenant.state.school, tenant.schoolId),
          crypto.randomBytes(4).toString('hex')
        ),
      klasifikasiKode: body.klasifikasiKode || '421.2',
      nomorUrut: resolvedNomorUrut,
      nomorSurat: body.nomorSurat.trim(),
      nomorManual: isManual,
      kopStyle: body.kopStyle === 'aksara_bali' ? 'aksara_bali' : 'biasa',
      tanggalSurat: body.tanggalSurat || now.slice(0, 10),
      lampiran: body.lampiran || '-',
      sifat: body.sifat || 'Biasa',
      perihal: body.perihal.trim(),
      tujuanAtauPengirim: (body.tujuanAtauPengirim || '-').trim(),
      isiSurat: body.isiSurat || '',
      ukuranKertas: body.ukuranKertas === 'F4' ? 'F4' : 'A4',
      status: body.arah === 'masuk' ? 'Diarsipkan' : 'Menunggu Persetujuan',
      createdBy: s.email,
      createdAt: now,
      updatedAt: now,
    };
    tenant.state.letters = [created, ...tenant.state.letters];
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: created.arah === 'masuk' ? 'REGISTER_INCOMING_LETTER' : 'CREATE_OUTGOING_LETTER',
      module: 'Surat & Arsip',
      detail: `${created.arah.toUpperCase()}: ${created.nomorSurat} — ${created.perihal}`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Surat & Arsip',
      summary: `Surat baru tercatat: ${created.nomorSurat}.`,
    });
    res.status(201).json(created);
  });

  app.patch('/api/letters/:id/approve', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const { status, catatanPersetujuan } = req.body as {
      status?: OfficialLetter['status'];
      catatanPersetujuan?: string;
    };
    const letter = tenant.state.letters.find((l) => l.id === req.params.id);
    if (!letter) {
      res.status(404).json({ error: 'Surat tidak ditemukan.' });
      return;
    }
    if (status !== undefined && !ALLOWED_LETTER_APPROVAL_STATUSES.has(status)) {
      res.status(400).json({
        error:
          'Status surat tidak valid. Gunakan: Draf, Menunggu Persetujuan, Disetujui, Ditolak, atau Diarsipkan.',
      });
      return;
    }
    letter.status = status || 'Disetujui';
    letter.approvedBy = s.email;
    letter.catatanPersetujuan = catatanPersetujuan || '';
    letter.updatedAt = new Date().toISOString();
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'LETTER_APPROVAL_UPDATE',
      module: 'Surat & Arsip',
      detail: `Status surat ${letter.nomorSurat} diubah menjadi ${letter.status}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Surat & Arsip',
      summary: `Status surat ${letter.nomorSurat} diperbarui.`,
    });
    res.json(letter);
  });

  app.patch('/api/letters/:id/sign', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const { digitalSignature } = req.body as { digitalSignature?: OfficialLetter['digitalSignature'] };
    const letter = tenant.state.letters.find((l) => l.id === req.params.id);
    if (!letter || !digitalSignature || typeof digitalSignature !== 'object') {
      res.status(400).json({ error: 'Data surat atau sertifikat tanda tangan tidak lengkap.' });
      return;
    }
    const ds = digitalSignature as unknown as Record<string, unknown>;
    const requiredStrings = [
      'signedBy',
      'signerNip',
      'signerRole',
      'certificateId',
      'algorithm',
      'documentHash',
      'signatureBase64',
      'publicKeyJwk',
      'signedAt',
    ] as const;
    const isValidSig =
      requiredStrings.every(
        (f) => typeof ds[f] === 'string' && (ds[f] as string).trim().length > 0
      ) &&
      ds.algorithm === 'ECDSA-P256-SHA256' &&
      !Number.isNaN(new Date(String(ds.signedAt)).getTime());
    if (!isValidSig) {
      res.status(400).json({ error: 'Format sertifikat tanda tangan digital tidak valid.' });
      return;
    }
    letter.digitalSignature = {
      signedBy: String(ds.signedBy).trim(),
      signerNip: String(ds.signerNip).trim(),
      signerRole: String(ds.signerRole).trim(),
      certificateId: String(ds.certificateId).trim(),
      algorithm: 'ECDSA-P256-SHA256',
      documentHash: String(ds.documentHash).trim(),
      signatureBase64: String(ds.signatureBase64).trim(),
      publicKeyJwk: String(ds.publicKeyJwk).trim(),
      signedAt: String(ds.signedAt).trim(),
      verified: Boolean(ds.verified),
    };
    letter.status = 'Ditandatangani';
    letter.approvedBy = s.email;
    letter.updatedAt = new Date().toISOString();
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'LETTER_DIGITALLY_SIGNED',
      module: 'Surat & Arsip',
      detail: `Surat ${letter.nomorSurat} ditandatangani digital (${digitalSignature.certificateId}).`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Surat & Arsip',
      summary: `Surat ${letter.nomorSurat} ditandatangani digital.`,
    });
    res.json(letter);
  });

  app.delete('/api/letters/:id', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const target = tenant.state.letters.find((x) => x.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Arsip surat tidak ditemukan.' });
      return;
    }
    if (shouldRequireAdminApproval(s.role, 'DELETE_LETTER')) {
      const request = await createChangeRequest({
      tenant,
        session: s,
        type: 'DELETE_LETTER',
        module: 'Surat & Arsip',
        targetId: target.id,
        targetLabel: `${target.nomorSurat} — ${target.perihal}`,
        summary: `Usulan menghapus arsip surat ${target.nomorSurat} (${target.perihal}).`,
        diff: [
          { field: 'nomorSurat', label: 'Nomor Surat', before: target.nomorSurat, after: '(Akan Dihapus)' },
          { field: 'perihal', label: 'Perihal', before: target.perihal, after: '(Akan Dihapus)' },
        ],
        req,
      });
      res.status(202).json({
        status: 'pending_approval',
        message: 'Permintaan hapus arsip surat dikirim untuk persetujuan Admin/Kepala Sekolah.',
        request,
      });
      return;
    }
    tenant.state.letters = tenant.state.letters.filter((x) => x.id !== req.params.id);
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'DELETE_LETTER',
      module: 'Surat & Arsip',
      detail: `Menghapus arsip surat ${target.nomorSurat}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Surat & Arsip',
      summary: `Arsip surat ${target.nomorSurat} dihapus oleh Admin.`,
    });
    res.json({ deleted: true });
  });

  app.post('/api/inventory', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const body = req.body as Partial<InventoryItem>;
    if (!body.namaBarang || !body.kodeBarang) {
      res.status(400).json({ error: 'Kode dan nama barang wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: InventoryItem = {
      id: `inv-${crypto.randomUUID().slice(0, 12)}`,
      kodeBarang: body.kodeBarang.trim(),
      namaBarang: body.namaBarang.trim(),
      kategori: body.kategori || 'Sarpras Lainnya',
      jumlah: Number(body.jumlah || 1),
      satuan: body.satuan || 'Unit',
      kondisi: body.kondisi || 'Baik',
      lokasiRuang: body.lokasiRuang || 'Gudang Sekolah',
      sumberDana: body.sumberDana || 'BOS',
      nilaiPerolehan: Number(body.nilaiPerolehan || 0),
      tanggalPerolehan: body.tanggalPerolehan || now.slice(0, 10),
      createdAt: now,
      updatedAt: now,
    };
    tenant.state.inventory = [created, ...tenant.state.inventory];
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'CREATE_INVENTORY',
      module: 'Inventaris',
      detail: `Menambah barang inventaris ${created.namaBarang} (${created.jumlah} ${created.satuan}).`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Inventaris',
      summary: `Barang inventaris ditambahkan: ${created.namaBarang}.`,
    });
    res.status(201).json(created);
  });

  app.post('/api/inventory/import', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const rows = (req.body as { rows?: Array<Partial<InventoryItem>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor inventaris wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;
    let skippedExistingCount = 0;

    for (const row of rows) {
      const kodeBarang = (row.kodeBarang || '').trim();
      const namaBarang = (row.namaBarang || '').trim();
      if (!kodeBarang || !namaBarang) continue;

      const existingIdx = tenant.state.inventory.findIndex(
        (item) => item.kodeBarang.trim().toLowerCase() === kodeBarang.toLowerCase()
      );

      if (existingIdx >= 0) {
        if (s.role !== 'admin') {
          skippedExistingCount += 1;
          continue;
        }
        const cur = tenant.state.inventory[existingIdx];
        tenant.state.inventory[existingIdx] = {
          ...cur,
          namaBarang,
          kategori: row.kategori || cur.kategori,
          jumlah: Math.max(1, Number(row.jumlah ?? cur.jumlah)),
          satuan: (row.satuan || cur.satuan || 'Unit').trim(),
          kondisi: row.kondisi || cur.kondisi,
          lokasiRuang: (row.lokasiRuang || cur.lokasiRuang).trim(),
          sumberDana: row.sumberDana || cur.sumberDana,
          nilaiPerolehan: Math.max(0, Number(row.nilaiPerolehan ?? cur.nilaiPerolehan)),
          tanggalPerolehan: row.tanggalPerolehan || cur.tanggalPerolehan,
          updatedAt: now,
        };
        updatedCount += 1;
      } else {
        const created: InventoryItem = {
          id: `inv-${crypto.randomUUID().slice(0, 8)}`,
          kodeBarang,
          namaBarang,
          kategori: row.kategori || 'Sarpras Lainnya',
          jumlah: Math.max(1, Number(row.jumlah || 1)),
          satuan: (row.satuan || 'Unit').trim(),
          kondisi: row.kondisi || 'Baik',
          lokasiRuang: (row.lokasiRuang || 'Gudang Sekolah').trim(),
          sumberDana: row.sumberDana || 'BOS',
          nilaiPerolehan: Math.max(0, Number(row.nilaiPerolehan || 0)),
          tanggalPerolehan: row.tanggalPerolehan || now.slice(0, 10),
          createdAt: now,
          updatedAt: now,
        };
        tenant.state.inventory = [created, ...tenant.state.inventory];
        createdCount += 1;
      }
    }

    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'IMPORT_INVENTORY_EXCEL',
      module: 'Inventaris',
      detail: `Impor Excel inventaris: ${updatedCount} diperbarui, ${createdCount} ditambahkan.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Inventaris',
      summary: `Impor Excel inventaris: ${createdCount} baru, ${updatedCount} diperbarui.`,
    });
    res.json({ createdCount, updatedCount, skippedExistingCount, inventory: tenant.state.inventory });
  });

  app.delete('/api/inventory/:id', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const target = tenant.state.inventory.find((x) => x.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Barang inventaris tidak ditemukan.' });
      return;
    }
    if (shouldRequireAdminApproval(s.role, 'DELETE_INVENTORY')) {
      const request = await createChangeRequest({
      tenant,
        session: s,
        type: 'DELETE_INVENTORY',
        module: 'Inventaris',
        targetId: target.id,
        targetLabel: `${target.kodeBarang} — ${target.namaBarang}`,
        summary: `Usulan menghapus barang inventaris ${target.namaBarang} (${target.jumlah} ${target.satuan}).`,
        diff: [
          { field: 'kodeBarang', label: 'Kode Barang', before: target.kodeBarang, after: '(Akan Dihapus)' },
          { field: 'namaBarang', label: 'Nama Barang', before: target.namaBarang, after: '(Akan Dihapus)' },
          { field: 'jumlah', label: 'Jumlah', before: `${target.jumlah} ${target.satuan}`, after: '(Akan Dihapus)' },
        ],
        req,
      });
      res.status(202).json({
        status: 'pending_approval',
        message: 'Permintaan hapus barang inventaris dikirim untuk persetujuan Admin/Kepala Sekolah.',
        request,
      });
      return;
    }
    tenant.state.inventory = tenant.state.inventory.filter((x) => x.id !== req.params.id);
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'DELETE_INVENTORY',
      module: 'Inventaris',
      detail: `Menghapus barang inventaris ${target.namaBarang}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Inventaris',
      summary: `Barang inventaris ${target.namaBarang} dihapus oleh Admin.`,
    });
    res.json({ deleted: true });
  });

  app.post('/api/finance', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const body = req.body as Partial<FinanceEntry>;
    if (
      !body.uraian ||
      !body.uraian.trim() ||
      typeof body.jumlah !== 'number' ||
      !Number.isFinite(body.jumlah) ||
      body.jumlah < 0
    ) {
      res.status(400).json({ error: 'Uraian wajib diisi dan nominal transaksi tidak boleh negatif.' });
      return;
    }
    const now = new Date().toISOString();
    const created: FinanceEntry = {
      id: `fin-${crypto.randomUUID().slice(0, 12)}`,
      tanggal: body.tanggal || now.slice(0, 10),
      kodeRekening: body.kodeRekening || '5.1.2.01',
      uraian: body.uraian.trim(),
      jenis: body.jenis === 'Penerimaan' ? 'Penerimaan' : 'Pengeluaran',
      sumberDana: body.sumberDana || 'BOS Reguler',
      jumlah: Math.max(0, Number(body.jumlah)),
      penanggungJawab: body.penanggungJawab || s.name,
      nomorBukti:
        body.nomorBukti?.trim() ||
        generateDocumentReferenceCode(
          `BKU-${deriveSchoolShortCode(tenant.state.school, tenant.schoolId)}`,
          crypto.randomBytes(4).toString('hex')
        ),
      status: s.role === 'admin' ? 'Terverifikasi' : 'Menunggu Audit',
      createdAt: now,
      updatedAt: now,
    };
    tenant.state.finance = [created, ...tenant.state.finance];
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'CREATE_FINANCE_ENTRY',
      module: 'Keuangan',
      detail: `Mencatat ${created.jenis} Rp${created.jumlah} (${created.uraian}).`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Keuangan',
      summary: `Transaksi baru tercatat: ${created.uraian}.`,
    });
    res.status(201).json(created);
  });

  app.post('/api/finance/import', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const rows = (req.body as { rows?: Array<Partial<FinanceEntry>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor keuangan wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;
    let skippedExistingCount = 0;

    for (const row of rows) {
      const uraian = (row.uraian || '').trim();
      if (!uraian || typeof row.jumlah !== 'number' || !Number.isFinite(row.jumlah) || row.jumlah < 0) continue;
      const nomorBukti = (row.nomorBukti || '').trim();

      const existingIdx = nomorBukti
        ? tenant.state.finance.findIndex(
            (f) => f.nomorBukti.trim().toLowerCase() === nomorBukti.toLowerCase()
          )
        : -1;

      if (existingIdx >= 0) {
        if (s.role !== 'admin') {
          skippedExistingCount += 1;
          continue;
        }
        const cur = tenant.state.finance[existingIdx];
        tenant.state.finance[existingIdx] = {
          ...cur,
          tanggal: row.tanggal || cur.tanggal,
          kodeRekening: (row.kodeRekening || cur.kodeRekening).trim(),
          uraian,
          jenis: row.jenis === 'Penerimaan' ? 'Penerimaan' : 'Pengeluaran',
          sumberDana: row.sumberDana || cur.sumberDana,
          jumlah: Math.max(0, Number(row.jumlah)),
          penanggungJawab: (row.penanggungJawab || cur.penanggungJawab || s.name).trim(),
          updatedAt: now,
        };
        updatedCount += 1;
      } else {
        const created: FinanceEntry = {
          id: `fin-${crypto.randomUUID().slice(0, 8)}`,
          tanggal: row.tanggal || now.slice(0, 10),
          kodeRekening: (row.kodeRekening || '5.1.2.01').trim(),
          uraian,
          jenis: row.jenis === 'Penerimaan' ? 'Penerimaan' : 'Pengeluaran',
          sumberDana: row.sumberDana || 'BOS Reguler',
          jumlah: Math.max(0, Number(row.jumlah)),
          penanggungJawab: (row.penanggungJawab || s.name).trim(),
          nomorBukti: nomorBukti || `BKU-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
          status: s.role === 'admin' ? 'Terverifikasi' : 'Menunggu Audit',
          createdAt: now,
          updatedAt: now,
        };
        tenant.state.finance = [created, ...tenant.state.finance];
        createdCount += 1;
      }
    }

    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'IMPORT_FINANCE_EXCEL',
      module: 'Keuangan',
      detail: `Impor Excel keuangan: ${updatedCount} diperbarui, ${createdCount} ditambahkan.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Keuangan',
      summary: `Impor Excel keuangan: ${createdCount} baru, ${updatedCount} diperbarui.`,
    });
    res.json({ createdCount, updatedCount, skippedExistingCount, finance: tenant.state.finance });
  });

  app.delete('/api/finance/:id', requireAuth(), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const target = tenant.state.finance.find((x) => x.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Transaksi keuangan tidak ditemukan.' });
      return;
    }
    if (shouldRequireAdminApproval(s.role, 'DELETE_FINANCE')) {
      const request = await createChangeRequest({
      tenant,
        session: s,
        type: 'DELETE_FINANCE',
        module: 'Keuangan',
        targetId: target.id,
        targetLabel: `${target.nomorBukti} — ${target.uraian}`,
        summary: `Usulan menghapus transaksi ${target.jenis} Rp${target.jumlah.toLocaleString('id-ID')} (${target.uraian}).`,
        diff: [
          { field: 'nomorBukti', label: 'Nomor Bukti', before: target.nomorBukti, after: '(Akan Dihapus)' },
          { field: 'uraian', label: 'Uraian', before: target.uraian, after: '(Akan Dihapus)' },
          { field: 'jumlah', label: 'Nominal', before: `Rp${target.jumlah.toLocaleString('id-ID')}`, after: '(Akan Dihapus)' },
        ],
        req,
      });
      res.status(202).json({
        status: 'pending_approval',
        message: 'Permintaan hapus transaksi keuangan dikirim untuk persetujuan Admin/Kepala Sekolah.',
        request,
      });
      return;
    }
    tenant.state.finance = tenant.state.finance.filter((x) => x.id !== req.params.id);
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'DELETE_FINANCE',
      module: 'Keuangan',
      detail: `Menghapus transaksi ${target.nomorBukti} (${target.uraian}).`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'DATA_UPDATED',
      module: 'Keuangan',
      summary: `Transaksi ${target.nomorBukti} dihapus oleh Admin.`,
    });
    res.json({ deleted: true });
  });

  app.patch('/api/admin/change-requests/:id/resolve', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const { decision, reviewNote } = (req.body || {}) as {
      decision?: 'Disetujui' | 'Ditolak';
      reviewNote?: string;
    };
    if (decision !== 'Disetujui' && decision !== 'Ditolak') {
      res.status(400).json({ error: 'Keputusan harus Disetujui atau Ditolak.' });
      return;
    }
    if (!Array.isArray(tenant.state.changeRequests)) tenant.state.changeRequests = [];
    const target = tenant.state.changeRequests.find((cr) => cr.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Permintaan persetujuan tidak ditemukan.' });
      return;
    }
    if (target.status !== 'Menunggu') {
      res.status(409).json({ error: 'Permintaan ini sudah pernah diproses.' });
      return;
    }

    if (decision === 'Disetujui') {
      switch (target.actionType) {
        case 'UPDATE_SCHOOL': {
          const payload = (target.payload || {}) as Partial<SchoolProfile>;
          tenant.state.school = sanitizeSchoolPayload(payload, tenant.state.school);
          break;
        }
        case 'DELETE_STUDENT':
          tenant.state.students = tenant.state.students.filter((x) => x.id !== target.targetId);
          break;
        case 'DELETE_STAFF':
          tenant.state.staff = tenant.state.staff.filter((x) => x.id !== target.targetId);
          break;
        case 'DELETE_INVENTORY':
          tenant.state.inventory = tenant.state.inventory.filter((x) => x.id !== target.targetId);
          break;
        case 'DELETE_FINANCE':
          tenant.state.finance = tenant.state.finance.filter((x) => x.id !== target.targetId);
          break;
        case 'DELETE_LETTER':
          tenant.state.letters = tenant.state.letters.filter((x) => x.id !== target.targetId);
          break;
        case 'SENSITIVE_ACCESS':
          // Approval recorded on request; admin may follow up safely.
          break;
      }
    }

    target.status = decision;
    target.reviewedBy = s.email;
    target.reviewedAt = new Date().toISOString();
    target.reviewNote = String(reviewNote || '').trim().slice(0, 300);

    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: decision === 'Disetujui' ? 'CHANGE_REQUEST_APPROVED' : 'CHANGE_REQUEST_REJECTED',
      module: target.module,
      detail: `${decision}: ${target.summary}${target.reviewNote ? ` — Catatan: ${target.reviewNote}` : ''}`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    broadcastCollabEvent(tenant.schoolId, {
      type: 'CHANGE_REQUEST_RESOLVED',
      module: target.module,
      summary: `Usulan ${target.targetLabel} ${decision.toLowerCase()} oleh Admin.`,
    });
    if (decision === 'Disetujui' && target.actionType !== 'SENSITIVE_ACCESS') {
      broadcastCollabEvent(tenant.schoolId, {
        type: 'DATA_UPDATED',
        module: target.module,
        summary: `Perubahan disetujui Admin diterapkan pada ${target.module}.`,
      });
    }
    res.json({ request: target, applied: decision === 'Disetujui' });
  });

  app.post('/api/admin/users', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const { name, email, role, passcode } = req.body as {
      name?: string;
      email?: string;
      role?: UserRole;
      passcode?: string;
    };
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanName.length < 2 || !EMAIL_REGEX.test(cleanEmail) || !role) {
      res.status(400).json({ error: 'Nama (min. 2 karakter), email valid, dan peran wajib diisi.' });
      return;
    }
    if (!ALLOWED_USER_ROLES.has(role)) {
      res.status(400).json({
        error: 'Peran pengguna tidak valid. Gunakan: admin, operator, bendahara, atau guru.',
      });
      return;
    }
    const rawPasscode = passcode === undefined || passcode === null ? '' : String(passcode);
    if (rawPasscode.length > 0 && rawPasscode.trim().length < 6) {
      res.status(400).json({ error: 'Sandi awal minimal 6 karakter non-spasi.' });
      return;
    }
    if (tenant.state.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'Email tersebut sudah terdaftar.' });
      return;
    }
    const newUser: UserAccount = {
      id: `usr-${crypto.randomUUID().slice(0, 12)}`,
      name: cleanName,
      email: cleanEmail,
      role,
      avatarInitials: cleanName
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase(),
      active: true,
      createdAt: new Date().toISOString(),
    };
    if (typeof passcode === 'string' && passcode.length >= 6) {
      tenant.state.userPasswords[cleanEmail] = hashSecret(passcode);
    }
    tenant.state.users = [...tenant.state.users, newUser];
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'ADMIN_CREATE_USER',
      module: 'Hak Akses',
      detail: `Menambahkan pengguna ${newUser.email} dengan peran ${newUser.role}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    res.status(201).json(newUser);
  });

  app.patch('/api/admin/users/:id/role', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const { role, active } = req.body as { role?: UserRole; active?: boolean };
    const target = tenant.state.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const nextRole = role !== undefined ? role : target.role;
    const nextActive = typeof active === 'boolean' ? active : target.active;
    if (role !== undefined && !ALLOWED_USER_ROLES.has(role)) {
      res.status(400).json({
        error: 'Peran pengguna tidak valid. Gunakan: admin, operator, bendahara, atau guru.',
      });
      return;
    }
    // Prevent removing/deactivating the last active admin in this school
    if (target.role === 'admin' && target.active !== false && (nextRole !== 'admin' || nextActive === false)) {
      const otherActiveAdmins = tenant.state.users.filter(
        (u) => u.id !== target.id && u.role === 'admin' && u.active !== false
      );
      if (otherActiveAdmins.length === 0) {
        res.status(400).json({
          error: 'Minimal harus ada satu Admin aktif di sekolah ini.',
        });
        return;
      }
    }
    target.role = nextRole;
    target.active = nextActive;
    await persistTenant(tenant);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'ADMIN_UPDATE_RBAC',
      module: 'Hak Akses',
      detail: `Memperbarui akses ${target.email} → peran=${target.role}, aktif=${target.active}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    res.json(target);
  });

  app.get('/api/collab/stream', async (req, res) => {
    const token = String(req.query.token || '');
    const session = verifySessionToken(token);
    if (!session) {
      res.status(401).end();
      return;
    }
    const tenant = await ensureTenantHydrated(session.schoolId);
    const liveUser = tenant.state.users.find(
      (u) => u.id === session.userId || u.email.toLowerCase() === session.email.toLowerCase()
    );
    if (!liveUser || liveUser.active === false) {
      res.status(401).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientId = crypto.randomUUID();
    const client = { id: clientId, schoolId: session.schoolId, res };
    collabSseClients.add(client);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        collabSseClients.delete(client);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      collabSseClients.delete(client);
    });
  });

  app.get('/api/admin/activity-stream', async (req, res) => {
    const token = String(req.query.token || '');
    const session = verifySessionToken(token);
    if (!session) {
      res.status(401).end();
      return;
    }
    const tenant = await ensureTenantHydrated(session.schoolId);
    const liveUser = tenant.state.users.find(
      (u) => u.id === session.userId || u.email.toLowerCase() === session.email.toLowerCase()
    );
    if (!liveUser || liveUser.active === false || liveUser.role !== 'admin') {
      res.status(403).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientId = crypto.randomUUID();
    const client = { id: clientId, schoolId: session.schoolId, res };
    sseClients.add(client);

    req.on('close', () => {
      sseClients.delete(client);
    });
  });

  app.post('/api/admin/weekly-report/send', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const tenant = getTenant(s.schoolId);
    const { recipientEmail } = req.body as { recipientEmail?: string };
    const record = await generateAndSendWeeklyReport(recipientEmail, s.schoolId);
    appendAuditLog(tenant, {
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'WEEKLY_REPORT_DISPATCHED',
      module: 'Laporan Mingguan',
      detail: `Laporan mingguan dibuat untuk ${record.recipientEmail} (${record.deliveryStatus}).`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    res.json(record);
  });

  async function getKnownSchoolIds(): Promise<string[]> {
    const ids = new Set<string>([DEFAULT_SCHOOL_ID, ...tenants.keys()]);
    const vaultBaseDir = path.dirname(customBaseVaultFile || VAULT_FILE);
    try {
      if (fs.existsSync(vaultBaseDir)) {
        const baseName = path.basename(customBaseVaultFile || VAULT_FILE, path.extname(customBaseVaultFile || VAULT_FILE));
        const ext = path.extname(customBaseVaultFile || VAULT_FILE) || '.json';
        const customPattern = customBaseVaultFile
          ? new RegExp(`^${baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.([a-z0-9-]+)${ext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
          : /^vault\.([a-z0-9-]+)\.enc\.json$/i;
        for (const entry of fs.readdirSync(vaultBaseDir)) {
          const match = customPattern.exec(entry);
          if (match?.[1]) {
            ids.add(normalizeSchoolId(match[1]));
          }
        }
      }
    } catch {
      // Ignore read errors on restricted/serverless filesystems
    }
    const pgIds = await listSchoolIdsFromPostgres();
    for (const id of pgIds) {
      ids.add(normalizeSchoolId(id));
    }
    return Array.from(ids);
  }

  async function getLastReportTimeHydrated(schoolId = DEFAULT_SCHOOL_ID): Promise<string | undefined> {
    const tenant = await ensureTenantHydrated(schoolId);
    return tenant.state.lastWeeklyReportAt;
  }

  return {
    app,
    generateAndSendWeeklyReport,
    getLastReportTime: (schoolId = DEFAULT_SCHOOL_ID) =>
      getTenant(schoolId).state.lastWeeklyReportAt,
    getLastReportTimeHydrated,
    getKnownSchoolIds,
  };
}
