import React, { useEffect, useState } from 'react';
import { ApiError, api } from '../api/client';
import { NEGATIVE_AFTER_FEELINGS } from '../lib/constants';
import { SafeMarkdown } from '../lib/markdown';
import type { LapRecord } from '../types/detox';

interface UrgeSurferModalProps {
  open: boolean;
  laps: LapRecord[];
  isAuthenticated: boolean;
  onClose: () => void;
  onDefeated: () => Promise<void>;
  onRelapsed: () => void;
}

export function UrgeSurferModal({
  open,
  laps,
  isAuthenticated,
  onClose,
  onDefeated,
  onRelapsed,
}: UrgeSurferModalProps): React.ReactElement | null {
  const [remainingSeconds, setRemainingSeconds] = useState(90);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRemainingSeconds(90);
    setAiMessage(null);
    setAiError(null);

    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [open]);

  if (!open) return null;

  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const cyclePos = (90 - remainingSeconds) % 8;
  const cue =
    remainingSeconds === 0
      ? 'The wave has passed. Well done.'
      : cyclePos < 3
        ? 'Breathe in slowly'
        : cyclePos < 5
          ? 'Hold gently'
          : 'Breathe out fully';

  const negSet = new Set<string>(NEGATIVE_AFTER_FEELINGS);
  const counts: Record<string, number> = {};
  let totalNeg = 0;
  laps.forEach((l) => {
    if (l.feeling_after && negSet.has(l.feeling_after)) {
      counts[l.feeling_after] = (counts[l.feeling_after] || 0) + 1;
      totalNeg++;
    }
  });
  const sortedNeg = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const topFeel = sortedNeg[0]?.[0];
  const negPct = laps.length > 0 ? Math.round((totalNeg / laps.length) * 100) : 0;

  const requestAiCompanion = async (): Promise<void> => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await api.getUrgeCheck('', false);
      setAiMessage(res.summary_md);
    } catch (err) {
      if (err instanceof ApiError) {
        setAiError(err.message);
      } else {
        setAiError('Unable to reach AI companion right now.');
      }
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div
      className="scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="urgeTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet max-w-lg !pt-0 overflow-x-hidden">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <h3 id="urgeTitle" className="title !text-[1.7rem]">
            Ride the wave
          </h3>
          <button type="button" onClick={onClose} className="icon-btn shrink-0" aria-label="Close">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex flex-col items-center py-3">
          <div className="breath">
            <div className="breath-core">
              <span className="numeral text-ink text-[3.4rem]">{formatted}</span>
              <span className={`cue mt-2 ${remainingSeconds === 0 ? 'cue-done' : ''}`}>{cue}</span>
            </div>
          </div>
        </div>

        <div className="wave" aria-hidden="true" />
        <div className="wave wave-b" aria-hidden="true" />

        <p className="text-mute text-[0.95rem] mt-5">
          An urge rises, peaks and fades if you ride it out instead of acting on it. Breathe with
          the circle for the next <strong className="text-ink">90 seconds</strong>.
        </p>

        <div className="mt-6 border-l-4 border-tide pl-4">
          <div className="font-semibold text-ink text-sm">Your honest reality check</div>
          <p className="text-mute text-[0.95rem] mt-1">
            {topFeel && negPct > 0 ? (
              <>
                In <strong className="text-ink">{negPct}% of your past slips</strong>, scrolling left
                you feeling <strong className="text-ink">{topFeel}</strong>. Your own log shows
                scrolling usually doesn&apos;t deliver the relief it promises.
              </>
            ) : (
              'Urges tend to rise, peak and fade like a wave when you observe them instead of acting on them. Protect your streak.'
            )}
          </p>
        </div>

        {isAuthenticated && (
          <div className="mt-5 p-4 well">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-ink">AI Urge Companion</span>
              <button
                type="button"
                onClick={requestAiCompanion}
                disabled={aiLoading}
                className="btn btn-quiet btn-sm"
              >
                {aiLoading ? 'Thinking...' : aiMessage ? 'Refresh check-in' : 'Get 90s reset tip'}
              </button>
            </div>
            {aiError && <p className="text-ember-text text-xs mt-2">{aiError}</p>}
            {aiMessage && (
              <div className="mt-3 pt-3 border-t border-line">
                <SafeMarkdown content={aiMessage} />
              </div>
            )}
          </div>
        )}

        <div className="mt-6">
          <div className="font-semibold text-ink text-sm mb-2">While the wave passes, do one of these</div>
          <ul className="divide-y divide-line border-y border-line text-[0.95rem] text-ink">
            <li className="py-2.5">Drink a glass of cold water</li>
            <li className="py-2.5">Stand up and stretch</li>
            <li className="py-2.5">Look out of a window for 30 seconds</li>
          </ul>
        </div>

        <div className="mt-7 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <button type="button" onClick={onRelapsed} className="btn btn-quiet">
            I couldn&apos;t resist. Log it
          </button>
          <button
            type="button"
            onClick={onDefeated}
            className={`btn btn-tide ${remainingSeconds === 0 ? 'dot-live' : ''}`}
          >
            I surfed it
          </button>
        </div>
      </div>
    </div>
  );
}
