/**
 * Pure WebCrypto end-to-end encryption for private journal notes (F10).
 * Zero external crypto dependencies. Server stores only wrapped keys and ciphertext.
 */

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
const CHECK_PLAINTEXT = 'lifeback-e2ee-ok-v1';

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function deriveKek(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function generateDek(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function wrapDek(dek: CryptoKey, kek: CryptoKey): Promise<string> {
  const rawDek = new Uint8Array(await crypto.subtle.exportKey('raw', dek));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, rawDek));
  return `v1.${toB64(iv)}.${toB64(ct)}`;
}

export async function unwrapDek(
  wrapped: string,
  kek: CryptoKey,
  extractable = false,
): Promise<CryptoKey> {
  const [version, ivB64, ctB64] = wrapped.split('.');
  if (version !== 'v1' || !ivB64 || !ctB64) throw new Error('Invalid wrapped key format.');
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(ivB64) },
    kek,
    fromB64(ctB64),
  );
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, extractable, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptNote(
  dek: CryptoKey,
  userId: string,
  day: string,
  plaintext: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const aad = enc.encode(`${userId}|${day}`);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      dek,
      enc.encode(plaintext),
    ),
  );
  return `v1.${toB64(iv)}.${toB64(ct)}`;
}

export async function decryptNote(
  dek: CryptoKey,
  userId: string,
  day: string,
  blob: string,
): Promise<string> {
  const [version, ivB64, ctB64] = blob.split('.');
  if (version !== 'v1' || !ivB64 || !ctB64) throw new Error('Invalid ciphertext format.');
  const aad = enc.encode(`${userId}|${day}`);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(ivB64), additionalData: aad },
    dek,
    fromB64(ctB64),
  );
  return dec.decode(pt);
}

export async function createCheckBlob(dek: CryptoKey, userId: string): Promise<string> {
  return encryptNote(dek, userId, 'check', CHECK_PLAINTEXT);
}

export async function verifyCheckBlob(dek: CryptoKey, userId: string, blob: string): Promise<boolean> {
  try {
    return (await decryptNote(dek, userId, 'check', blob)) === CHECK_PLAINTEXT;
  } catch {
    return false;
  }
}

export function randomSaltB64(): string {
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  return toB64(salt);
}

export function decodeSalt(saltB64: string): Uint8Array<ArrayBuffer> {
  return fromB64(saltB64);
}
