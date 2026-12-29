import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface EncryptedEnvelope {
  alg: 'AES-256-GCM';
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const KEY_FILE = path.join(DATA_DIR, '.master.key');

let cachedRuntimeKey: Buffer | null = null;

export function getServerVaultKey(): Buffer {
  if (cachedRuntimeKey) return cachedRuntimeKey;

  if (process.env.VAULT_MASTER_KEY && process.env.VAULT_MASTER_KEY.length >= 16) {
    cachedRuntimeKey = crypto.scryptSync(process.env.VAULT_MASTER_KEY, 'sinardapodik-salt-v1', 32);
    return cachedRuntimeKey;
  }

  // On read-only serverless filesystems (e.g. Vercel), fall back cleanly to memory/SESSION_SECRET
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(KEY_FILE)) {
      const raw = fs.readFileSync(KEY_FILE, 'utf8').trim();
      cachedRuntimeKey = Buffer.from(raw, 'hex');
      return cachedRuntimeKey;
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(KEY_FILE, generated.toString('hex'), { mode: 0o600 });
    cachedRuntimeKey = generated;
    return cachedRuntimeKey;
  } catch {
    const seed = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
    cachedRuntimeKey = crypto.scryptSync(seed, 'sinardapodik-ephemeral', 32);
    return cachedRuntimeKey;
  }
}

export function encryptVaultPayload(payload: unknown, key: Buffer = getServerVaultKey()): EncryptedEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    alg: 'AES-256-GCM',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
}

export function decryptVaultPayload<T>(envelope: EncryptedEnvelope, key: Buffer = getServerVaultKey()): T {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(envelope.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

const derivedSchoolKeys = new Map<string, Buffer>();

/**
 * Derives a unique AES-256-GCM key per school tenant from the server master key + schoolId.
 * Guarantees cryptographic isolation across schools stored in the same Supabase/Turso database.
 */
export function deriveSchoolVaultKey(
  schoolId: string,
  masterKey: Buffer = getServerVaultKey()
): Buffer {
  const cleanId = (schoolId || 'primary').trim().toLowerCase() || 'primary';
  const cacheKey = `${masterKey.toString('hex').slice(0, 16)}:${cleanId}`;
  const existing = derivedSchoolKeys.get(cacheKey);
  if (existing) return existing;
  const derived = crypto.scryptSync(masterKey, `simpul-tenant:${cleanId}`, 32);
  derivedSchoolKeys.set(cacheKey, derived);
  return derived;
}

export function encryptSchoolVaultPayload(
  schoolId: string,
  payload: unknown,
  masterKey: Buffer = getServerVaultKey()
): EncryptedEnvelope {
  return encryptVaultPayload(payload, deriveSchoolVaultKey(schoolId, masterKey));
}

export function decryptSchoolVaultPayload<T>(
  schoolId: string,
  envelope: EncryptedEnvelope,
  masterKey: Buffer = getServerVaultKey()
): T {
  try {
    return decryptVaultPayload<T>(envelope, deriveSchoolVaultKey(schoolId, masterKey));
  } catch (err) {
    // Allow seamless migration only for legacy single-school 'primary' envelopes encrypted with bare master key
    if ((schoolId || 'primary').trim().toLowerCase() === 'primary') {
      return decryptVaultPayload<T>(envelope, masterKey);
    }
    throw err;
  }
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(secret, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}
