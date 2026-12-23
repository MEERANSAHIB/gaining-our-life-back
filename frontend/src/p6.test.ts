import { describe, expect, it } from 'vitest';
import vectors from '../../shared/timer_vectors.json';
import {
  createCheckBlob,
  decodeSalt,
  decryptNote,
  deriveKek,
  encryptNote,
  generateDek,
  randomSaltB64,
  unwrapDek,
  verifyCheckBlob,
  wrapDek,
} from './lib/e2ee';
import { foldTimerEvents, type SyncTimerEvent } from './lib/timerReducer';

describe('F8 shared timer vectors', () => {
  for (const vec of vectors.vectors) {
    it(`matches vector: ${vec.name}`, () => {
      const got = foldTimerEvents(vec.events as SyncTimerEvent[]);
      expect(got).toEqual(vec.expected);
    });
  }
});

describe('F10 WebCrypto E2EE journal', () => {
  it('round-trips, rejects wrong passphrase & AAD mismatch, and supports rotation & recovery', async () => {
    // Low iteration count for fast unit testing; production default is 600_000.
    const iters = 1_000;
    const salt = decodeSalt(randomSaltB64());
    const kek = await deriveKek('correct horse battery', salt, iters);
    const wrongKek = await deriveKek('wrong passphrase', salt, iters);
    const recoveryKek = await deriveKek('recovery-key-base32', salt, iters);

    const dek = await generateDek();
    const wrapped = await wrapDek(dek, kek);
    const recoveryWrapped = await wrapDek(dek, recoveryKek);
    const checkBlob = await createCheckBlob(dek, 'user-1');

    const ct = await encryptNote(dek, 'user-1', '2026-12-23', 'Private reflection.');
    const unwrapped = await unwrapDek(wrapped, kek, false);
    expect(await verifyCheckBlob(unwrapped, 'user-1', checkBlob)).toBe(true);
    expect(await decryptNote(unwrapped, 'user-1', '2026-12-23', ct)).toBe('Private reflection.');

    // Wrong passphrase fails.
    await expect(unwrapDek(wrapped, wrongKek, false)).rejects.toThrow();
    // Swapping ciphertext to another day fails AAD authentication.
    await expect(decryptNote(unwrapped, 'user-1', '2026-12-24', ct)).rejects.toThrow();

    // Rotation: re-wrap same DEK with a new passphrase; old note stays readable.
    const recoveredDek = await unwrapDek(recoveryWrapped, recoveryKek, true);
    const newKek = await deriveKek('new passphrase!', salt, iters);
    const rewrapped = await wrapDek(recoveredDek, newKek);
    const rotatedDek = await unwrapDek(rewrapped, newKek, false);
    expect(await decryptNote(rotatedDek, 'user-1', '2026-12-23', ct)).toBe('Private reflection.');
  });
});
