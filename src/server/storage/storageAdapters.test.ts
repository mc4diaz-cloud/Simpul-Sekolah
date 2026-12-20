import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  encryptVaultPayload,
  decryptVaultPayload,
  hashSecret,
  verifySecret,
} from './cryptoVault.ts';
import { signCloudinaryUpload, isCloudinaryConfigured } from './cloudinarySigner.ts';
import {
  isSupabaseConfigured,
  save2FAChallengeSupabase,
  consume2FAChallengeSupabase,
} from './supabaseStore.ts';
import { isTursoConfigured } from './tursoCache.ts';

describe('Server Storage, Vault Encryption & Cloudinary Signing', () => {
  it('encrypts and decrypts vault payloads using AES-256-GCM and rejects tampering', () => {
    const key = crypto.randomBytes(32);
    const sample = { school: 'SD Negeri 1 Renon', count: 42 };
    const envelope = encryptVaultPayload(sample, key);

    expect(envelope.alg).toBe('AES-256-GCM');
    expect(decryptVaultPayload<typeof sample>(envelope, key)).toEqual(sample);

    const tampered = {
      ...envelope,
      ciphertext: Buffer.from('corrupted-cipher').toString('base64'),
    };
    expect(() => decryptVaultPayload(tampered, key)).toThrow();
  });

  it('hashes and verifies scrypt secrets safely', () => {
    const hash = hashSecret('BaliSekolah2026!');
    expect(hash).toContain(':');
    expect(verifySecret('BaliSekolah2026!', hash)).toBe(true);
    expect(verifySecret('WrongPassword', hash)).toBe(false);
  });

  it('generates deterministic SHA-1 Cloudinary signed upload signatures', () => {
    const sig = signCloudinaryUpload({
      folder: 'simpul-sekolah/siswa',
      timestamp: 1734456000,
      publicId: 'siswa-01',
      apiSecret: 'secret-demo-key',
    });

    const expected = crypto
      .createHash('sha1')
      .update('folder=simpul-sekolah/siswa&public_id=siswa-01&timestamp=1734456000secret-demo-key')
      .digest('hex');

    expect(sig).toBe(expected);
    expect(sig).toHaveLength(40);
  });

  it('checks Supabase, Turso, and Cloudinary configuration cleanly and handles 2FA challenge calls safely', async () => {
    expect(typeof isSupabaseConfigured()).toBe('boolean');
    expect(typeof isTursoConfigured()).toBe('boolean');
    expect(typeof isCloudinaryConfigured()).toBe('boolean');

    if (!isSupabaseConfigured()) {
      const env = encryptVaultPayload({ otp: '123456' }, crypto.randomBytes(32));
      expect(await save2FAChallengeSupabase('ch-1', 'admin@sekolah.id', env, Date.now() + 60000)).toBe(false);
      expect(await consume2FAChallengeSupabase('ch-1')).toBeNull();
    }
  });
});
