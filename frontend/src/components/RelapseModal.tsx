import React, { useEffect, useState } from 'react';
import {
  FEELING_AFTER_OPTIONS,
  FEELING_BEFORE_OPTIONS,
  PLATFORM_OPTIONS,
  RELAPSE_DURATION_OPTIONS,
  TRIGGER_OPTIONS,
  formatDateTimeReadable,
  getTimeOfDayBucket,
} from '../lib/constants';
import type { CreateLapInput, RelapsePrefill } from '../types/detox';

interface RelapseModalProps {
  open: boolean;
  capturedMs: number;
  streakInitialStartMs: number | null;
  nextLapNumber: number;
  prefill?: RelapsePrefill | null;
  onClose: () => void;
  onSubmit: (payload: CreateLapInput) => Promise<void>;
  onError: (message: string) => void;
}

export function RelapseModal({
  open,
  capturedMs,
  streakInitialStartMs,
  nextLapNumber,
  prefill,
  onClose,
  onSubmit,
  onError,
}: RelapseModalProps): React.ReactElement | null {
  const [timestampMs, setTimestampMs] = useState<number>(Date.now());
  const [selectedPlatform, setSelectedPlatform] = useState<string | null>(null);
  const [customPlatform, setCustomPlatform] = useState('');
  const [selectedTriggers, setSelectedTriggers] = useState<string[]>([]);
  const [whatHappenedBefore, setWhatHappenedBefore] = useState('');
  const [feelingBefore, setFeelingBefore] = useState<string | null>(null);
  const [feelingBeforeNote, setFeelingBeforeNote] = useState('');
  const [feelingAfter, setFeelingAfter] = useState<string | null>(null);
  const [feelingAfterNote, setFeelingAfterNote] = useState('');
  const [relapseDuration, setRelapseDuration] = useState('');
  const [nextTimePlan, setNextTimePlan] = useState('');
  const [autoRestart, setAutoRestart] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTimestampMs(prefill?.relapsedAtMs || Date.now());
      if (prefill?.platform) {
        const match = PLATFORM_OPTIONS.find(
          (p) => p.toLowerCase() === prefill.platform?.toLowerCase(),
        );
        if (match) {
          setSelectedPlatform(match);
          setCustomPlatform('');
        } else {
          setSelectedPlatform('Other');
          setCustomPlatform(prefill.platform);
        }
      } else {
        setSelectedPlatform(null);
        setCustomPlatform('');
      }
      setSelectedTriggers([]);
      setWhatHappenedBefore('');
      setFeelingBefore(null);
      setFeelingBeforeNote('');
      setFeelingAfter(null);
      setFeelingAfterNote('');
      setRelapseDuration('');
      setNextTimePlan('');
      setAutoRestart(true);
    }
  }, [open, prefill]);

  if (!open) return null;

  const bucket = getTimeOfDayBucket(new Date(timestampMs));
  const totalMinutes = Math.floor(capturedMs / 60000);
  const hhmm = `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}.${String(totalMinutes % 60).padStart(2, '0')}`;

  const toggleTrigger = (trig: string): void => {
    setSelectedTriggers((prev) =>
      prev.includes(trig) ? prev.filter((item) => item !== trig) : [...prev, trig],
    );
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const missing: string[] = [];
    if (!selectedPlatform) missing.push('the app or site');
    if (!feelingBefore) missing.push('how you felt before');
    if (!feelingAfter) missing.push('how you feel now');
    if (missing.length > 0) {
      onError(`Please choose ${missing.join(', ')}`);
      return;
    }

    const chosenPlatform =
      selectedPlatform === 'Other' && customPlatform.trim()
        ? customPlatform.trim()
        : selectedPlatform || 'Other';

    setSaving(true);
    try {
      await onSubmit({
        duration_ms: capturedMs,
        started_at_ms: streakInitialStartMs || Math.max(1, timestampMs - capturedMs),
        relapsed_at_ms: timestampMs,
        time_of_day_bucket: bucket,
        platform: chosenPlatform,
        triggers: selectedTriggers.length > 0 ? selectedTriggers : ['Unspecified'],
        what_happened_before: whatHappenedBefore.trim(),
        feeling_before: feelingBefore || 'Unspecified',
        feeling_before_note: feelingBeforeNote.trim(),
        feeling_after: feelingAfter || 'Unspecified',
        feeling_after_note: feelingAfterNote.trim(),
        relapse_duration: relapseDuration,
        next_time_plan: nextTimePlan.trim(),
        auto_restart_next_lap: autoRestart,
        source: prefill?.source || 'manual',
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="relapseTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet max-w-2xl">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <div>
            <h3 id="relapseTitle" className="title !text-[1.7rem]">
              Log a slip
            </h3>
            <p className="text-mute text-sm mt-1.5">
              No shame. Writing it down is how the pattern loses its grip.
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn shrink-0" aria-label="Close">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-7">
          <div className="grid grid-cols-2 gap-5 pb-6 border-b border-line">
            <div>
              <span className="field-hint block">This lap lasted</span>
              <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                <span className="numeral text-lamp-text text-[2.4rem]">{hhmm}</span>
                <span className="field-hint">hh.mm</span>
              </div>
            </div>
            <div>
              <span className="field-hint block">When you slipped</span>
              <div className="font-semibold text-ink mt-1.5">
                {formatDateTimeReadable(timestampMs)}
              </div>
              <div className="mt-2">
                <span className="tag tag-ember">{bucket}</span>
              </div>
            </div>
          </div>

          <div>
            <span className="field-label mb-3">
              Which app or site pulled you in? <span className="text-ember-text" aria-hidden="true">*</span>
            </span>
            <div className="flex flex-wrap gap-2">
              {PLATFORM_OPTIONS.map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => setSelectedPlatform(plat)}
                  className={`chip ${selectedPlatform === plat ? 'chip-on' : ''}`}
                  aria-pressed={selectedPlatform === plat}
                >
                  {plat}
                </button>
              ))}
            </div>
            {selectedPlatform === 'Other' && (
              <div className="mt-3">
                <input
                  type="text"
                  maxLength={60}
                  value={customPlatform}
                  onChange={(e) => setCustomPlatform(e.target.value)}
                  placeholder="App or website name"
                  aria-label="Custom app or site name"
                  className="field"
                />
              </div>
            )}
          </div>

          <div>
            <span className="field-label mb-3">
              What set it off? <span className="field-hint font-normal">Choose all that apply</span>
            </span>
            <div className="flex flex-wrap gap-2 mb-3">
              {TRIGGER_OPTIONS.map((trig) => {
                const active = selectedTriggers.includes(trig);
                return (
                  <button
                    key={trig}
                    type="button"
                    onClick={() => toggleTrigger(trig)}
                    className={`chip ${active ? 'chip-on-ember' : ''}`}
                    aria-pressed={active}
                  >
                    {trig}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              maxLength={300}
              value={whatHappenedBefore}
              onChange={(e) => setWhatHappenedBefore(e.target.value)}
              placeholder="Where were you? What was going on?"
              aria-label="What happened before"
              className="field"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-7">
            <div>
              <span className="field-label mb-3">How did you feel right before?</span>
              <div className="flex flex-wrap gap-2 mb-3">
                {FEELING_BEFORE_OPTIONS.map((feel) => (
                  <button
                    key={feel}
                    type="button"
                    onClick={() => setFeelingBefore(feel)}
                    className={`chip ${feelingBefore === feel ? 'chip-on' : ''}`}
                    aria-pressed={feelingBefore === feel}
                  >
                    {feel}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={300}
                value={feelingBeforeNote}
                onChange={(e) => setFeelingBeforeNote(e.target.value)}
                placeholder="Anything to add (optional)"
                aria-label="Notes on how you felt before"
                className="field"
              />
            </div>

            <div>
              <span className="field-label mb-3">How do you feel now?</span>
              <div className="flex flex-wrap gap-2 mb-3">
                {FEELING_AFTER_OPTIONS.map((feel) => (
                  <button
                    key={feel}
                    type="button"
                    onClick={() => setFeelingAfter(feel)}
                    className={`chip ${feelingAfter === feel ? 'chip-on' : ''}`}
                    aria-pressed={feelingAfter === feel}
                  >
                    {feel}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={300}
                value={feelingAfterNote}
                onChange={(e) => setFeelingAfterNote(e.target.value)}
                placeholder="Anything to add (optional)"
                aria-label="Notes on how you feel now"
                className="field"
              />
            </div>
          </div>

          <div>
            <span className="field-label mb-3">About how long did you scroll?</span>
            <div className="flex flex-wrap gap-2">
              {RELAPSE_DURATION_OPTIONS.map((dur) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() => setRelapseDuration(dur)}
                  className={`chip ${relapseDuration === dur ? 'chip-on' : ''}`}
                  aria-pressed={relapseDuration === dur}
                >
                  {dur}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="nextTimePlanInput" className="field-label mb-2">
              What will you do differently next time?
            </label>
            <textarea
              id="nextTimePlanInput"
              maxLength={300}
              rows={2}
              value={nextTimePlan}
              onChange={(e) => setNextTimePlan(e.target.value)}
              placeholder="Phone in the drawer, open the 90-second wave, twenty push-ups, a tall glass of cold water"
              className="field"
            />
          </div>

          <label htmlFor="autoRestartNextLapCheckbox" className="flex items-start gap-3 text-ink cursor-pointer">
            <input
              type="checkbox"
              id="autoRestartNextLapCheckbox"
              checked={autoRestart}
              onChange={(e) => setAutoRestart(e.target.checked)}
              className="mt-1 w-5 h-5 accent-[rgb(var(--c-lamp))] shrink-0"
            />
            <span>Start lap {nextLapNumber} as soon as I save</span>
          </label>

          <div className="pt-5 border-t border-line flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
            <button type="button" onClick={onClose} className="btn btn-quiet">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn btn-lamp">
              {saving ? 'Saving...' : 'Save reflection and reset lap'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
