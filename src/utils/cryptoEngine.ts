import type { DigitalSignatureMeta } from '../types/school';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return toHex(new Uint8Array(hashBuffer));
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPayloadAES256(plaintext: string, passphrase: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext)
  );
  return `AES256GCM.${toBase64(salt)}.${toBase64(iv)}.${toBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptPayloadAES256(envelope: string, passphrase: string): Promise<string> {
  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== 'AES256GCM') {
    throw new Error('Format amplop enkripsi tidak valid.');
  }
  const salt = fromBase64(parts[1]);
  const iv = fromBase64(parts[2]);
  const ciphertext = fromBase64(parts[3]);
  const key = await deriveAesKey(passphrase, salt);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  );
  return new TextDecoder().decode(decrypted);
}

export async function signOfficialDocumentECDSA(params: {
  canonicalPayload: string;
  signedBy: string;
  signerNip: string;
  signerRole: string;
}): Promise<DigitalSignatureMeta> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );

  const documentHash = await sha256Hex(params.canonicalPayload);
  const signatureBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    keyPair.privateKey,
    new TextEncoder().encode(params.canonicalPayload)
  );

  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const certSuffix = documentHash.slice(0, 12).toUpperCase();

  return {
    signedBy: params.signedBy,
    signerNip: params.signerNip,
    signerRole: params.signerRole,
    certificateId: `TTE-BSRE-ID-${certSuffix}`,
    algorithm: 'ECDSA-P256-SHA256',
    documentHash,
    signatureBase64: toBase64(new Uint8Array(signatureBuffer)),
    publicKeyJwk: JSON.stringify(publicJwk),
    signedAt: new Date().toISOString(),
    verified: true,
  };
}

export async function verifyOfficialDocumentECDSA(
  canonicalPayload: string,
  meta: DigitalSignatureMeta
): Promise<boolean> {
  try {
    const computedHash = await sha256Hex(canonicalPayload);
    if (computedHash !== meta.documentHash) {
      return false;
    }
    const jwk = JSON.parse(meta.publicKeyJwk) as JsonWebKey;
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const sigBytes = fromBase64(meta.signatureBase64);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      sigBytes as unknown as BufferSource,
      new TextEncoder().encode(canonicalPayload)
    );
  } catch {
    return false;
  }
}
