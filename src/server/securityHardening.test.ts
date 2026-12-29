import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createExpressApp } from './createApp.ts';

describe('Security & Reliability Hardening Regressions', () => {
  let server: Server | undefined;
  let baseUrl = '';
  let tmpDir = '';

  const validLocation = {
    latitude: -8.6705,
    longitude: 115.2126,
    accuracy: 15,
    cityHint: 'Denpasar',
    capturedAt: new Date().toISOString(),
  };

  async function api(
    method: string,
    urlPath: string,
    body?: unknown,
    token?: string
  ): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }

  async function claimAdminAndLogin(schoolId: string, email: string): Promise<string> {
    const claim = await api('POST', '/api/auth/claim-admin', {
      schoolId,
      email,
      passcode: 'AdminStrong#2026',
      consentGranted: true,
      location: validLocation,
    });
    expect(claim.status).toBe(200);
    expect(claim.data.previewOtp).toBeTruthy();

    const verified = await api('POST', '/api/auth/2fa/verify', {
      schoolId,
      challengeId: claim.data.challengeId,
      otp: claim.data.previewOtp,
    });
    expect(verified.status).toBe(200);
    expect(verified.data.token).toBeTruthy();
    return verified.data.token as string;
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simpul-hardening-test-'));
    const vaultFilePath = path.join(tmpDir, 'vault.enc.json');
    const { app } = createExpressApp({ vaultFilePath });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server!.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('keeps claim-admin pending until 2FA succeeds and allows up to 3 OTP attempts', async () => {
    const schoolId = 'claim-pending-school';

    const claim = await api('POST', '/api/auth/claim-admin', {
      schoolId,
      email: 'kepsek@pending.id',
      passcode: 'AdminStrong#2026',
      consentGranted: true,
      location: validLocation,
    });
    expect(claim.status).toBe(200);
    expect(claim.data.previewOtp).toBeTruthy();

    // Admin must NOT be locked in before OTP is verified
    const statusBefore = await api('GET', `/api/auth/bootstrap-status?schoolId=${schoolId}`);
    expect(statusBefore.data.requiresFirstRunClaim).toBe(true);

    // First wrong OTP should still allow retries (remaining: 2)
    const wrongOtp = claim.data.previewOtp === '000000' ? '111111' : '000000';
    const try1 = await api('POST', '/api/auth/2fa/verify', {
      schoolId,
      challengeId: claim.data.challengeId,
      otp: wrongOtp,
    });
    expect(try1.status).toBe(401);
    expect(String(try1.data.error)).toContain('Sisa percobaan: 2');

    // Correct OTP on attempt 2 should succeed and finalize admin claim
    const try2 = await api('POST', '/api/auth/2fa/verify', {
      schoolId,
      challengeId: claim.data.challengeId,
      otp: claim.data.previewOtp,
    });
    expect(try2.status).toBe(200);
    expect(try2.data.user.role).toBe('admin');

    const statusAfter = await api('GET', `/api/auth/bootstrap-status?schoolId=${schoolId}`);
    expect(statusAfter.data.requiresFirstRunClaim).toBe(false);

    // Verify 3 consecutive wrong OTP attempts destroy the challenge
    const login2 = await api('POST', '/api/auth/login', {
      schoolId,
      identifier: 'kepsek@pending.id',
      passcode: 'AdminStrong#2026',
      consentGranted: true,
      location: validLocation,
    });
    expect(login2.status).toBe(200);
    const badCode = login2.data.previewOtp === '123456' ? '654321' : '123456';
    for (let i = 0; i < 3; i++) {
      const r = await api('POST', '/api/auth/2fa/verify', {
        schoolId,
        challengeId: login2.data.challengeId,
        otp: badCode,
      });
      expect(r.status).toBe(401);
    }
    const afterMax = await api('POST', '/api/auth/2fa/verify', {
      schoolId,
      challengeId: login2.data.challengeId,
      otp: login2.data.previewOtp,
    });
    expect(afterMax.status).toBe(401);
  });

  it('never leaks previewOtp when SMTP send fails', async () => {
    const prevHost = process.env.SMTP_HOST;
    const prevPort = process.env.SMTP_PORT;
    const prevUser = process.env.SMTP_USER;
    const prevPass = process.env.SMTP_PASS;
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = '1';
    process.env.SMTP_USER = 'fake@audit.id';
    process.env.SMTP_PASS = 'fakepass';
    try {
      const res = await api('POST', '/api/auth/claim-admin', {
        schoolId: 'smtp-fail-school',
        email: 'admin@smtpfail.id',
        passcode: 'AdminStrong#2026',
        consentGranted: true,
        location: validLocation,
      });
      expect(res.status).toBe(503);
      expect(res.data.smtpStatus).toBe('send_failed');
      expect(res.data.previewOtp).toBeUndefined();
    } finally {
      if (prevHost === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = prevHost;
      if (prevPort === undefined) delete process.env.SMTP_PORT;
      else process.env.SMTP_PORT = prevPort;
      if (prevUser === undefined) delete process.env.SMTP_USER;
      else process.env.SMTP_USER = prevUser;
      if (prevPass === undefined) delete process.env.SMTP_PASS;
      else process.env.SMTP_PASS = prevPass;
    }
  });

  it('rejects ambiguous role login, validates digitalSignature, prevents same-ms ID collision, and accepts 2MB base64 payload', async () => {
    const schoolId = 'hardening-main-school';
    const claim = await api('POST', '/api/auth/claim-admin', {
      schoolId,
      email: 'admin@hardening.id',
      passcode: 'AdminStrong#2026',
      consentGranted: true,
      location: validLocation,
    });
    const verified = await api('POST', '/api/auth/2fa/verify', {
      schoolId,
      challengeId: claim.data.challengeId,
      otp: claim.data.previewOtp,
    });
    const adminToken = verified.data.token as string;

    // Ambiguous role login with 2 teachers
    await api(
      'POST',
      '/api/admin/users',
      { name: 'Guru A', email: 'gurua@hardening.id', role: 'guru', passcode: 'PassGuru123' },
      adminToken
    );
    await api(
      'POST',
      '/api/admin/users',
      { name: 'Guru B', email: 'gurub@hardening.id', role: 'guru', passcode: 'PassGuru123' },
      adminToken
    );
    const ambig = await api('POST', '/api/auth/login', {
      schoolId,
      identifier: 'guru',
      passcode: 'PassGuru123',
      consentGranted: true,
      location: validLocation,
    });
    expect(ambig.status).toBe(400);
    expect(String(ambig.data.error)).toContain('2 akun');

    // Same-ms ID collision check
    const origNow = Date.now;
    Date.now = () => 1700000000000;
    try {
      const s1 = await api(
        'POST',
        '/api/students',
        {
          nisn: '0011112222',
          nik: '5171012345670001',
          nama: 'Siswa Satu',
          jenisKelamin: 'L',
          tempatLahir: 'Denpasar',
          tanggalLahir: '2016-01-01',
          agama: 'Hindu',
          kelas: '4',
          rombel: '4A',
          alamat: 'Jl. Test',
          namaWali: 'Wali',
          kontakWali: '081234567890',
          statusDapodik: 'Terverifikasi',
        },
        adminToken
      );
      const s2 = await api(
        'POST',
        '/api/students',
        {
          nisn: '0033334444',
          nik: '5171012345670002',
          nama: 'Siswa Dua',
          jenisKelamin: 'P',
          tempatLahir: 'Denpasar',
          tanggalLahir: '2016-01-01',
          agama: 'Hindu',
          kelas: '4',
          rombel: '4A',
          alamat: 'Jl. Test',
          namaWali: 'Wali',
          kontakWali: '081234567890',
          statusDapodik: 'Terverifikasi',
        },
        adminToken
      );
      expect(s1.status).toBe(201);
      expect(s2.status).toBe(201);
      expect(s1.data.id).not.toBe(s2.data.id);
    } finally {
      Date.now = origNow;
    }

    // Strict digitalSignature validation
    const createdLetter = await api(
      'POST',
      '/api/letters',
      {
        arah: 'keluar',
        nomorSurat: '421.2/001/HARD/2026',
        perihal: 'Uji Validasi TTE',
        tujuanAtauPengirim: 'Tujuan',
        tanggalSurat: '',
        isiSurat: 'Isi surat uji',
        kopStyle: 'biasa',
        ukuranKertas: 'F4',
      },
      adminToken
    );
    expect(createdLetter.status).toBe(201);

    const badSign = await api(
      'PATCH',
      `/api/letters/${createdLetter.data.id}/sign`,
      { digitalSignature: 'invalid-string' },
      adminToken
    );
    expect(badSign.status).toBe(400);

    const goodSign = await api(
      'PATCH',
      `/api/letters/${createdLetter.data.id}/sign`,
      {
        digitalSignature: {
          signedBy: 'Kepala Sekolah',
          signerNip: '197001011999011001',
          signerRole: 'admin',
          certificateId: 'CERT-2026-001',
          algorithm: 'ECDSA-P256-SHA256',
          documentHash: 'abc123def456',
          signatureBase64: 'c2lnbmF0dXJl',
          publicKeyJwk: '{"kty":"EC"}',
          signedAt: new Date().toISOString(),
          verified: true,
        },
      },
      adminToken
    );
    expect(goodSign.status).toBe(200);
    expect(goodSign.data.status).toBe('Ditandatangani');

    // 2MB base64 PNG JSON body on the REAL endpoint (PUT /api/school) must NOT fail with 413 Payload Too Large
    const twoMbPngBase64 = 'data:image/png;base64,' + Buffer.alloc(2 * 1024 * 1024).toString('base64');
    const uploadRes = await api(
      'PUT',
      '/api/school',
      { logoDinasUrl: twoMbPngBase64 },
      adminToken
    );
    expect(uploadRes.status).toBe(200);
    expect(uploadRes.status).not.toBe(413);
  });

  it('rejects invalid roles and short passcodes in admin user management', async () => {
    const adminToken = await claimAdminAndLogin('school-rbac-check', 'kepsek@sekolah.test');

    const badRoleCreate = await api(
      'POST',
      '/api/admin/users',
      {
        name: 'Penyusup',
        email: 'badrole@sekolah.test',
        role: 'superhacker',
        passcode: 'rahasia123',
      },
      adminToken
    );
    expect(badRoleCreate.status).toBe(400);

    const shortPassCreate = await api(
      'POST',
      '/api/admin/users',
      {
        name: 'Sandi Pendek',
        email: 'short@sekolah.test',
        role: 'guru',
        passcode: '123',
      },
      adminToken
    );
    expect(shortPassCreate.status).toBe(400);

    const validCreate = await api(
      'POST',
      '/api/admin/users',
      {
        name: 'Guru Valid',
        email: 'guru@sekolah.test',
        role: 'guru',
        passcode: 'rahasia123',
      },
      adminToken
    );
    expect(validCreate.status).toBe(201);

    const badRolePatch = await api(
      'PATCH',
      `/api/admin/users/${validCreate.data.id}/role`,
      { role: 'invalid_role' },
      adminToken
    );
    expect(badRolePatch.status).toBe(400);
  });

  it('uses school-scoped prefixes for letter barcodes and finance receipts instead of SDN1-', async () => {
    const adminToken = await claimAdminAndLogin('smpn99-bali', 'admin@smpn99.test');

    await api(
      'PUT',
      '/api/school',
      {
        namaSekolah: 'SMP Negeri 99 Bali',
        kodeSuratSekolah: 'SMPN99',
      },
      adminToken
    );

    const letterRes = await api(
      'POST',
      '/api/letters',
      {
        arah: 'keluar',
        nomorSurat: '005/001/SMPN99/XII/2026',
        perihal: 'Undangan Rapat',
        tujuanAtauPengirim: 'Orang Tua',
        tanggalSurat: '2026-12-28',
        isiSurat: 'Isi surat uji',
      },
      adminToken
    );
    expect(letterRes.status).toBe(201);
    expect(String(letterRes.data.barcodeCode)).toMatch(/^SMPN99-[A-Z0-9]{8}$/);
    expect(String(letterRes.data.barcodeCode)).not.toContain('SDN1-');

    const finRes = await api(
      'POST',
      '/api/finance',
      {
        tanggal: '2026-12-28',
        kodeRekening: '5.1.2.01',
        uraian: 'ATK Ujian',
        jenis: 'Pengeluaran',
        sumberDana: 'BOS Reguler',
        jumlah: 150000,
      },
      adminToken
    );
    expect(finRes.status).toBe(201);
    expect(String(finRes.data.nomorBukti)).toMatch(/^BKU-SMPN99-[A-Z0-9]{8}$/);
  });

  it('does not fall back to hardcoded personal email for weekly reports on an empty school', async () => {
    const tmpVault = path.join(os.tmpdir(), `simpul-report-test-${Date.now()}.enc.json`);
    const created = createExpressApp({ vaultFilePath: tmpVault });
    try {
      const report = await created.generateAndSendWeeklyReport(undefined, 'brand-new-empty-school');
      expect(report.recipientEmail).toBe('');
      expect(report.deliveryStatus).toContain('Dilewati');
      const ids = await created.getKnownSchoolIds();
      expect(ids).toContain('brand-new-empty-school');
    } finally {
      for (const f of [tmpVault, tmpVault.replace('.enc.json', '.brand-new-empty-school.enc.json')]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
      // Also clean custom pattern vault file created by resolveTenantVaultFile
      const dir = path.dirname(tmpVault);
      const base = path.basename(tmpVault, '.json');
      const alt = path.join(dir, `${base}.brand-new-empty-school.json`);
      if (fs.existsSync(alt)) fs.unlinkSync(alt);
    }
  });

  it('revokes sessions immediately on deactivation/demotion, assigns unique admin IDs, protects last admin, and validates letter approval status and user inputs', async () => {
    const schoolId = 'deep-fix-school';
    const adminToken = await claimAdminAndLogin(schoolId, 'kepsek@deepfix.sch.id');

    // Unique user IDs (no duplicate 'usr-admin')
    const snap = await api('GET', '/api/data/snapshot', undefined, adminToken);
    expect(snap.status).toBe(200);
    const ids = snap.data.users.map((u: any) => u.id);
    expect(new Set(ids).size).toBe(ids.length);

    // Reject whitespace name, weak email, and whitespace passcode
    const wsName = await api('POST', '/api/admin/users', { name: '   ', email: 'ws@deepfix.sch.id', role: 'guru' }, adminToken);
    const weakEmail = await api('POST', '/api/admin/users', { name: 'Bad Email', email: '@', role: 'guru' }, adminToken);
    const wsPass = await api('POST', '/api/admin/users', { name: 'Space Pass', email: 'sp@deepfix.sch.id', role: 'guru', passcode: '   ' }, adminToken);
    expect(wsName.status).toBe(400);
    expect(weakEmail.status).toBe(400);
    expect(wsPass.status).toBe(400);

    // Create a second admin, login, then demote & verify immediate 403 on admin route
    const admin2 = await api('POST', '/api/admin/users', { name: 'Admin Kedua', email: 'admin2@deepfix.sch.id', role: 'admin', passcode: 'AdminTwo123' }, adminToken);
    expect(admin2.status).toBe(201);
    const login2 = await api('POST', '/api/auth/login', { schoolId, email: 'admin2@deepfix.sch.id', passcode: 'AdminTwo123', consentGranted: true, location: validLocation });
    const ver2 = await api('POST', '/api/auth/2fa/verify', { schoolId, challengeId: login2.data.challengeId, otp: login2.data.previewOtp });
    const admin2Token = ver2.data.token as string;

    const demote2 = await api('PATCH', `/api/admin/users/${admin2.data.id}/role`, { role: 'guru' }, adminToken);
    expect(demote2.status).toBe(200);
    const demotedAdminCall = await api('POST', '/api/admin/weekly-report/send', {}, admin2Token);
    expect(demotedAdminCall.status).toBe(403);

    // Deactivate user & verify immediate 401 on snapshot
    const deactivate2 = await api('PATCH', `/api/admin/users/${admin2.data.id}/role`, { active: false }, adminToken);
    expect(deactivate2.status).toBe(200);
    const revokedCall = await api('GET', '/api/data/snapshot', undefined, admin2Token);
    expect(revokedCall.status).toBe(401);

    // Prevent removing/deactivating the last active admin
    const otherAdmins = snap.data.users.filter(
      (u: any) => u.role === 'admin' && u.active !== false && u.email !== 'kepsek@deepfix.sch.id'
    );
    for (const a of otherAdmins) {
      const r = await api('PATCH', `/api/admin/users/${a.id}/role`, { role: 'guru', active: false }, adminToken);
      expect(r.status).toBe(200);
    }
    const selfAdmin = snap.data.users.find((u: any) => u.email === 'kepsek@deepfix.sch.id');
    const lockoutAttempt = await api('PATCH', `/api/admin/users/${selfAdmin.id}/role`, { role: 'guru', active: false }, adminToken);
    expect(lockoutAttempt.status).toBe(400);

    // Validate letter approval status
    const letter = await api(
      'POST',
      '/api/letters',
      {
        arah: 'keluar',
        nomorSurat: '005/001/DF/XII/2026',
        perihal: 'Uji Status',
        tujuanAtauPengirim: 'TU',
        tanggalSurat: '2026-12-28',
        isiSurat: 'Isi surat uji',
      },
      adminToken
    );
    expect(letter.status).toBe(201);
    const badApprove = await api('PATCH', `/api/letters/${letter.data.id}/approve`, { status: 'INVALID_STATUS' }, adminToken);
    expect(badApprove.status).toBe(400);
    const goodApprove = await api('PATCH', `/api/letters/${letter.data.id}/approve`, { status: 'Disetujui' }, adminToken);
    expect(goodApprove.status).toBe(200);
    expect(goodApprove.data.status).toBe('Disetujui');
  });

  it('blocks non-admin Excel imports from overwriting existing records, rejects whitespace register passwords, and rejects negative finance amounts', async () => {
    const schoolId = 'import-guard-school';
    const adminToken = await claimAdminAndLogin(schoolId, 'kepsek@importguard.sch.id');

    // Whitespace-only password on self-registration must be rejected
    const wsReg = await api('POST', '/api/auth/register', {
      schoolId,
      email: 'space@importguard.sch.id',
      password: '      ',
      confirmPassword: '      ',
      consentGranted: true,
      location: validLocation,
    });
    expect(wsReg.status).toBe(400);

    // Negative finance amount must be rejected with 400
    const negFin = await api(
      'POST',
      '/api/finance',
      {
        tanggal: '2026-12-28',
        kodeRekening: '5.1.2.01',
        uraian: 'Negatif',
        jenis: 'Pengeluaran',
        sumberDana: 'BOS Reguler',
        jumlah: -50000,
      },
      adminToken
    );
    expect(negFin.status).toBe(400);

    // Create existing student as admin
    const stu = await api(
      'POST',
      '/api/students',
      {
        nama: 'Siswa Asli',
        nisn: '0123456789',
        nik: '5171010101120001',
        jenisKelamin: 'L',
        tempatLahir: 'Denpasar',
        tanggalLahir: '2012-01-01',
        agama: 'Hindu',
        kelas: '6',
        rombel: 'A',
        alamat: 'Jl. Asli',
        namaWali: 'Wali Asli',
        teleponWali: '081234567890',
      },
      adminToken
    );
    expect(stu.status).toBe(201);

    // Create guru account and attempt to overwrite existing student via Excel import
    const guru = await api(
      'POST',
      '/api/admin/users',
      { name: 'Guru Impor', email: 'guru@importguard.sch.id', role: 'guru', passcode: 'GuruPass123' },
      adminToken
    );
    expect(guru.status).toBe(201);
    const gLogin = await api('POST', '/api/auth/login', {
      schoolId,
      email: 'guru@importguard.sch.id',
      passcode: 'GuruPass123',
      consentGranted: true,
      location: validLocation,
    });
    const gVer = await api('POST', '/api/auth/2fa/verify', {
      schoolId,
      challengeId: gLogin.data.challengeId,
      otp: gLogin.data.previewOtp,
    });
    const guruToken = gVer.data.token as string;

    const guruImport = await api(
      'POST',
      '/api/students/import',
      {
        rows: [
          { nama: 'DIUBAH GURU', nisn: '0123456789', nik: '9999999999999999' },
          { nama: 'Siswa Baru', nisn: '0123456790', nik: '5171010101120002' },
        ],
      },
      guruToken
    );
    expect(guruImport.status).toBe(200);
    expect(guruImport.data.updatedCount).toBe(0);
    expect(guruImport.data.skippedExistingCount).toBe(1);
    expect(guruImport.data.createdCount).toBe(1);

    const adminSnap = await api('GET', '/api/data/snapshot', undefined, adminToken);
    const existing = adminSnap.data.students.find((x: any) => x.id === stu.data.id);
    expect(existing.nama).toBe('Siswa Asli');
    expect(existing.nik).toBe('5171010101120001');
  });

  it('persists school last letter number baseline and aligns manual outgoing letters without incoming hijacking', async () => {
    const schoolId = 'letter-seq-school';
    const adminToken = await claimAdminAndLogin(schoolId, 'kepsek@letterseq.sch.id');

    // Auto-extracts nomorUrutSuratTerakhir from nomorSuratTerakhir when sequence is omitted
    const schoolAuto = await api(
      'PUT',
      '/api/school',
      {
        nomorSuratTerakhir: '421.2/145/SDN1-TEST/XII/2026',
      },
      adminToken
    );
    expect(schoolAuto.status).toBe(200);
    expect(schoolAuto.data.nomorSuratTerakhir).toBe('421.2/145/SDN1-TEST/XII/2026');
    expect(schoolAuto.data.nomorUrutSuratTerakhir).toBe(145);

    // Explicit 0 resets school baseline so user can restart from 001 if desired
    const schoolReset = await api(
      'PUT',
      '/api/school',
      {
        nomorUrutSuratTerakhir: 0,
        nomorSuratTerakhir: '',
      },
      adminToken
    );
    expect(schoolReset.status).toBe(200);
    expect(schoolReset.data.nomorUrutSuratTerakhir).toBe(0);
    expect(schoolReset.data.nomorSuratTerakhir).toBe('');

    // Re-set school baseline to 145
    await api(
      'PUT',
      '/api/school',
      {
        nomorUrutSuratTerakhir: 145,
        nomorSuratTerakhir: '421.2/145/SDN1-TEST/XII/2026',
      },
      adminToken
    );

    // Incoming letter with high external number must not advance outgoing sequence
    const incoming = await api(
      'POST',
      '/api/letters',
      {
        arah: 'masuk',
        nomorSurat: '005/999/DISDIK/XII/2026',
        nomorManual: true,
        tanggalSurat: '2026-12-28',
        klasifikasiKode: '005',
        perihal: 'Surat Masuk Dinas',
        tujuanAtauPengirim: 'Dinas Pendidikan',
        isiSurat: 'Undangan rapat dinas.',
      },
      adminToken
    );
    expect(incoming.status).toBe(201);
    expect(incoming.data.arah).toBe('masuk');

    // Manual outgoing letter extracts nomorUrut 250 from its nomorSurat
    const manualOut = await api(
      'POST',
      '/api/letters',
      {
        arah: 'keluar',
        nomorManual: true,
        nomorSurat: '421.2/250/SDN1-TEST/XII/2026',
        tanggalSurat: '2026-12-28',
        klasifikasiKode: '421.2',
        perihal: 'Surat Keputusan Manual',
        tujuanAtauPengirim: 'Komite Sekolah',
        isiSurat: 'Penetapan komite sekolah.',
      },
      adminToken
    );
    expect(manualOut.status).toBe(201);
    expect(manualOut.data.nomorUrut).toBe(250);
    expect(manualOut.data.nomorSurat).toBe('421.2/250/SDN1-TEST/XII/2026');

    // Automatic outgoing letter without explicit nomorUrut continues at 251
    const nextAutoOut = await api(
      'POST',
      '/api/letters',
      {
        arah: 'keluar',
        nomorManual: false,
        nomorSurat: '421.2/251/SDN1-TEST/XII/2026',
        tanggalSurat: '2026-12-28',
        klasifikasiKode: '421.2',
        perihal: 'Surat Lanjutan Otomatis',
        tujuanAtauPengirim: 'Wali Murid',
        isiSurat: 'Pemberitahuan libur semester.',
      },
      adminToken
    );
    expect(nextAutoOut.status).toBe(201);
    expect(nextAutoOut.data.nomorUrut).toBe(251);

    const snap = await api('GET', '/api/data/snapshot', undefined, adminToken);
    expect(snap.status).toBe(200);
    expect(snap.data.school.nomorUrutSuratTerakhir).toBe(145);
    expect(snap.data.letters.some((l: any) => l.id === manualOut.data.id && l.nomorUrut === 250)).toBe(true);
    expect(snap.data.letters.some((l: any) => l.id === nextAutoOut.data.id && l.nomorUrut === 251)).toBe(true);
  });
});

