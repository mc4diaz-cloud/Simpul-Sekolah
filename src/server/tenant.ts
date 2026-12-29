export const DEFAULT_SCHOOL_ID = 'primary';

const VALID_SCHOOL_ID_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;

/**
 * Normalizes a human-entered school identifier (e.g., NPSN "50103241" or "SDN 2 Padangsambian")
 * into a safe, lowercase tenant slug. Empty input maps to DEFAULT_SCHOOL_ID for backward compatibility.
 */
export function normalizeSchoolId(raw?: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_SCHOOL_ID;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return DEFAULT_SCHOOL_ID;
  const slug = trimmed
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return slug || DEFAULT_SCHOOL_ID;
}

/**
 * Strict validator for explicit school identifier inputs (rejects path traversal, spaces, or symbols).
 */
export function isValidSchoolIdInput(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  // Disallow path traversal or dangerous separators explicitly before normalizing
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes(':')) {
    return false;
  }
  const normalized = normalizeSchoolId(trimmed);
  return VALID_SCHOOL_ID_REGEX.test(normalized);
}

/**
 * Builds a strictly tenant-scoped Turso cache key so encrypted snapshots never collide or leak.
 */
export function buildSchoolCacheKey(schoolId: string, name = 'primary_snapshot'): string {
  const sid = normalizeSchoolId(schoolId);
  const cleanName = String(name).replace(/[^a-zA-Z0-9_-]/g, '') || 'primary_snapshot';
  return `school:${sid}:${cleanName}`;
}

/**
 * Prefixes record primary keys for non-default schools so global SQL PK tables never collide
 * across tenants while preserving existing 'primary' single-school row IDs verbatim.
 */
export function toScopedRowId(schoolId: string, localId: string): string {
  const sid = normalizeSchoolId(schoolId);
  if (sid === DEFAULT_SCHOOL_ID) return localId;
  const prefix = `${sid}::`;
  return localId.startsWith(prefix) ? localId : `${prefix}${localId}`;
}

/**
 * Removes the internal tenant prefix when returning records to the authenticated school's client.
 */
export function fromScopedRowId(schoolId: string, storedId: string): string {
  const sid = normalizeSchoolId(schoolId);
  if (sid === DEFAULT_SCHOOL_ID) return storedId;
  const prefix = `${sid}::`;
  return storedId.startsWith(prefix) ? storedId.slice(prefix.length) : storedId;
}

/**
 * Returns the local vault filename for a given school ID (keeps legacy vault.enc.json for 'primary').
 */
export function getTenantVaultFilename(schoolId: string): string {
  const sid = normalizeSchoolId(schoolId);
  return sid === DEFAULT_SCHOOL_ID ? 'vault.enc.json' : `vault.${sid}.enc.json`;
}
