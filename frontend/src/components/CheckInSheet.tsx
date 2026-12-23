import React, { useEffect, useState } from 'react';
import { ApiError, api } from '../api/client';
import { CRISIS_HELP_TEXT, hasCrisisKeywords } from '../lib/crisisCheck';
import { encryptNote } from '../lib/e2ee';
import type { JournalEntry } from '../types/detox';

const MOOD_OPTIONS = [
  { value: 1, emoji: '😞', label: 'Rough' },
  { value: 2, emoji: '😕', label: 'Low' },
  { value: 3, emoji: '😐', label: 'Okay' },
  { value: 4, emoji: '🙂', label: 'Good' },
  { value: 5, emoji: '😄', label: 'Great' },
];

const QUICK_TAGS = [
  'work',
  'family',
  'lonely',
  'bored',
  'stressed',
  'rested',
  'social',
  'exercise',
];

function todayLocalIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

interface CheckInSheetProps {
  open: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  e2eeConfigured: boolean;
  e2eeDek: CryptoKey | null;
  initialEntry?: JournalEntry | null;
  initialDecryptedNote?: string | null;
  onClose: () => void;
  onSaved: (entry: JournalEntry, plaintextNote: string | null) => void;
  onOpenAuth: () => void;
  onOpenE2ee: () => void;
  onToast: (msg: string) => void;
}

export function CheckInSheet({
  open,
  isAuthenticated,
  userId,
  e2eeConfigured,
  e2eeDek,
  initialEntry,
  initialDecryptedNote,
  onClose,
  onSaved,
  onOpenAuth,
  onOpenE2ee,
  onToast,
}: CheckInSheetProps): React.ReactElement | null {
  const [day, setDay] = useState(todayLocalIso);
  const [mood, setMood] = useState(3);
  const [energy, setEnergy] = useState<number>(3);
  const [sleepHours, setSleepHours] = useState<string>('7');
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDay(initialEntry?.day ?? todayLocalIso());
    setMood(initialEntry?.mood ?? 3);
    setEnergy(initialEntry?.energy ?? 3);
    setSleepHours(
      initialEntry?.sleep_hours !== null && initialEntry?.sleep_hours !== undefined
        ? String(initialEntry.sleep_hours)
        : '7',
    );
    setTags(initialEntry?.tags ? [...initialEntry.tags] : []);
    setNote(initialDecryptedNote ?? initialEntry?.note ?? '');
    setError(null);
  }, [open, initialEntry, initialDecryptedNote]);

  if (!open) return null;

  const crisisDetected = hasCrisisKeywords(note);
  const noteLockedOut = e2eeConfigured && e2eeDek === null;

  const toggleTag = (tag: string): void => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!isAuthenticated || !userId) {
      onOpenAuth();
      return;
    }
    setError(null);
    const trimmed = note.trim();
    if (trimmed && noteLockedOut) {
      setError('Unlock your encrypted journal first before saving a note, or leave the note blank.');
      return;
    }
    const parsedSleep = sleepHours.trim() === '' ? null : Number(sleepHours);
    if (parsedSleep !== null && (Number.isNaN(parsedSleep) || parsedSleep < 0 || parsedSleep > 24)) {
      setError('Sleep hours must be between 0 and 24.');
      return;
    }

    setBusy(true);
    try {
      let notePayload: string | null = null;
      let ciphertextPayload: string | null = null;
      if (trimmed) {
        if (e2eeDek) {
          ciphertextPayload = await encryptNote(e2eeDek, userId, day, trimmed);
        } else {
          notePayload = trimmed;
        }
      }
      const saved = await api.upsertJournalEntry(day, {
        mood,
        energy,
        sleep_hours: parsedSleep,
        tags,
        note: notePayload,
        note_ciphertext: ciphertextPayload,
      });
      onSaved(saved, trimmed || null);
      if (crisisDetected || saved.crisis_detected) {
        onToast('Check-in saved. Support resources are right here whenever you need them.');
      } else {
        onToast(e2eeDek && trimmed ? 'Encrypted check-in saved.' : 'Check-in saved.');
        onClose();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save check-in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkInTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet max-w-lg">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <div>
            <h3 id="checkInTitle" className="title !text-[1.6rem]">
              Daily check-in
            </h3>
            <p className="text-mute text-sm mt-1">A 20-second snapshot of mood, energy, and rest.</p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn shrink-0" aria-label="Close">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {!isAuthenticated ? (
          <div className="space-y-4">
            <p className="text-sm text-mute">
              Sign in to save daily mood check-ins and unlock correlation insights with your laps.
            </p>
            <button type="button" onClick={onOpenAuth} className="btn btn-lamp w-full">
              Sign in
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="checkInDay" className="field-label">
                Date
              </label>
              <input
                id="checkInDay"
                type="date"
                value={day}
                max={todayLocalIso()}
                onChange={(e) => setDay(e.target.value)}
                className="field w-full mt-1.5"
              />
            </div>

            <div>
              <div className="field-label mb-2">Mood</div>
              <div className="grid grid-cols-5 gap-2">
                {MOOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMood(opt.value)}
                    aria-pressed={mood === opt.value}
                    className={`rounded-2xl border py-2.5 px-1 flex flex-col items-center gap-1 transition ${
                      mood === opt.value
                        ? 'border-lamp bg-surface text-ink'
                        : 'border-line text-mute hover:border-faint'
                    }`}
                  >
                    <span className="text-xl" aria-hidden="true">
                      {opt.emoji}
                    </span>
                    <span className="text-[11px] font-medium">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between text-sm">
                  <label htmlFor="checkInEnergy" className="field-label !mb-0">
                    Energy
                  </label>
                  <span className="text-mute tabular-nums">{energy}/5</span>
                </div>
                <input
                  id="checkInEnergy"
                  type="range"
                  min={1}
                  max={5}
                  value={energy}
                  onChange={(e) => setEnergy(Number(e.target.value))}
                  className="w-full mt-2 accent-lamp"
                />
              </div>
              <div>
                <label htmlFor="checkInSleep" className="field-label">
                  Sleep (hours)
                </label>
                <input
                  id="checkInSleep"
                  type="number"
                  min={0}
                  max={24}
                  step={0.5}
                  value={sleepHours}
                  onChange={(e) => setSleepHours(e.target.value)}
                  className="field w-full mt-1.5"
                />
              </div>
            </div>

            <div>
              <div className="field-label mb-2">Context tags</div>
              <div className="flex flex-wrap gap-2">
                {QUICK_TAGS.map((tag) => {
                  const active = tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                        active
                          ? 'border-lamp bg-surface text-ink'
                          : 'border-line text-mute hover:border-faint'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="checkInNote" className="field-label !mb-0">
                  Private note (optional)
                </label>
                {e2eeDek ? (
                  <span className="text-[11px] font-medium text-lamp-text">End-to-end encrypted</span>
                ) : e2eeConfigured ? (
                  <button
                    type="button"
                    onClick={onOpenE2ee}
                    className="text-[11px] font-medium text-tide-text underline"
                  >
                    Unlock to encrypt
                  </button>
                ) : null}
              </div>
              <textarea
                id="checkInNote"
                rows={3}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={noteLockedOut}
                placeholder={
                  noteLockedOut
                    ? 'Unlock your encrypted journal to write a note.'
                    : 'What shaped your focus or cravings today?'
                }
                className="field w-full resize-none"
              />
              <div className="text-right text-[11px] text-faint mt-1 tabular-nums">
                {note.length}/2000
              </div>
            </div>

            {crisisDetected && (
              <div
                role="alert"
                className="rounded-2xl border border-ember bg-surface p-4 space-y-1.5"
              >
                <div className="text-sm font-semibold text-ember-text">You are not alone</div>
                <p className="text-sm text-ink">{CRISIS_HELP_TEXT}</p>
              </div>
            )}

            {error && <p className="text-sm text-ember-text">{error}</p>}

            <button type="submit" disabled={busy} className="btn btn-lamp w-full">
              {busy ? 'Saving…' : 'Save check-in'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
