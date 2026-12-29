import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { EncryptedEnvelope } from './cryptoVault.ts';
import { DEFAULT_SCHOOL_ID, normalizeSchoolId } from '../tenant.ts';

let supabaseClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
      }
    );
  }
  return supabaseClient;
}

export async function loadEncryptedSnapshotFromSupabase(
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<EncryptedEnvelope | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return null;
  const sid = normalizeSchoolId(schoolId);
  try {
    const { data, error } = await sb
      .from('encrypted_vault_snapshots')
      .select('payload_encrypted')
      .eq('id', sid)
      .maybeSingle();

    if (error || !data?.payload_encrypted) return null;
    return data.payload_encrypted as EncryptedEnvelope;
  } catch (err) {
    console.error('Supabase snapshot load error:', err);
    return null;
  }
}

export async function saveEncryptedSnapshotToSupabase(
  envelope: EncryptedEnvelope,
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) return false;
  const sid = normalizeSchoolId(schoolId);
  try {
    const { error } = await sb
      .from('encrypted_vault_snapshots')
      .upsert(
        {
          id: sid,
          school_id: sid,
          payload_encrypted: envelope,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
    if (error) {
      // Fallback for older Supabase schema before school_id column migration
      if (/school_id/i.test(error.message)) {
        const retry = await sb
          .from('encrypted_vault_snapshots')
          .upsert(
            { id: sid, payload_encrypted: envelope, updated_at: new Date().toISOString() },
            { onConflict: 'id' }
          );
        if (!retry.error) return true;
      }
      console.error('Supabase snapshot save error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Supabase snapshot upsert exception:', err);
    return false;
  }
}

export async function save2FAChallengeSupabase(
  challengeId: string,
  userEmail: string,
  encryptedChallenge: EncryptedEnvelope,
  expiresAtMs: number,
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) return false;
  const sid = normalizeSchoolId(schoolId);
  try {
    // Best-effort cleanup of stale expired challenges
    await sb
      .from('auth_2fa_challenges')
      .delete()
      .lt('expires_at', new Date().toISOString());

    const { error } = await sb.from('auth_2fa_challenges').upsert(
      {
        challenge_id: challengeId,
        school_id: sid,
        user_email: userEmail,
        payload_encrypted: encryptedChallenge,
        expires_at: new Date(expiresAtMs).toISOString(),
      },
      { onConflict: 'challenge_id' }
    );
    if (error) {
      if (/school_id/i.test(error.message)) {
        const retry = await sb.from('auth_2fa_challenges').upsert(
          {
            challenge_id: challengeId,
            user_email: userEmail,
            payload_encrypted: encryptedChallenge,
            expires_at: new Date(expiresAtMs).toISOString(),
          },
          { onConflict: 'challenge_id' }
        );
        if (!retry.error) return true;
      }
      console.error('Supabase 2FA save error:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Supabase 2FA save exception:', err);
    return false;
  }
}

export async function consume2FAChallengeSupabase(
  challengeId: string,
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<EncryptedEnvelope | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return null;
  const sid = normalizeSchoolId(schoolId);
  try {
    const query = sb
      .from('auth_2fa_challenges')
      .delete()
      .eq('challenge_id', challengeId);
    const { data, error } = await (sid !== DEFAULT_SCHOOL_ID
      ? query.eq('school_id', sid)
      : query
    )
      .select('payload_encrypted, expires_at')
      .maybeSingle();

    if (error) {
      if (/school_id/i.test(error.message)) {
        const retry = await sb
          .from('auth_2fa_challenges')
          .delete()
          .eq('challenge_id', challengeId)
          .select('payload_encrypted, expires_at')
          .maybeSingle();
        if (retry.error || !retry.data?.payload_encrypted) return null;
        if (new Date(retry.data.expires_at).getTime() < Date.now()) return null;
        return retry.data.payload_encrypted as EncryptedEnvelope;
      }
      return null;
    }
    if (!data?.payload_encrypted) return null;
    if (new Date(data.expires_at).getTime() < Date.now()) return null;
    return data.payload_encrypted as EncryptedEnvelope;
  } catch (err) {
    console.error('Supabase 2FA consume exception:', err);
    return null;
  }
}
