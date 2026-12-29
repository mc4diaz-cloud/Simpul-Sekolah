import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { describe, it, expect, vi } from 'vitest';
import {
  encryptSensitiveField,
  decryptSensitiveField,
  isPostgresConfigured,
  save2FAChallengePostgres,
  consume2FAChallengePostgres,
  loadAuthorizedSnapshotFromPostgres,
  withRlsTransaction,
} from './postgresStore.ts';
import { encryptVaultPayload } from './cryptoVault.ts';

describe('Prisma Postgres Relational Adapter & RLS Schema (Opsi B)', () => {
  it('encrypts and decrypts individual sensitive columns using AES-256-GCM and rejects tampering', () => {
    const key = crypto.randomBytes(32);
    const nik = '5171011205980003';
    const enc = encryptSensitiveField(nik, key);

    expect(enc).not.toBeNull();
    expect(enc!.startsWith('ENC:')).toBe(true);
    expect(enc).not.toContain(nik);
    expect(decryptSensitiveField(enc, key)).toBe(nik);

    // Idempotent when already encrypted
    expect(encryptSensitiveField(enc, key)).toBe(enc);

    // Wrong key or tampered ciphertext fails safely to empty string
    const otherKey = crypto.randomBytes(32);
    expect(decryptSensitiveField(enc, otherKey)).toBe('');
    expect(decryptSensitiveField('ENC:bad.payload.data', key)).toBe('');

    // Empty / legacy plaintext handling
    expect(encryptSensitiveField('', key)).toBeNull();
    expect(encryptSensitiveField(undefined, key)).toBeNull();
    expect(decryptSensitiveField('5171010101010001', key)).toBe('5171010101010001');
  });

  it('sets parameterized RLS session context (app.user_id, app.user_role, app.user_email) inside transaction', async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const mockClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        return { rows: [] };
      }),
    } as unknown as PoolClient;

    const result = await withRlsTransaction(
      { userId: 'usr-guru-1', role: 'guru', email: 'Guru.BOS@Sekolah.id' },
      async (client) => {
        await client.query('SELECT * FROM public.finance');
        return 'ok';
      },
      mockClient
    );

    expect(result).toBe('ok');
    expect(calls[0].sql).toBe('BEGIN');
    expect(calls[1]).toEqual({
      sql: `SELECT set_config('app.user_id', $1, true)`,
      params: ['usr-guru-1'],
    });
    expect(calls[2]).toEqual({
      sql: `SELECT set_config('app.user_role', $1, true)`,
      params: ['guru'],
    });
    expect(calls[3]).toEqual({
      sql: `SELECT set_config('app.user_email', $1, true)`,
      params: ['guru.bos@sekolah.id'],
    });
    expect(calls[4]).toEqual({
      sql: `SELECT set_config('app.school_id', $1, true)`,
      params: ['primary'],
    });
    expect(calls[5].sql).toBe('SELECT * FROM public.finance');
    expect(calls[6].sql).toBe('COMMIT');
  });

  it('rolls back RLS transaction on error', async () => {
    const calls: string[] = [];
    const mockClient = {
      query: vi.fn(async (sql: string) => {
        calls.push(sql);
        return { rows: [] };
      }),
    } as unknown as PoolClient;

    await expect(
      withRlsTransaction(
        { userId: 'usr-1', role: 'guru', email: 'guru@sekolah.id' },
        async () => {
          throw new Error('42501 RLS violation');
        },
        mockClient
      )
    ).rejects.toThrow('42501 RLS violation');

    expect(calls[0]).toBe('BEGIN');
    expect(calls[calls.length - 1]).toBe('ROLLBACK');
  });

  it('hydrates and decrypts relational snapshot rows under caller RLS context', async () => {
    const key = undefined; // Uses runtime vault key consistent with decryptSensitiveField
    const encNik = encryptSensitiveField('5171022408120005', key);
    const encNote = encryptSensitiveField('Catatan beasiswa rahasia', key);

    const mockClient = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM public.students')) {
          return {
            rows: [
              {
                id: 'stu-1',
                nama: 'Ni Putu Ayu',
                nisn: '0123456789',
                nik_encrypted: encNik,
                jenis_kelamin: 'P',
                tempat_lahir: 'Denpasar',
                tanggal_lahir: '2012-08-24',
                agama: 'Hindu',
                kelas: 'VII',
                rombel: 'VII A',
                alamat: 'Jl. Diponegoro Denpasar',
                nama_wali: 'I Made Suarta',
                telepon_wali: '08123456789',
                status_dapodik: 'Terverifikasi',
                encrypted_payload_note: encNote,
              },
            ],
          };
        }
        return { rows: [] };
      }),
    } as unknown as PoolClient;

    const snapshot = await loadAuthorizedSnapshotFromPostgres(
      { userId: 'usr-guru-2', role: 'guru', email: 'guru2@sekolah.id' },
      mockClient
    );

    expect(snapshot).not.toBeNull();
    expect(snapshot!.students).toHaveLength(1);
    expect(snapshot!.students[0].nik).toBe('5171022408120005');
    expect(snapshot!.students[0].encryptedPayloadNote).toBe('Catatan beasiswa rahasia');
    expect(snapshot!.finance).toEqual([]);
  });

  it('gracefully handles unconfigured Prisma Postgres env vars for 2FA calls', async () => {
    expect(typeof isPostgresConfigured()).toBe('boolean');
    if (!isPostgresConfigured()) {
      const env = encryptVaultPayload({ otp: '654321' }, crypto.randomBytes(32));
      expect(await save2FAChallengePostgres('ch-pg-1', 'admin@sekolah.id', env, Date.now() + 60000)).toBe(false);
      expect(await consume2FAChallengePostgres('ch-pg-1')).toBeNull();
    }
  });

  it('ships complete prisma/schema.sql enforcing FORCE ROW LEVEL SECURITY on all 12 tables', () => {
    const schemaPath = path.resolve(process.cwd(), 'prisma', 'schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf8');

    const tables = [
      'schools',
      'students',
      'staff',
      'letters',
      'inventory',
      'finance',
      'app_users',
      'app_settings',
      'audit_logs',
      'weekly_reports',
      'auth_2fa_challenges',
      'change_requests',
    ];

    for (const table of tables) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`);
    }

    // Finance SELECT policy allows collaborative read access for all authenticated school roles
    const financeReadMatch = sql.match(/CREATE POLICY finance_read[\s\S]*?;/);
    expect(financeReadMatch).not.toBeNull();
    expect(financeReadMatch![0]).toContain("'admin'");
    expect(financeReadMatch![0]).toContain("'bendahara'");
    expect(financeReadMatch![0]).toContain("'operator'");
    expect(financeReadMatch![0]).toContain("'guru'");

    // Audit logs are strictly append-only (no UPDATE or DELETE policies)
    expect(sql).not.toContain('CREATE POLICY audit_logs_update');
    expect(sql).not.toContain('CREATE POLICY audit_logs_delete');

    // Parameterized session context helper functions exist (including multi-school tenant isolation)
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.app_current_role()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.app_current_user_id()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.app_current_email()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.app_current_school_id()');

    // Every tenant-owned table must carry school_id and enforce it inside RLS policies
    const tenantTables = [
      'students',
      'staff',
      'letters',
      'inventory',
      'finance',
      'app_users',
      'audit_logs',
      'weekly_reports',
      'auth_2fa_challenges',
      'change_requests',
    ];
    for (const table of tenantTables) {
      expect(sql).toContain(`ALTER TABLE public.${table} ADD COLUMN IF NOT EXISTS school_id text NOT NULL DEFAULT 'primary';`);
    }
    expect(sql).toContain('school_id = public.app_current_school_id()');
    expect(sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_school_email ON public.app_users(school_id, LOWER(email));');
  });
});
