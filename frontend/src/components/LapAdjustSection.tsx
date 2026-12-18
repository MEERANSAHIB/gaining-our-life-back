import React from 'react';

interface LapAdjustSectionProps {
  open: boolean;
  onToggle: () => void;
  startValue: string;
  onStartValueChange: (value: string) => void;
  onApplyStart: () => void;
  resetConfirmPending: boolean;
  onDiscardReset: () => void;
}

/**
 * Lap corrections (backdate the start, or discard the lap). Lives at the end of the
 * Patterns tab so the home screen stays focused on the timer itself.
 */
export function LapAdjustSection({
  open,
  onToggle,
  startValue,
  onStartValueChange,
  onApplyStart,
  resetConfirmPending,
  onDiscardReset,
}: LapAdjustSectionProps): React.ReactElement {
  return (
    <section className="rule-top pt-8 mt-14">
      <h3 className="font-semibold text-ink text-lg">Adjust this lap</h3>
      <p className="text-mute text-sm mt-1">Forgot to start the timer when you put the phone down? Fix it here.</p>

      {!open ? (
        <button type="button" onClick={onToggle} className="link-btn mt-3">
          Change start time
        </button>
      ) : (
        <div className="mt-4">
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="customStartTimeInput" className="field-label">
              Start time for this lap
            </label>
            <button type="button" onClick={onToggle} className="link-btn">
              Close
            </button>
          </div>
          <p className="field-hint mb-3">
            Stopped scrolling earlier today or yesterday? Set the time you actually quit.
          </p>
          <div className="flex gap-2">
            <input
              id="customStartTimeInput"
              type="datetime-local"
              value={startValue}
              onChange={(e) => onStartValueChange(e.target.value)}
              className="field flex-1 min-w-0"
            />
            <button type="button" onClick={onApplyStart} className="btn btn-lamp !px-5">
              Apply
            </button>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={onDiscardReset}
              className={`link-btn ${resetConfirmPending ? 'text-ember-text font-semibold' : ''}`}
            >
              {resetConfirmPending ? 'Tap again to discard' : 'Discard lap and reset to zero'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
