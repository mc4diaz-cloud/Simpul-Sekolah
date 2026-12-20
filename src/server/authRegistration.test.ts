import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createExpressApp } from './createApp.ts';

describe('Self-Registration & 2FA Verification Flow', () => {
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

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'simpul-auth-test-'));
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

  it('redirects unregistered login attempts with 404 accountNotRegistered and supports self-registration + 2FA', async () => {
    // 1. Attempting login for unregistered user returns 404 with accountNotRegistered flag
    const loginUnregRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'guru.mandiri@sekolah.id',
        passcode: 'Rahasia123',
        consentGranted: true,
        location: validLocation,
      }),
    });
    expect(loginUnregRes.status).toBe(404);
    const loginUnregBody = await loginUnregRes.json();
    expect(loginUnregBody.accountNotRegistered).toBe(true);
    expect(loginUnregBody.suggestedIdentifier).toBe('guru.mandiri@sekolah.id');

    // 2. Blocks registration without location consent
    const noLocRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'guru.mandiri@sekolah.id',
        password: 'Rahasia123',
        confirmPassword: 'Rahasia123',
        consentGranted: false,
      }),
    });
    expect(noLocRes.status).toBe(403);

    // 3. Rejects mismatched password confirmation
    const mismatchRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'guru.mandiri@sekolah.id',
        password: 'Rahasia123',
        confirmPassword: 'BedaPassword123',
        consentGranted: true,
        location: validLocation,
      }),
    });
    expect(mismatchRes.status).toBe(400);

    // 4. Valid registration issues a new-registration 2FA challenge
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'guru.mandiri@sekolah.id',
        password: 'Rahasia123',
        confirmPassword: 'Rahasia123',
        consentGranted: true,
        location: validLocation,
      }),
    });
    expect(regRes.status).toBe(200);
    const regBody = await regRes.json();
    expect(regBody.isNewRegistration).toBe(true);
    expect(regBody.challengeId).toBeTruthy();
    expect(regBody.previewOtp).toMatch(/^\d{6}$/);

    // Account is NOT persisted until 2FA verification completes
    const stillUnregRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'guru.mandiri@sekolah.id',
        passcode: 'Rahasia123',
        consentGranted: true,
        location: validLocation,
      }),
    });
    expect(stillUnregRes.status).toBe(404);

    // 5. Completing 2FA activates the account with least-privilege 'guru' role
    const verifyRes = await fetch(`${baseUrl}/api/auth/2fa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId: regBody.challengeId,
        otp: regBody.previewOtp,
      }),
    });
    expect(verifyRes.status).toBe(200);
    const verifyBody = await verifyRes.json();
    expect(verifyBody.token).toBeTruthy();
    expect(verifyBody.user.email).toBe('guru.mandiri@sekolah.id');
    expect(verifyBody.user.role).toBe('guru');

    // 6. Newly registered user can now log in normally and receives login 2FA (not registration redirect)
    const reloginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'guru.mandiri@sekolah.id',
        passcode: 'Rahasia123',
        consentGranted: true,
        location: validLocation,
      }),
    });
    expect(reloginRes.status).toBe(200);
    const reloginBody = await reloginRes.json();
    expect(reloginBody.isNewRegistration).toBe(false);
    expect(reloginBody.challengeId).toBeTruthy();

    // 7. Duplicate registration with existing email is rejected with 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'guru.mandiri@sekolah.id',
        password: 'PasswordLain123',
        confirmPassword: 'PasswordLain123',
        consentGranted: true,
        location: validLocation,
      }),
    });
    expect(dupRes.status).toBe(409);
  });
});
