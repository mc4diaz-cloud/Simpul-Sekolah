import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createExpressApp } from './createApp.ts';

describe('Collaborative Equal Access & Admin Approval Queue API', () => {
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

  async function registerAndLogin(identifier: string, password: string) {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier,
        password,
        confirmPassword: password,
        consentGranted: true,
        location: validLocation,
      }),
    });
    const regBody = await reg.json();
    const verify = await fetch(`${baseUrl}/api/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: regBody.challengeId, otp: regBody.previewOtp }),
    });
    return (await verify.json()) as { token: string; user: { email: string; role: string } };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simpul-collab-test-'));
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

  it('lets teachers add shared data, masks PII, gates deletes/profile edits with 202, and enforces admin-only resolution', async () => {
    // Unauthenticated SSE stream must return 401
    const unauthStream = await fetch(`${baseUrl}/api/collab/stream`);
    expect(unauthStream.status).toBe(401);

    // Bootstrap first admin
    const adminBootstrapRes = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin.sekolah@test.id',
        passcode: 'AdminRahasia123',
        consentGranted: true,
        location: validLocation,
      }),
    });
    expect(adminBootstrapRes.status).toBe(200);
    const adminBootBody = await adminBootstrapRes.json();
    const adminVerify = await fetch(`${baseUrl}/api/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: adminBootBody.challengeId, otp: adminBootBody.previewOtp }),
    });
    const adminSession = (await adminVerify.json()) as { token: string; user: { role: string } };
    expect(adminSession.user.role).toBe('admin');

    // Register a regular guru account
    const guruSession = await registerAndLogin('guru.collab@test.id', 'GuruRahasia123');
    expect(guruSession.user.role).toBe('guru');

    // Guru can add a student directly (equal collaborative data entry)
    const createStudentRes = await fetch(`${baseUrl}/api/students`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guruSession.token}`,
      },
      body: JSON.stringify({
        nama: 'Ni Luh Sari',
        nisn: '0154829103',
        nik: '5171011405150001',
        tanggalLahir: '2015-05-14',
        kelas: '5',
        rombel: '5A',
      }),
    });
    expect(createStudentRes.status).toBe(201);
    const createdStudent = await createStudentRes.json();
    expect(createdStudent.nik).toContain('•'); // Masked for non-admin

    // Guru can view full shared snapshot including finance, with PII masked & users/weeklyReports hidden
    const guruSnapRes = await fetch(`${baseUrl}/api/data/snapshot`, {
      headers: { Authorization: `Bearer ${guruSession.token}` },
    });
    const guruSnap = await guruSnapRes.json();
    expect(guruSnap.users).toEqual([]);
    expect(guruSnap.weeklyReports).toEqual([]);
    expect(guruSnap.students.find((s: { id: string }) => s.id === createdStudent.id)?.nik).toContain('•');

    // Admin sees unmasked NIK
    const adminSnapRes = await fetch(`${baseUrl}/api/data/snapshot`, {
      headers: { Authorization: `Bearer ${adminSession.token}` },
    });
    const adminSnap = await adminSnapRes.json();
    expect(adminSnap.students.find((s: { id: string }) => s.id === createdStudent.id)?.nik).toBe('5171011405150001');

    // Guru attempting to delete student gets 202 pending_approval; record remains live!
    const guruDeleteRes = await fetch(`${baseUrl}/api/students/${createdStudent.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${guruSession.token}` },
    });
    expect(guruDeleteRes.status).toBe(202);
    const guruDeleteBody = await guruDeleteRes.json();
    expect(guruDeleteBody.status).toBe('pending_approval');
    expect(guruDeleteBody.request.actionType).toBe('DELETE_STUDENT');

    // Record still exists for admin before approval
    const beforeApproveSnap = await (
      await fetch(`${baseUrl}/api/data/snapshot`, {
        headers: { Authorization: `Bearer ${adminSession.token}` },
      })
    ).json();
    expect(beforeApproveSnap.students.some((s: { id: string }) => s.id === createdStudent.id)).toBe(true);

    // Guru cannot approve their own request (403)
    const guruResolveRes = await fetch(
      `${baseUrl}/api/admin/change-requests/${guruDeleteBody.request.id}/resolve`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${guruSession.token}`,
        },
        body: JSON.stringify({ decision: 'Disetujui' }),
      }
    );
    expect(guruResolveRes.status).toBe(403);

    // Guru proposing School Profile change gets 202 pending_approval with diff
    const schoolPropRes = await fetch(`${baseUrl}/api/school`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guruSession.token}`,
      },
      body: JSON.stringify({ namaSekolah: 'SDN 99 Uji Kolaborasi' }),
    });
    expect(schoolPropRes.status).toBe(202);
    const schoolPropBody = await schoolPropRes.json();
    expect(schoolPropBody.request.actionType).toBe('UPDATE_SCHOOL');
    expect(schoolPropBody.request.diff.some((d: { field: string }) => d.field === 'namaSekolah')).toBe(true);

    // Admin approves student deletion -> live record removed
    const adminResolveRes = await fetch(
      `${baseUrl}/api/admin/change-requests/${guruDeleteBody.request.id}/resolve`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminSession.token}`,
        },
        body: JSON.stringify({ decision: 'Disetujui', reviewNote: 'Sudah terverifikasi pindah sekolah.' }),
      }
    );
    expect(adminResolveRes.status).toBe(200);
    const afterApproveSnap = await (
      await fetch(`${baseUrl}/api/data/snapshot`, {
        headers: { Authorization: `Bearer ${adminSession.token}` },
      })
    ).json();
    expect(afterApproveSnap.students.some((s: { id: string }) => s.id === createdStudent.id)).toBe(false);

    // Re-resolving same request returns 409 Conflict
    const doubleResolveRes = await fetch(
      `${baseUrl}/api/admin/change-requests/${guruDeleteBody.request.id}/resolve`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminSession.token}`,
        },
        body: JSON.stringify({ decision: 'Ditolak' }),
      }
    );
    expect(doubleResolveRes.status).toBe(409);

    // Admin rejects school edit -> live school name untouched
    const rejectSchoolRes = await fetch(
      `${baseUrl}/api/admin/change-requests/${schoolPropBody.request.id}/resolve`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminSession.token}`,
        },
        body: JSON.stringify({ decision: 'Ditolak', reviewNote: 'Nama sekolah belum tepat.' }),
      }
    );
    expect(rejectSchoolRes.status).toBe(200);
    const finalSnap = await (
      await fetch(`${baseUrl}/api/data/snapshot`, {
        headers: { Authorization: `Bearer ${adminSession.token}` },
      })
    ).json();
    expect(finalSnap.school.namaSekolah).not.toBe('SDN 99 Uji Kolaborasi');
  });
});
