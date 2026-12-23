import React, { useState } from 'react';
import { ApiError, api } from '../api/client';
import {
  DEFAULT_PBKDF2_ITERATIONS,
  createCheckBlob,
  decodeSalt,
  deriveKek,
  generateDek,
  randomSaltB64,
  unwrapDek,
  verifyCheckBlob,
  wrapDek,
} from '../lib/e2ee';
import type { JournalKeyBundle } from '../types/detox';

interface E2eeModalProps {
  open: boolean;
  userId: string;
  existingBundle: JournalKeyBundle | null;
  onClose: () => void;
  onUnlocked: (dek: CryptoKey, bundle: JournalKeyBundle) => void;
  onToast: (msg: string) => void;
}

function generateRecoveryKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return chars.match(/.{1,4}/g)?.join('-') ?? chars;
}

export function E2eeModal({
  open,
  userId,
  existingBundle,
  onClose,
  onUnlocked,
  onToast,
}: E2eeModalProps): React.ReactElement | null {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [generatedRecovery, setGeneratedRecovery] = useState<string | null>(null);
  const [pendingSetup, setPendingSetup] = useState<{
    dek: CryptoKey;
    bundle: JournalKeyBundle;
  } | null>(null);
  const [savedRecoveryAck, setSavedRecoveryAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isSetup = existingBundle === null;

  const resetAndClose = (): void => {
    setPassphrase('');
    setConfirmPassphrase('');
    setRecoveryInput('');
    setGeneratedRecovery(null);
    setPendingSetup(null);
    setSavedRecoveryAck(false);
    setUseRecovery(false);
    setError(null);
    onClose();
  };

  const handleSetupSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    if (passphrase.length < 8) {
      setError('Passphrase must be at least 8 characters.');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('Passphrases do not match.');
      return;
    }
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      setError('WebCrypto is unavailable in this browser.');
      return;
    }

    setBusy(true);
    try {
      const saltB64 = randomSaltB64();
      const salt = decodeSalt(saltB64);
      const recoveryKey = generateRecoveryKey();
      const dek = await generateDek();
      const kek = await deriveKek(passphrase, salt, DEFAULT_PBKDF2_ITERATIONS);
      const recoveryKek = await deriveKek(recoveryKey, salt, DEFAULT_PBKDF2_ITERATIONS);
      const wrappedDek = await wrapDek(dek, kek);
      const recoveryWrappedDek = await wrapDek(dek, recoveryKek);
      const checkBlob = await createCheckBlob(dek, userId);

      const saved = await api.putJournalKey({
        wrapped_dek: wrappedDek,
        salt: saltB64,
        kdf: 'PBKDF2-SHA256',
        kdf_params: { iterations: DEFAULT_PBKDF2_ITERATIONS },
        recovery_wrapped_dek: recoveryWrappedDek,
        check_blob: checkBlob,
      });

      setGeneratedRecovery(recoveryKey);
      setPendingSetup({ dek, bundle: saved });
      onToast('Encryption key created. Save your recovery key now.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not set up encryption.');
    } finally {
      setBusy(false);
    }
  };

  const handleFinishSetup = (): void => {
    if (!pendingSetup) return;
    const { dek, bundle } = pendingSetup;
    onUnlocked(dek, bundle);
    resetAndClose();
  };

  const handleUnlockSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!existingBundle) return;
    setError(null);
    const secret = (useRecovery ? recoveryInput : passphrase).trim();
    if (!secret) {
      setError(useRecovery ? 'Enter your recovery key.' : 'Enter your passphrase.');
      return;
    }

    setBusy(true);
    try {
      const salt = decodeSalt(existingBundle.salt);
      const iterations =
        typeof existingBundle.kdf_params?.iterations === 'number' &&
        existingBundle.kdf_params.iterations > 0
          ? existingBundle.kdf_params.iterations
          : DEFAULT_PBKDF2_ITERATIONS;
      const kek = await deriveKek(secret, salt, iterations);
      const wrapped = useRecovery ? existingBundle.recovery_wrapped_dek : existingBundle.wrapped_dek;
      const dek = await unwrapDek(wrapped, kek, false);
      const valid = await verifyCheckBlob(dek, userId, existingBundle.check_blob);
      if (!valid) {
        setError(useRecovery ? 'Recovery key is incorrect.' : 'Passphrase is incorrect.');
        return;
      }
      onUnlocked(dek, existingBundle);
      onToast('Journal unlocked for this session.');
      resetAndClose();
    } catch {
      setError(useRecovery ? 'Recovery key is incorrect.' : 'Passphrase is incorrect.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="e2eeTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget && !generatedRecovery) resetAndClose();
      }}
    >
      <div className="sheet max-w-md">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <div>
            <h3 id="e2eeTitle" className="title !text-[1.6rem]">
              {isSetup ? 'Encrypt private journal' : 'Unlock private journal'}
            </h3>
            <p className="text-mute text-sm mt-1">
              {isSetup
                ? 'Notes are encrypted in your browser before leaving your device. The server never sees your passphrase or plaintext.'
                : 'Your passphrase unlocks journal notes in memory for this session only.'}
            </p>
          </div>
          {!generatedRecovery && (
            <button type="button" onClick={resetAndClose} className="icon-btn shrink-0" aria-label="Close">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {generatedRecovery && pendingSetup ? (
          <div className="space-y-4">
            <div className="well p-4 border-lamp/60 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-lamp-text">
                Save your recovery key
              </div>
              <p className="text-xs text-mute">
                If you forget your passphrase, this key is the only way to recover encrypted notes.
              </p>
              <code className="block text-sm font-mono tracking-wider text-ink bg-ground rounded-xl p-3 select-all break-all">
                {generatedRecovery}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(generatedRecovery);
                  onToast('Recovery key copied.');
                }}
                className="btn btn-quiet btn-sm w-full"
              >
                Copy recovery key
              </button>
            </div>
            <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={savedRecoveryAck}
                onChange={(e) => setSavedRecoveryAck(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-lamp"
              />
              <span>I saved this recovery key somewhere safe.</span>
            </label>
            <button
              type="button"
              disabled={!savedRecoveryAck}
              onClick={handleFinishSetup}
              className="btn btn-lamp w-full"
            >
              Finish &amp; unlock journal
            </button>
          </div>
        ) : isSetup ? (
          <form onSubmit={handleSetupSubmit} className="space-y-4">
            <div>
              <label htmlFor="e2eePass" className="field-label">
                Passphrase (min 8 characters)
              </label>
              <input
                id="e2eePass"
                type="password"
                autoComplete="new-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                className="field w-full mt-1.5"
                placeholder="Choose a strong passphrase"
              />
            </div>
            <div>
              <label htmlFor="e2eePassConfirm" className="field-label">
                Confirm passphrase
              </label>
              <input
                id="e2eePassConfirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                className="field w-full mt-1.5"
                placeholder="Repeat passphrase"
              />
            </div>
            <p className="text-xs text-faint">
              Encrypted notes are never sent to the AI Coach or sentiment analysis.
            </p>
            {error && <p className="text-sm text-ember-text">{error}</p>}
            <button type="submit" disabled={busy} className="btn btn-lamp w-full">
              {busy ? 'Deriving key…' : 'Enable end-to-end encryption'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setUseRecovery(false);
                  setError(null);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                  !useRecovery ? 'border-lamp bg-surface text-ink' : 'border-line text-mute'
                }`}
              >
                Passphrase
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseRecovery(true);
                  setError(null);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                  useRecovery ? 'border-lamp bg-surface text-ink' : 'border-line text-mute'
                }`}
              >
                Recovery key
              </button>
            </div>
            {useRecovery ? (
              <div>
                <label htmlFor="e2eeRecovery" className="field-label">
                  Recovery key
                </label>
                <input
                  id="e2eeRecovery"
                  type="text"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value.toUpperCase())}
                  className="field w-full mt-1.5 font-mono uppercase tracking-wider"
                  placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="e2eeUnlockPass" className="field-label">
                  Passphrase
                </label>
                <input
                  id="e2eeUnlockPass"
                  type="password"
                  autoComplete="current-password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  className="field w-full mt-1.5"
                  placeholder="Enter your journal passphrase"
                />
              </div>
            )}
            {error && <p className="text-sm text-ember-text">{error}</p>}
            <button type="submit" disabled={busy} className="btn btn-lamp w-full">
              {busy ? 'Unlocking…' : 'Unlock journal'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
