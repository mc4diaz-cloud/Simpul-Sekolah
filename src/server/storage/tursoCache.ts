import { createClient, type Client } from '@libsql/client';
import type { EncryptedEnvelope } from './cryptoVault.ts';
import { DEFAULT_SCHOOL_ID, buildSchoolCacheKey, normalizeSchoolId } from '../tenant.ts';

let tursoClient: Client | null = null;
let tursoSchemaInitialized = false;

export function isTursoConfigured(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN);
}

export function getTursoClient(): Client | null {
  if (!isTursoConfigured()) return null;
  if (!tursoClient) {
    tursoClient = createClient({
      url: process.env.TURSO_DATABASE_URL!,
      authToken: process.env.TURSO_AUTH_TOKEN!,
    });
  }
  return tursoClient;
}

async function ensureTursoTables(client: Client): Promise<void> {
  if (tursoSchemaInitialized) return;
  await client.execute(`
    CREATE TABLE IF NOT EXISTS encrypted_read_cache (
      cache_key TEXT PRIMARY KEY,
      school_id TEXT NOT NULL DEFAULT 'primary',
      envelope_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await client.execute(`
    CREATE TABLE IF NOT EXISTS temp_2fa_challenges (
      challenge_id TEXT PRIMARY KEY,
      school_id TEXT NOT NULL DEFAULT 'primary',
      payload_encrypted_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )
  `);
  // Safe additive migration for pre-existing single-school Turso tables
  for (const ddl of [
    `ALTER TABLE encrypted_read_cache ADD COLUMN school_id TEXT NOT NULL DEFAULT 'primary'`,
    `ALTER TABLE temp_2fa_challenges ADD COLUMN school_id TEXT NOT NULL DEFAULT 'primary'`,
  ]) {
    try {
      await client.execute(ddl);
    } catch {
      // Column already exists
    }
  }
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_turso_cache_school_id ON encrypted_read_cache(school_id)`
  );
  await client.execute(
    `CREATE INDEX IF NOT EXISTS idx_turso_2fa_school_id ON temp_2fa_challenges(school_id)`
  );
  tursoSchemaInitialized = true;
}

export async function writeEncryptedReadCacheTurso(
  cacheKey: string,
  envelope: EncryptedEnvelope,
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<boolean> {
  const client = getTursoClient();
  if (!client) return false;
  const sid = normalizeSchoolId(schoolId);
  const scopedKey = cacheKey.startsWith('school:') ? cacheKey : buildSchoolCacheKey(sid, cacheKey);
  try {
    await ensureTursoTables(client);
    await client.execute({
      sql: `INSERT INTO encrypted_read_cache (cache_key, school_id, envelope_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
              school_id = excluded.school_id,
              envelope_json = excluded.envelope_json,
              updated_at = excluded.updated_at`,
      args: [scopedKey, sid, JSON.stringify(envelope), new Date().toISOString()],
    });
    return true;
  } catch (err) {
    console.error('Turso encrypted read-cache write error:', err);
    return false;
  }
}

export async function readEncryptedReadCacheTurso(
  cacheKey: string,
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<EncryptedEnvelope | null> {
  const client = getTursoClient();
  if (!client) return null;
  const sid = normalizeSchoolId(schoolId);
  const scopedKey = cacheKey.startsWith('school:') ? cacheKey : buildSchoolCacheKey(sid, cacheKey);
  try {
    await ensureTursoTables(client);
    const result = await client.execute({
      sql: 'SELECT envelope_json FROM encrypted_read_cache WHERE cache_key = ? AND school_id = ?',
      args: [scopedKey, sid],
    });
    const row = result.rows[0];
    if (!row || typeof row.envelope_json !== 'string') return null;
    return JSON.parse(row.envelope_json) as EncryptedEnvelope;
  } catch (err) {
    console.error('Turso encrypted read-cache read error:', err);
    return null;
  }
}

export async function saveTemp2FAChallengeTurso(
  challengeId: string,
  encryptedChallenge: EncryptedEnvelope,
  expiresAt: number,
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<boolean> {
  const client = getTursoClient();
  if (!client) return false;
  const sid = normalizeSchoolId(schoolId);
  try {
    await ensureTursoTables(client);
    await client.execute({
      sql: `INSERT INTO temp_2fa_challenges (challenge_id, school_id, payload_encrypted_json, expires_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(challenge_id) DO UPDATE SET
              school_id = excluded.school_id,
              payload_encrypted_json = excluded.payload_encrypted_json,
              expires_at = excluded.expires_at`,
      args: [challengeId, sid, JSON.stringify(encryptedChallenge), expiresAt],
    });
    return true;
  } catch (err) {
    console.error('Turso 2FA save error:', err);
    return false;
  }
}

export async function consumeTemp2FAChallengeTurso(
  challengeId: string,
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<EncryptedEnvelope | null> {
  const client = getTursoClient();
  if (!client) return null;
  const sid = normalizeSchoolId(schoolId);
  try {
    await ensureTursoTables(client);
    const res = await client.execute({
      sql: 'SELECT payload_encrypted_json, expires_at FROM temp_2fa_challenges WHERE challenge_id = ? AND school_id = ?',
      args: [challengeId, sid],
    });
    const row = res.rows[0];
    await client.execute({
      sql: 'DELETE FROM temp_2fa_challenges WHERE challenge_id = ? AND school_id = ?',
      args: [challengeId, sid],
    });
    if (!row || typeof row.payload_encrypted_json !== 'string') return null;
    if (Number(row.expires_at) < Date.now()) return null;
    return JSON.parse(row.payload_encrypted_json) as EncryptedEnvelope;
  } catch (err) {
    console.error('Turso 2FA consume error:', err);
    return null;
  }
}
