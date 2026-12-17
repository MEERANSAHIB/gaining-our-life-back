import React, { useRef, useState } from 'react';
import { copySummaryReport, exportBackupJson, exportLapsCsv } from '../lib/portability';
import type { LapRecord, TimerState } from '../types/detox';

interface BackupModalProps {
  open: boolean;
  cloudLabel: string;
  timer: TimerState;
  laps: LapRecord[];
  currentElapsedMs: number;
  onClose: () => void;
  onImportJson: (payload: Record<string, unknown>) => Promise<void>;
  onResetAll: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function BackupModal({
  open,
  cloudLabel,
  timer,
  laps,
  currentElapsedMs,
  onClose,
  onImportJson,
  onResetAll,
  onToast,
}: BackupModalProps): React.ReactElement | null {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const body = Array.isArray(parsed)
        ? { laps: parsed }
        : (parsed as Record<string, unknown>);
      await onImportJson(body);
      onClose();
    } catch {
      onToast('Failed to parse JSON backup file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleResetTap = async (): Promise<void> => {
    if (!confirmReset) {
      setConfirmReset(true);
      window.setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    setConfirmReset(false);
    await onResetAll();
    onClose();
  };

  return (
    <div
      className="scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backupTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet max-w-lg">
        <div className="sheet-grab" />
        <div className="sheet-head">
          <div>
            <h3 id="backupTitle" className="title !text-[1.7rem]">
              Backup and export
            </h3>
            <p className="text-mute text-sm mt-1.5">Your data belongs to you.</p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn shrink-0" aria-label="Close">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="space-y-6">
          <dl className="divide-y divide-line border-y border-line text-[0.95rem]">
            <div className="flex items-center justify-between py-3">
              <dt className="text-mute">Cloud sync</dt>
              <dd className="font-semibold text-ink">{cloudLabel}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-mute">Laps recorded</dt>
              <dd className="font-semibold text-ink tabular-nums">{laps.length}</dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                if (exportLapsCsv(laps)) onToast('CSV downloaded');
                else onToast('No laps to export yet.');
              }}
              className="btn btn-quiet !justify-start !items-start flex-col !gap-1 !py-3.5 text-left"
            >
              <span className="font-semibold">Export CSV</span>
              <span className="text-mute text-[0.82rem] font-normal">For Excel, Sheets or Notion</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportBackupJson(timer, laps);
                onToast('Backup downloaded');
              }}
              className="btn btn-quiet !justify-start !items-start flex-col !gap-1 !py-3.5 text-left"
            >
              <span className="font-semibold">Export JSON backup</span>
              <span className="text-mute text-[0.82rem] font-normal">Everything, restorable any time</span>
            </button>
          </div>

          <button
            type="button"
            onClick={async () => {
              await copySummaryReport(currentElapsedMs, laps, timer.urges_defeated || 0);
              onToast('Report copied');
            }}
            className="btn btn-lamp w-full"
          >
            Copy progress report
          </button>

          <div className="pt-5 border-t border-line">
            <span className="field-label mb-2">Restore from a backup (including Firebase JSON)</span>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="btn btn-quiet w-full"
            >
              Choose a JSON backup file
            </button>
          </div>

          <div className="pt-5 border-t border-line">
            <span className="field-label text-ember-text">Reset all data</span>
            <p className="field-hint mt-1 mb-3">
              Erase every logged lap, urges surfed count, and reset the timer to zero.
            </p>
            <button type="button" onClick={handleResetTap} className="btn btn-slip w-full">
              {confirmReset ? 'Tap again to erase everything' : 'Reset all data'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
