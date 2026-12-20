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
} from '../types/school.ts';
import { createEmptyDatabaseSnapshot } from './defaultVaultState.ts';
import {
  type EncryptedEnvelope,
  encryptVaultPayload,
  decryptVaultPayload,
  hashSecret,
  verifySecret,
} from './storage/cryptoVault.ts';
import {
  isPostgresConfigured,
  loadVaultStateFromPostgres,
  syncVaultStateToPostgres,
  loadAuthorizedSnapshotFromPostgres,
  save2FAChallengePostgres,
  consume2FAChallengePostgres,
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

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.join(DATA_DIR, 'vault.enc.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export type PersistedVaultState = RelationalVaultState;

function createInitialVault(): PersistedVaultState {
  return {
    ...createEmptyDatabaseSnapshot(),
    userPasswords: {},
  };
}

function loadLocalVault(vaultFile = VAULT_FILE): PersistedVaultState | null {
  try {
    if (fs.existsSync(vaultFile)) {
      const raw = fs.readFileSync(vaultFile, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedEnvelope;
      return decryptVaultPayload<PersistedVaultState>(envelope);
    }
  } catch {
    return null;
  }
  return null;
}

function saveLocalVault(envelope: EncryptedEnvelope, vaultFile = VAULT_FILE): void {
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

interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  location: UserLocation;
  consentGranted: boolean;
  exp: number;
}

function signSessionToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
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
    return parsed;
  } catch {
    return null;
  }
}

interface Pending2FAChallenge {
  challengeId: string;
  email: string;
  userId: string;
  role: UserRole;
  name: string;
  otpHash: string;
  encryptedEnvelope: string;
  location: UserLocation;
  consentGranted: boolean;
  expiresAt: number;
  pendingRegistration?: {
    passwordHash: string;
  };
}

function createEncrypted2FACode(email: string, otp: string): string {
  const env = encryptVaultPayload({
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

export function createExpressApp(options?: { vaultFilePath?: string }) {
  const vaultFile = options?.vaultFilePath || VAULT_FILE;
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  let dbState: PersistedVaultState = loadLocalVault(vaultFile) || createInitialVault();
  let hydratedFromRemote = false;

  const pending2FAMemory = new Map<string, Pending2FAChallenge>();
  const sseClients = new Set<{ id: string; res: express.Response }>();

  async function ensureHydrated(): Promise<void> {
    if (hydratedFromRemote) return;
    hydratedFromRemote = true;

    // 1. Prefer relational Prisma Postgres primary database (enforces RLS & field encryption)
    if (isPostgresConfigured()) {
      const pgState = await loadVaultStateFromPostgres();
      if (pgState) {
        dbState = pgState;
        await writeEncryptedReadCacheTurso('primary_snapshot', encryptVaultPayload(pgState));
        return;
      }
    }

    // 2. Fallback to fast encrypted read-cache in Turso when Postgres is unset/empty
    const tursoEnv = await readEncryptedReadCacheTurso('primary_snapshot');
    if (tursoEnv) {
      try {
        dbState = decryptVaultPayload<PersistedVaultState>(tursoEnv);
        return;
      } catch {
        // Keep local encrypted vault fallback
      }
    }
  }

  async function persistState(): Promise<void> {
    const envelope = encryptVaultPayload(dbState);
    saveLocalVault(envelope, vaultFile);
    await Promise.all([
      syncVaultStateToPostgres(dbState),
      writeEncryptedReadCacheTurso('primary_snapshot', envelope),
    ]);
  }

  function broadcastAuditEntry(entry: AuditLogEntry): void {
    const data = `data: ${JSON.stringify(entry)}\n\n`;
    for (const client of sseClients) {
      client.res.write(data);
    }
  }

  function appendAuditLog(params: {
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
  }): AuditLogEntry {
    const prevHash =
      dbState.auditLogs.length > 0
        ? dbState.auditLogs[0].entryHash
        : '00000000000000000000000000000000';

    const timestamp = new Date().toISOString();
    const id = `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const ipAddress =
      (params.req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      params.req.socket.remoteAddress ||
      '127.0.0.1';
    const userAgent = String(params.req.headers['user-agent'] || 'Unknown').slice(0, 120);

    const hashInput = `${prevHash}|${timestamp}|${params.userEmail}|${params.action}|${params.status}|${params.detail}`;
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

    dbState.auditLogs = [entry, ...dbState.auditLogs].slice(0, 400);
    persistState().catch(() => {});
    broadcastAuditEntry(entry);
    return entry;
  }

  async function generateAndSendWeeklyReport(recipientOverride?: string): Promise<WeeklyReportRecord> {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const logsInWindow = dbState.auditLogs.filter(
      (l) => new Date(l.timestamp).getTime() >= weekAgo.getTime()
    );

    const totalLogins = logsInWindow.filter((l) => l.action === 'LOGIN_VERIFIED').length;
    const blockedAttempts = logsInWindow.filter((l) => l.status === 'BLOCKED').length;
    const activeEmails = new Set(
      logsInWindow.filter((l) => l.status === 'ALLOWED').map((l) => l.userEmail)
    );

    const adminUser = dbState.users.find((u) => u.role === 'admin');
    const recipientEmail = recipientOverride || adminUser?.email || 'mc4diaz@gmail.com';

    const summaryText = [
      `Laporan Aktivitas Mingguan — ${dbState.school.namaSekolah}`,
      `Periode: ${weekAgo.toLocaleDateString('id-ID')} s.d. ${now.toLocaleDateString('id-ID')}`,
      `Total Login Terverifikasi: ${totalLogins}`,
      `Total Aktivitas Tercatat: ${logsInWindow.length}`,
      `Pengguna Aktif Unik: ${activeEmails.size}`,
      `Percobaan Akses Diblokir (Tolak Lokasi/Izin): ${blockedAttempts}`,
      `Total Siswa: ${dbState.students.length} | Total Pegawai: ${dbState.staff.length} | Surat: ${dbState.letters.length}`,
    ].join('\n');

    const sent = await sendEmailIfConfigured({
      to: recipientEmail,
      subject: `[Simpul Sekolah] Laporan Aktivitas Mingguan (${now.toLocaleDateString('id-ID')})`,
      text: summaryText,
      html: `<div style="font-family:sans-serif;padding:16px"><h2>${dbState.school.namaSekolah}</h2><pre>${summaryText}</pre></div>`,
    });

    const record: WeeklyReportRecord = {
      id: `rep-${Date.now()}`,
      generatedAt: now.toISOString(),
      periodStart: weekAgo.toISOString(),
      periodEnd: now.toISOString(),
      recipientEmail,
      totalLogins,
      totalActions: logsInWindow.length,
      blockedAttempts,
      activeUsersCount: activeEmails.size,
      deliveryStatus: sent ? 'Terkirim via SMTP' : 'Pratinjau Lokal (SMTP Belum Dikonfigurasi)',
      summaryText,
    };

    dbState.weeklyReports = [record, ...dbState.weeklyReports].slice(0, 30);
    dbState.lastWeeklyReportAt = now.toISOString();
    await persistState();
    return record;
  }

  function requireAuth(allowedRoles?: UserRole[]) {
    return async (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
      await ensureHydrated();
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

      if (!session.consentGranted || !session.location) {
        appendAuditLog({
          userId: session.userId,
          userEmail: session.email,
          userName: session.name,
          role: session.role,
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

      if (allowedRoles && !allowedRoles.includes(session.role)) {
        appendAuditLog({
          userId: session.userId,
          userEmail: session.email,
          userName: session.name,
          role: session.role,
          action: 'RBAC_DENIED',
          module: 'Otorisasi',
          detail: `Peran ${session.role} mencoba mengakses endpoint terbatas.`,
          status: 'ALERT',
          location: session.location,
          req,
        });
        res.status(403).json({ error: 'Hak akses tidak mencukupi untuk tindakan ini.' });
        return;
      }

      req.session = session;
      next();
    };
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      encryptedVault: 'AES-256-GCM',
      databaseProvider: isPostgresConfigured() ? 'prisma-postgres' : 'local-vault',
      postgresConfigured: isPostgresConfigured(),
      rlsEnabled: isPostgresConfigured(),
      tursoConfigured: isTursoConfigured(),
      cloudinaryConfigured: isCloudinaryConfigured(),
      smtpConfigured: isSmtpConfigured(),
      twoFactorStore: isPostgresConfigured() ? 'prisma-postgres' : 'local-memory',
    });
  });

  app.get('/api/auth/bootstrap-status', async (_req, res) => {
    await ensureHydrated();
    const hasClaimedAdmin = Boolean(dbState.adminCredentialsHash);
    res.json({
      requiresFirstRunClaim: !hasClaimedAdmin,
      smtpConfigured: isSmtpConfigured(),
      googleClientIdConfigured: Boolean(process.env.VITE_GOOGLE_CLIENT_ID),
      accountsHint: [],
    });
  });

  app.get('/api/github/release-assets', async (req, res) => {
    await ensureHydrated();
    const result = await resolveGitHubReleaseAssets({
      repoInput: req.query.repo,
      schoolRepoUrl: dbState.school.githubRepoUrl,
      envRepo: process.env.VITE_GITHUB_REPO,
      githubToken: process.env.GITHUB_TOKEN,
    });
    res.json(result);
  });

  app.get('/api/github/release-download', async (req, res) => {
    await ensureHydrated();
    const target = await resolveGitHubDownloadTarget({
      repoInput: req.query.repo,
      schoolRepoUrl: dbState.school.githubRepoUrl,
      envRepo: process.env.VITE_GITHUB_REPO,
      githubToken: process.env.GITHUB_TOKEN,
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
    await ensureHydrated();
    const { email, passcode, consentGranted, location } = req.body as {
      email?: string;
      passcode?: string;
      consentGranted?: boolean;
      location?: UserLocation;
    };

    if (dbState.adminCredentialsHash) {
      res.status(409).json({ error: 'Kredensial admin sudah diklaim sebelumnya.' });
      return;
    }

    if (!consentGranted || !location || typeof location.latitude !== 'number') {
      appendAuditLog({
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

    const hash = hashSecret(passcode);
    dbState.adminCredentialsHash = hash;
    dbState.userPasswords[cleanEmail] = hash;

    let adminUser = dbState.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!adminUser) {
      adminUser = {
        id: 'usr-admin',
        name: 'Kepala Sekolah / Admin Utama',
        email: cleanEmail,
        role: 'admin',
        avatarInitials: cleanEmail.slice(0, 2).toUpperCase(),
        active: true,
        createdAt: new Date().toISOString(),
      };
      dbState.users.unshift(adminUser);
    } else {
      adminUser.role = 'admin';
    }
    await persistState();

    const otp = String(crypto.randomInt(100000, 999999));
    const challengeId = crypto.randomUUID();
    const encryptedEnvelope = createEncrypted2FACode(cleanEmail, otp);

    const challengeObj: Pending2FAChallenge = {
      challengeId,
      email: cleanEmail,
      userId: adminUser.id,
      role: 'admin',
      name: adminUser.name,
      otpHash: crypto.createHash('sha256').update(otp).digest('hex'),
      encryptedEnvelope,
      location,
      consentGranted: true,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    const savedInPostgres = await save2FAChallengePostgres(
      challengeId,
      cleanEmail,
      encryptVaultPayload(challengeObj),
      challengeObj.expiresAt
    );
    if (!savedInPostgres) {
      pending2FAMemory.set(challengeId, challengeObj);
    }

    const emailContent = build2FAEmailContent({ otp, purpose: 'claim' });
    const smtpStatus = await sendEmailWithStatus({
      to: cleanEmail,
      ...emailContent,
    });
    const sentViaSmtp = smtpStatus === 'sent';

    appendAuditLog({
      userId: adminUser.id,
      userEmail: cleanEmail,
      userName: adminUser.name,
      role: 'admin',
      action: 'ADMIN_CLAIMED_2FA_SENT',
      module: 'Autentikasi',
      detail: 'Klaim admin pertama berhasil, kode enkripsi 2FA diterbitkan.',
      status: 'ALLOWED',
      location,
      req,
    });

    res.json({
      challengeId,
      email: cleanEmail,
      sentViaSmtp,
      smtpStatus,
      encryptedEnvelope,
      previewOtp: sentViaSmtp ? undefined : otp,
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    await ensureHydrated();
    const { email, identifier, passcode, googleIdToken, googleAccessToken, consentGranted, location } =
      req.body as {
        email?: string;
        identifier?: string;
        passcode?: string;
        googleIdToken?: string;
        googleAccessToken?: string;
        consentGranted?: boolean;
        location?: UserLocation;
      };

    const cleanIdentifier = (identifier || email || '').trim().toLowerCase();

    if (!consentGranted || !location || typeof location.latitude !== 'number') {
      appendAuditLog({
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
        const gData = (await gRes.json()) as { email?: string; email_verified?: string };
        if (!gData.email || gData.email_verified !== 'true') {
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

    const user = dbState.users.find(
      (u) =>
        u.email.toLowerCase() === verifiedEmail ||
        u.id.toLowerCase() === verifiedEmail ||
        (!googleIdToken && !googleAccessToken && u.role.toLowerCase() === verifiedEmail)
    );
    if (!user) {
      appendAuditLog({
        userId: 'unknown',
        userEmail: verifiedEmail || 'unknown',
        userName: 'Belum Terdaftar',
        role: 'unknown',
        action: 'LOGIN_UNREGISTERED_REDIRECT',
        module: 'Autentikasi',
        detail: `Akun ${verifiedEmail || '(kosong)'} tidak terdaftar di database; diarahkan ke pendaftaran mandiri.`,
        status: 'ALERT',
        location,
        req,
      });
      res.status(404).json({
        error: 'ID Pengguna / Email belum terdaftar pada database. Silakan daftarkan akun baru.',
        accountNotRegistered: true,
        suggestedIdentifier: verifiedEmail,
      });
      return;
    }

    if (!user.active) {
      appendAuditLog({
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
        dbState.userPasswords[verifiedEmail] ||
        (user.role === 'admin' ? dbState.adminCredentialsHash : undefined);

      const validPass = storedUserHash ? verifySecret(passcode, storedUserHash) : false;

      if (!validPass) {
        appendAuditLog({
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
    const encryptedEnvelope = createEncrypted2FACode(user.email, otp);

    const challengeObj: Pending2FAChallenge = {
      challengeId,
      email: user.email,
      userId: user.id,
      role: user.role,
      name: user.name,
      otpHash: crypto.createHash('sha256').update(otp).digest('hex'),
      encryptedEnvelope,
      location,
      consentGranted: true,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    const savedInPostgres = await save2FAChallengePostgres(
      challengeId,
      user.email,
      encryptVaultPayload(challengeObj),
      challengeObj.expiresAt
    );
    if (!savedInPostgres) {
      pending2FAMemory.set(challengeId, challengeObj);
    }

    const emailContent = build2FAEmailContent({ otp, purpose: 'login' });
    const smtpStatus = await sendEmailWithStatus({
      to: user.email,
      ...emailContent,
    });
    const sentViaSmtp = smtpStatus === 'sent';

    appendAuditLog({
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      role: user.role,
      action: '2FA_CHALLENGE_ISSUED',
      module: 'Autentikasi',
      detail: `Kode enkripsi 2FA dikirim ke ${user.email}.`,
      status: 'ALLOWED',
      location,
      req,
    });

    res.json({
      challengeId,
      email: user.email,
      sentViaSmtp,
      smtpStatus,
      encryptedEnvelope,
      previewOtp: sentViaSmtp ? undefined : otp,
      isNewRegistration: false,
    });
  });

  app.post('/api/auth/register', async (req, res) => {
    await ensureHydrated();
    const { identifier, email, password, confirmPassword, consentGranted, location } = req.body as {
      identifier?: string;
      email?: string;
      password?: string;
      confirmPassword?: string;
      consentGranted?: boolean;
      location?: UserLocation;
    };

    const cleanIdentifier = (identifier || email || '').trim().toLowerCase();

    if (!consentGranted || !location || typeof location.latitude !== 'number') {
      appendAuditLog({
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

    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Kata sandi wajib diisi minimal 6 karakter.' });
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

    const existingUser = dbState.users.find(
      (u) =>
        u.email.toLowerCase() === cleanIdentifier ||
        u.id.toLowerCase() === cleanIdentifier ||
        u.role.toLowerCase() === cleanIdentifier
    );
    if (existingUser) {
      res.status(409).json({
        error: 'ID Pengguna / Email sudah terdaftar. Silakan masuk melalui halaman login.',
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
    const encryptedEnvelope = createEncrypted2FACode(cleanIdentifier, otp);

    const challengeObj: Pending2FAChallenge = {
      challengeId,
      email: cleanIdentifier,
      userId,
      role: 'guru',
      name: displayName,
      otpHash: crypto.createHash('sha256').update(otp).digest('hex'),
      encryptedEnvelope,
      location,
      consentGranted: true,
      expiresAt: Date.now() + 5 * 60 * 1000,
      pendingRegistration: {
        passwordHash: hashSecret(password),
      },
    };

    const savedInPostgres = await save2FAChallengePostgres(
      challengeId,
      cleanIdentifier,
      encryptVaultPayload(challengeObj),
      challengeObj.expiresAt
    );
    if (!savedInPostgres) {
      pending2FAMemory.set(challengeId, challengeObj);
    }

    const regEmailContent = build2FAEmailContent({ otp, purpose: 'register' });
    const smtpStatus: SmtpStatus = cleanIdentifier.includes('@')
      ? await sendEmailWithStatus({
          to: cleanIdentifier,
          ...regEmailContent,
        })
      : 'unconfigured';
    const sentViaSmtp = smtpStatus === 'sent';

    appendAuditLog({
      userId,
      userEmail: cleanIdentifier,
      userName: displayName,
      role: 'guru',
      action: 'REGISTER_2FA_ISSUED',
      module: 'Autentikasi',
      detail: `Kode 2FA pendaftaran akun baru diterbitkan untuk ${cleanIdentifier}.`,
      status: 'ALLOWED',
      location,
      req,
    });

    res.json({
      challengeId,
      email: cleanIdentifier,
      sentViaSmtp,
      smtpStatus,
      encryptedEnvelope,
      previewOtp: sentViaSmtp ? undefined : otp,
      isNewRegistration: true,
    });
  });

  app.post('/api/auth/2fa/verify', async (req, res) => {
    await ensureHydrated();
    const { challengeId, otp } = req.body as { challengeId?: string; otp?: string };
    if (!challengeId || !otp) {
      res.status(400).json({ error: 'Challenge ID dan kode OTP wajib diisi.' });
      return;
    }

    let challenge: Pending2FAChallenge | undefined;

    if (isPostgresConfigured()) {
      const pgEnc = await consume2FAChallengePostgres(challengeId);
      if (pgEnc) {
        try {
          challenge = decryptVaultPayload<Pending2FAChallenge>(pgEnc);
        } catch {
          challenge = undefined;
        }
      }
    }

    if (!challenge) {
      challenge = pending2FAMemory.get(challengeId);
      pending2FAMemory.delete(challengeId);
    }

    if (!challenge || Date.now() > challenge.expiresAt) {
      res.status(401).json({ error: 'Sesi verifikasi 2FA kedaluwarsa. Silakan ulangi login.' });
      return;
    }

    const incomingHash = crypto.createHash('sha256').update(otp.trim()).digest('hex');
    const a = Buffer.from(incomingHash);
    const b = Buffer.from(challenge.otpHash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      appendAuditLog({
        userId: challenge.userId,
        userEmail: challenge.email,
        userName: challenge.name,
        role: challenge.role,
        action: '2FA_INVALID_CODE',
        module: 'Autentikasi',
        detail: 'Kode verifikasi 2FA salah.',
        status: 'ALERT',
        location: challenge.location,
        req,
      });
      res.status(401).json({ error: 'Kode enkripsi 2FA tidak valid.' });
      return;
    }

    if (challenge.pendingRegistration) {
      const duplicate = dbState.users.find(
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
      dbState.users.push(newUser);
      dbState.userPasswords[challenge.email.toLowerCase()] = challenge.pendingRegistration.passwordHash;
      await persistState();
    } else {
      const user = dbState.users.find((u) => u.id === challenge.userId);
      if (user) {
        user.lastLoginAt = new Date().toISOString();
        user.lastLocation = challenge.location;
        await persistState();
      }
    }

    const token = signSessionToken({
      userId: challenge.userId,
      email: challenge.email,
      name: challenge.name,
      role: challenge.role,
      location: challenge.location,
      consentGranted: true,
      exp: Date.now() + 8 * 60 * 60 * 1000,
    });

    appendAuditLog({
      userId: challenge.userId,
      userEmail: challenge.email,
      userName: challenge.name,
      role: challenge.role,
      action: challenge.pendingRegistration ? 'REGISTER_2FA_VERIFIED' : 'LOGIN_VERIFIED',
      module: 'Autentikasi',
      detail: challenge.pendingRegistration
        ? `Pendaftaran mandiri + verifikasi 2FA terkonfirmasi untuk ${challenge.email} (${challenge.location.latitude.toFixed(4)}, ${challenge.location.longitude.toFixed(4)}).`
        : `Login Google Email + 2FA terverifikasi (${challenge.location.latitude.toFixed(4)}, ${challenge.location.longitude.toFixed(4)}).`,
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
        location: challenge.location,
      },
    });
  });

  app.post('/api/security/blocked-attempt', async (req, res) => {
    await ensureHydrated();
    const { email, reason } = req.body as { email?: string; reason?: string };
    const entry = appendAuditLog({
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

  app.post('/api/media/cloudinary-sign', requireAuth(['admin', 'operator']), (req: AuthedRequest, res) => {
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

    // When Prisma Postgres is connected, query directly under the caller's SQL RLS context
    // so PostgreSQL itself enforces per-role row visibility (Lapis 2 defense in depth).
    if (isPostgresConfigured()) {
      try {
        const rlsSnapshot = await loadAuthorizedSnapshotFromPostgres({
          userId: s.userId,
          role: s.role,
          email: s.email,
        });
        if (rlsSnapshot) {
          res.json({
            ...rlsSnapshot,
            finance: s.role === 'guru' ? [] : rlsSnapshot.finance,
            users: s.role === 'admin' ? rlsSnapshot.users : [],
            auditLogs:
              s.role === 'admin'
                ? rlsSnapshot.auditLogs
                : rlsSnapshot.auditLogs.filter((l) => l.userEmail.toLowerCase() === s.email.toLowerCase()),
            weeklyReports: s.role === 'admin' ? rlsSnapshot.weeklyReports : [],
          });
          return;
        }
      } catch (err) {
        console.error('Prisma Postgres RLS snapshot fallback:', err);
      }
    }

    res.json({
      school: dbState.school,
      students: dbState.students,
      staff: dbState.staff,
      letters: dbState.letters,
      inventory: dbState.inventory,
      finance: s.role === 'guru' ? [] : dbState.finance,
      users: s.role === 'admin' ? dbState.users : [],
      auditLogs:
        s.role === 'admin'
          ? dbState.auditLogs
          : dbState.auditLogs.filter((l) => l.userEmail.toLowerCase() === s.email.toLowerCase()),
      weeklyReports: s.role === 'admin' ? dbState.weeklyReports : [],
    });
  });

  app.put('/api/school', requireAuth(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const updated: SchoolProfile = {
      ...dbState.school,
      ...req.body,
      updatedAt: new Date().toISOString(),
    };
    dbState.school = updated;
    await persistState();
    appendAuditLog({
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
    res.json(updated);
  });

  app.post('/api/students', requireAuth(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const body = req.body as Partial<Student>;
    if (!body.nama || !body.nisn || !body.tanggalLahir) {
      res.status(400).json({ error: 'Nama, NISN, dan Tanggal Lahir wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: Student = {
      id: `stu-${Date.now()}`,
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
    dbState.students = [created, ...dbState.students];
    await persistState();
    appendAuditLog({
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
    res.status(201).json(created);
  });

  app.post('/api/students/import', requireAuth(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const rows = (req.body as { rows?: Array<Partial<Student>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor siswa wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;

    for (const row of rows) {
      const nama = (row.nama || '').trim();
      const nisn = (row.nisn || '').trim();
      if (!nama || !nisn) continue;
      const cleanNik = (row.nik || '').trim();

      const existingIdx = dbState.students.findIndex(
        (st) => st.nisn.trim() === nisn || (cleanNik !== '' && st.nik.trim() === cleanNik)
      );

      if (existingIdx >= 0) {
        const cur = dbState.students[existingIdx];
        dbState.students[existingIdx] = {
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
        dbState.students = [created, ...dbState.students];
        createdCount += 1;
      }
    }

    await persistState();
    appendAuditLog({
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
    res.json({ createdCount, updatedCount, students: dbState.students });
  });

  app.delete('/api/students/:id', requireAuth(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const target = dbState.students.find((x) => x.id === req.params.id);
    dbState.students = dbState.students.filter((x) => x.id !== req.params.id);
    await persistState();
    appendAuditLog({
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'DELETE_STUDENT',
      module: 'Data Siswa',
      detail: `Menghapus data siswa ${target?.nama || req.params.id}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    res.json({ deleted: true });
  });

  app.post('/api/staff', requireAuth(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const body = req.body as Partial<StaffMember>;
    if (!body.nama || !body.jabatan) {
      res.status(400).json({ error: 'Nama pegawai dan jabatan wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: StaffMember = {
      id: `stf-${Date.now()}`,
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
    dbState.staff = [created, ...dbState.staff];
    await persistState();
    appendAuditLog({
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
    res.status(201).json(created);
  });

  app.post('/api/staff/import', requireAuth(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const rows = (req.body as { rows?: Array<Partial<StaffMember>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor pegawai wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;

    for (const row of rows) {
      const nama = (row.nama || '').trim();
      if (!nama) continue;
      const cleanNip = (row.nipAtauNipppk || '-').trim();
      const cleanNik = (row.nik || '').trim();

      const existingIdx = dbState.staff.findIndex(
        (st) =>
          (cleanNip !== '' && cleanNip !== '-' && st.nipAtauNipppk.trim() === cleanNip) ||
          (cleanNik !== '' && st.nik.trim() === cleanNik) ||
          st.nama.trim().toLowerCase() === nama.toLowerCase()
      );

      if (existingIdx >= 0) {
        const cur = dbState.staff[existingIdx];
        dbState.staff[existingIdx] = {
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
        dbState.staff = [created, ...dbState.staff];
        createdCount += 1;
      }
    }

    await persistState();
    appendAuditLog({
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
    res.json({ createdCount, updatedCount, staff: dbState.staff });
  });

  app.delete('/api/staff/:id', requireAuth(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const target = dbState.staff.find((x) => x.id === req.params.id);
    dbState.staff = dbState.staff.filter((x) => x.id !== req.params.id);
    await persistState();
    appendAuditLog({
      userId: s.userId,
      userEmail: s.email,
      userName: s.name,
      role: s.role,
      action: 'DELETE_STAFF',
      module: 'Data Pegawai',
      detail: `Menghapus data pegawai ${target?.nama || req.params.id}.`,
      status: 'ALLOWED',
      location: s.location,
      req,
    });
    res.json({ deleted: true });
  });

  app.post('/api/letters', requireAuth(['admin', 'operator', 'guru', 'bendahara']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const body = req.body as Partial<OfficialLetter>;
    if (!body.perihal || !body.nomorSurat) {
      res.status(400).json({ error: 'Nomor surat dan perihal wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: OfficialLetter = {
      id: `let-${Date.now()}`,
      arah: body.arah === 'masuk' ? 'masuk' : 'keluar',
      templateId: body.templateId,
      kategoriFormat: body.kategoriFormat || 'surat_dinas',
      judulDokumen: body.judulDokumen,
      barcodeCode: body.barcodeCode || `SDN1-${Date.now().toString().slice(-6)}`,
      klasifikasiKode: body.klasifikasiKode || '421.2',
      nomorUrut: body.nomorUrut || dbState.letters.length + 1,
      nomorSurat: body.nomorSurat.trim(),
      nomorManual: Boolean(body.nomorManual),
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
    dbState.letters = [created, ...dbState.letters];
    await persistState();
    appendAuditLog({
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
    res.status(201).json(created);
  });

  app.patch('/api/letters/:id/approve', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const { status, catatanPersetujuan } = req.body as {
      status?: OfficialLetter['status'];
      catatanPersetujuan?: string;
    };
    const letter = dbState.letters.find((l) => l.id === req.params.id);
    if (!letter) {
      res.status(404).json({ error: 'Surat tidak ditemukan.' });
      return;
    }
    letter.status = status || 'Disetujui';
    letter.approvedBy = s.email;
    letter.catatanPersetujuan = catatanPersetujuan || '';
    letter.updatedAt = new Date().toISOString();
    await persistState();
    appendAuditLog({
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
    res.json(letter);
  });

  app.patch('/api/letters/:id/sign', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const { digitalSignature } = req.body as { digitalSignature?: OfficialLetter['digitalSignature'] };
    const letter = dbState.letters.find((l) => l.id === req.params.id);
    if (!letter || !digitalSignature) {
      res.status(400).json({ error: 'Data surat atau sertifikat tanda tangan tidak lengkap.' });
      return;
    }
    letter.digitalSignature = digitalSignature;
    letter.status = 'Ditandatangani';
    letter.approvedBy = s.email;
    letter.updatedAt = new Date().toISOString();
    await persistState();
    appendAuditLog({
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
    res.json(letter);
  });

  app.post('/api/inventory', requireAuth(['admin', 'operator', 'bendahara']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const body = req.body as Partial<InventoryItem>;
    if (!body.namaBarang || !body.kodeBarang) {
      res.status(400).json({ error: 'Kode dan nama barang wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: InventoryItem = {
      id: `inv-${Date.now()}`,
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
    dbState.inventory = [created, ...dbState.inventory];
    await persistState();
    appendAuditLog({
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
    res.status(201).json(created);
  });

  app.post('/api/inventory/import', requireAuth(['admin', 'operator', 'bendahara']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const rows = (req.body as { rows?: Array<Partial<InventoryItem>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor inventaris wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;

    for (const row of rows) {
      const kodeBarang = (row.kodeBarang || '').trim();
      const namaBarang = (row.namaBarang || '').trim();
      if (!kodeBarang || !namaBarang) continue;

      const existingIdx = dbState.inventory.findIndex(
        (item) => item.kodeBarang.trim().toLowerCase() === kodeBarang.toLowerCase()
      );

      if (existingIdx >= 0) {
        const cur = dbState.inventory[existingIdx];
        dbState.inventory[existingIdx] = {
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
        dbState.inventory = [created, ...dbState.inventory];
        createdCount += 1;
      }
    }

    await persistState();
    appendAuditLog({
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
    res.json({ createdCount, updatedCount, inventory: dbState.inventory });
  });

  app.post('/api/finance', requireAuth(['admin', 'bendahara']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const body = req.body as Partial<FinanceEntry>;
    if (!body.uraian || typeof body.jumlah !== 'number') {
      res.status(400).json({ error: 'Uraian dan nominal transaksi wajib diisi.' });
      return;
    }
    const now = new Date().toISOString();
    const created: FinanceEntry = {
      id: `fin-${Date.now()}`,
      tanggal: body.tanggal || now.slice(0, 10),
      kodeRekening: body.kodeRekening || '5.1.2.01',
      uraian: body.uraian.trim(),
      jenis: body.jenis === 'Penerimaan' ? 'Penerimaan' : 'Pengeluaran',
      sumberDana: body.sumberDana || 'BOS Reguler',
      jumlah: Math.max(0, Number(body.jumlah)),
      penanggungJawab: body.penanggungJawab || s.name,
      nomorBukti: body.nomorBukti || `BKU-${Date.now().toString().slice(-5)}`,
      status: s.role === 'admin' ? 'Terverifikasi' : 'Menunggu Audit',
      createdAt: now,
      updatedAt: now,
    };
    dbState.finance = [created, ...dbState.finance];
    await persistState();
    appendAuditLog({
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
    res.status(201).json(created);
  });

  app.post('/api/finance/import', requireAuth(['admin', 'bendahara']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const rows = (req.body as { rows?: Array<Partial<FinanceEntry>> })?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) {
      res.status(400).json({ error: 'Data impor keuangan wajib berupa daftar 1–1000 baris.' });
      return;
    }

    const now = new Date().toISOString();
    let createdCount = 0;
    let updatedCount = 0;

    for (const row of rows) {
      const uraian = (row.uraian || '').trim();
      if (!uraian || typeof row.jumlah !== 'number') continue;
      const nomorBukti = (row.nomorBukti || '').trim();

      const existingIdx = nomorBukti
        ? dbState.finance.findIndex(
            (f) => f.nomorBukti.trim().toLowerCase() === nomorBukti.toLowerCase()
          )
        : -1;

      if (existingIdx >= 0) {
        const cur = dbState.finance[existingIdx];
        dbState.finance[existingIdx] = {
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
        dbState.finance = [created, ...dbState.finance];
        createdCount += 1;
      }
    }

    await persistState();
    appendAuditLog({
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
    res.json({ createdCount, updatedCount, finance: dbState.finance });
  });

  app.post('/api/admin/users', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const { name, email, role, passcode } = req.body as {
      name?: string;
      email?: string;
      role?: UserRole;
      passcode?: string;
    };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!name || !cleanEmail.includes('@') || !role) {
      res.status(400).json({ error: 'Nama, email Google, dan peran wajib diisi.' });
      return;
    }
    if (dbState.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'Email tersebut sudah terdaftar.' });
      return;
    }
    const newUser: UserAccount = {
      id: `usr-${Date.now()}`,
      name: name.trim(),
      email: cleanEmail,
      role,
      avatarInitials: name
        .split(' ')
        .slice(0, 2)
        .map((p) => p[0])
        .join('')
        .toUpperCase(),
      active: true,
      createdAt: new Date().toISOString(),
    };
    if (passcode && passcode.length >= 6) {
      dbState.userPasswords[cleanEmail] = hashSecret(passcode);
    }
    dbState.users = [...dbState.users, newUser];
    await persistState();
    appendAuditLog({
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
    const { role, active } = req.body as { role?: UserRole; active?: boolean };
    const target = dbState.users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    if (role) target.role = role;
    if (typeof active === 'boolean') target.active = active;
    await persistState();
    appendAuditLog({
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

  app.get('/api/admin/activity-stream', (req, res) => {
    const token = String(req.query.token || '');
    const session = verifySessionToken(token);
    if (!session || session.role !== 'admin') {
      res.status(403).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientId = crypto.randomUUID();
    const client = { id: clientId, res };
    sseClients.add(client);

    req.on('close', () => {
      sseClients.delete(client);
    });
  });

  app.post('/api/admin/weekly-report/send', requireAuth(['admin']), async (req: AuthedRequest, res) => {
    const s = req.session!;
    const { recipientEmail } = req.body as { recipientEmail?: string };
    const record = await generateAndSendWeeklyReport(recipientEmail);
    appendAuditLog({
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

  return { app, generateAndSendWeeklyReport, getLastReportTime: () => dbState.lastWeeklyReportAt };
}
