import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createExpressApp } from './createApp.ts';
import {
  buildSchoolCacheKey,
  fromScopedRowId,
  isValidSchoolIdInput,
  normalizeSchoolId,
  toScopedRowId,
} from './tenant.ts';
import {
  decryptSchoolVaultPayload,
  deriveSchoolVaultKey,
  encryptSchoolVaultPayload,
} from './storage/cryptoVault.ts';

describe('Multi-School (Multi-Tenant) Isolation', () => {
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

  async function claimAdminForSchool(schoolId: string, email: string, passcode: string) {
    const res = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schoolId, email, passcode, consentGranted: true, location: validLocation }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.schoolId).toBe(normalizeSchoolId(schoolId));

    const verifyRes = await fetch(`${baseUrl}/api/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schoolId, challengeId: body.challengeId, otp: body.previewOtp }),
    });
    expect(verifyRes.status).toBe(200);
    return (await verifyRes.json()) as {
      token: string;
      user: { id: string; email: string; role: string; schoolId: string };
    };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simpul-multitenant-test-'));
    const vaultFilePath = path.join(tmpDir, 'vault.enc.json');
    const { app } = createExpressApp({ vaultFilePath });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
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

  it('normalizes school IDs, builds disjoint Turso keys, and scopes SQL row IDs cleanly', () => {
    expect(normalizeSchoolId('')).toBe('primary');
    expect(normalizeSchoolId('  SDN 2 Padangsambian ')).toBe('sdn-2-padangsambian');
    expect(isValidSchoolIdInput('50103241')).toBe(true);
    expect(isValidSchoolIdInput('../hack')).toBe(false);
    expect(isValidSchoolIdInput('a:b')).toBe(false);

    expect(buildSchoolCacheKey('50103241')).not.toBe(buildSchoolCacheKey('50109988'));
    expect(buildSchoolCacheKey('50103241')).toBe('school:50103241:primary_snapshot');

    expect(toScopedRowId('primary', 'usr-admin')).toBe('usr-admin');
    expect(toScopedRowId('50103241', 'usr-admin')).toBe('50103241::usr-admin');
    expect(fromScopedRowId('50103241', '50103241::usr-admin')).toBe('usr-admin');
  });

  it('derives distinct AES-256-GCM keys per school and rejects cross-school decryption', () => {
    const keyA = deriveSchoolVaultKey('50103241');
    const keyB = deriveSchoolVaultKey('50109988');
    expect(keyA.equals(keyB)).toBe(false);

    const encA = encryptSchoolVaultPayload('50103241', { secret: 'Data Siswa Sekolah A' });
    expect(decryptSchoolVaultPayload<{ secret: string }>('50103241', encA).secret).toBe(
      'Data Siswa Sekolah A'
    );
    expect(() => decryptSchoolVaultPayload('50109988', encA)).toThrow();
  });

  it('strictly isolates accounts, students, finance, audit logs, and deletes between School A and School B', async () => {
    // Reject invalid traversal-style schoolId
    const badStatus = await fetch(`${baseUrl}/api/auth/bootstrap-status?schoolId=${encodeURIComponent('../etc')}`);
    expect(badStatus.status).toBe(400);

    // Both schools start unclaimed independently
    const statusA = await (await fetch(`${baseUrl}/api/auth/bootstrap-status?schoolId=50103241`)).json();
    const statusB = await (await fetch(`${baseUrl}/api/auth/bootstrap-status?schoolId=50109988`)).json();
    expect(statusA.requiresFirstRunClaim).toBe(true);
    expect(statusB.requiresFirstRunClaim).toBe(true);

    // Even the exact same admin email can claim BOTH schools independently without conflict
    const adminA = await claimAdminForSchool('50103241', 'kepsek@sekolah.id', 'PassSekolahA1');
    const adminB = await claimAdminForSchool('50109988', 'kepsek@sekolah.id', 'PassSekolahB1');
    expect(adminA.user.schoolId).toBe('50103241');
    expect(adminB.user.schoolId).toBe('50109988');

    // School A adds a student and a finance entry
    const stuRes = await fetch(`${baseUrl}/api/students`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminA.token}`,
      },
      body: JSON.stringify({
        nama: 'I Putu Arya (Sekolah A)',
        nisn: '0151112223',
        nik: '5171011111110001',
        tanggalLahir: '2015-03-11',
      }),
    });
    expect(stuRes.status).toBe(201);
    const studentA = await stuRes.json();

    const finRes = await fetch(`${baseUrl}/api/finance`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminA.token}`,
      },
      body: JSON.stringify({
        uraian: 'Dana BOS Khusus Sekolah A',
        jenis: 'Penerimaan',
        jumlah: 15000000,
      }),
    });
    expect(finRes.status).toBe(201);

    // School B snapshot MUST NOT see School A's student, finance, or spoofed ?schoolId=50103241 query
    const snapBRes = await fetch(`${baseUrl}/api/data/snapshot?schoolId=50103241`, {
      headers: { Authorization: `Bearer ${adminB.token}` },
    });
    const snapB = await snapBRes.json();
    expect(snapB.schoolId).toBe('50109988');
    expect(snapB.students).toHaveLength(0);
    expect(snapB.finance).toHaveLength(0);

    // School B cannot delete School A's student even if it guesses the exact ID
    const delAttempt = await fetch(`${baseUrl}/api/students/${studentA.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminB.token}` },
    });
    expect(delAttempt.status).toBe(404);

    // School A still retains its own data cleanly
    const snapARes = await fetch(`${baseUrl}/api/data/snapshot`, {
      headers: { Authorization: `Bearer ${adminA.token}` },
    });
    const snapA = await snapARes.json();
    expect(snapA.schoolId).toBe('50103241');
    expect(snapA.students).toHaveLength(1);
    expect(snapA.students[0].nama).toBe('I Putu Arya (Sekolah A)');
    expect(snapA.finance).toHaveLength(1);
    expect(snapA.finance[0].uraian).toBe('Dana BOS Khusus Sekolah A');
  });

  it('rejects verifying a School A 2FA challenge when submitted with School B schoolId', async () => {
    const res = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolId: '50107777',
        email: 'admin.c@sekolah.id',
        passcode: 'PassSekolahC1',
        consentGranted: true,
        location: validLocation,
      }),
    });
    const body = await res.json();
    const mismatchVerify = await fetch(`${baseUrl}/api/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schoolId: '50108888',
        challengeId: body.challengeId,
        otp: body.previewOtp,
      }),
    });
    expect(mismatchVerify.status).toBe(401);
  });
});
