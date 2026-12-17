import type { LapRecord, TimerState } from '../types/detox';
import { formatDurationCompact } from './constants';

export function exportLapsCsv(laps: LapRecord[]): boolean {
  if (!laps.length) return false;

  const headers = [
    'Lap_Number',
    'Hours_Avoided',
    'Duration_Formatted',
    'Relapsed_At',
    'Time_Of_Day_Bucket',
    'Platform',
    'Triggers',
    'What_Happened_Before',
    'Feeling_Before',
    'Feeling_Before_Note',
    'Feeling_After',
    'Feeling_After_Note',
    'Relapse_Duration',
    'Next_Time_Plan',
  ];

  const cell = (value: unknown): string => {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  const total = laps.length;
  const rows = laps.map((l, idx) => [
    total - idx,
    Number(l.hours_avoided) || 0,
    cell(formatDurationCompact(l.duration_ms)),
    cell(new Date(l.relapsed_at_ms).toISOString()),
    cell(l.time_of_day_bucket),
    cell(l.platform),
    cell((l.triggers || []).join('; ')),
    cell(l.what_happened_before),
    cell(l.feeling_before),
    cell(l.feeling_before_note),
    cell(l.feeling_after),
    cell(l.feeling_after_note),
    cell(l.relapse_duration),
    cell(l.next_time_plan),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadBlob(
    new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
    `lifeback-laps-${new Date().toISOString().slice(0, 10)}.csv`,
  );
  return true;
}

export function exportBackupJson(timer: TimerState, laps: LapRecord[]): boolean {
  const payload = {
    exportedAt: new Date().toISOString(),
    currentStreakTimer: {
      isRunning: timer.is_running,
      currentLapStartTime: timer.current_lap_start_ms,
      accumulatedMs: timer.accumulated_ms,
      streakInitialStartTime: timer.streak_initial_start_ms,
    },
    urgesDefeated: timer.urges_defeated || 0,
    laps: laps.map((l) => ({
      id: l.id,
      durationMs: l.duration_ms,
      hoursAvoided: l.hours_avoided,
      startedAtMs: l.started_at_ms,
      relapsedAtMs: l.relapsed_at_ms,
      timeOfDayBucket: l.time_of_day_bucket,
      platform: l.platform,
      triggers: l.triggers,
      whatHappenedBefore: l.what_happened_before,
      feelingBefore: l.feeling_before,
      feelingBeforeNote: l.feeling_before_note,
      feelingAfter: l.feeling_after,
      feelingAfterNote: l.feeling_after_note,
      relapseDuration: l.relapse_duration,
      nextTimePlan: l.next_time_plan,
    })),
  };
  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    `lifeback-backup-${new Date().toISOString().slice(0, 10)}.json`,
  );
  return true;
}

export async function copySummaryReport(
  currentElapsedMs: number,
  laps: LapRecord[],
  urgesDefeated: number,
): Promise<boolean> {
  const elapsed = formatDurationCompact(currentElapsedMs);
  const lines = [
    '=== SOCIAL MEDIA DETOX & RELAPSE PATTERN REPORT ===',
    `Current Clean Streak: ${elapsed}`,
    `Total Relapses Logged: ${laps.length}`,
    `Urges Surfed / Defeated: ${urgesDefeated}`,
    '',
    '--- RECENT LAPS ---',
    ...laps.slice(0, 10).map(
      (l, i) =>
        `Lap #${laps.length - i}: Avoided ${formatDurationCompact(l.duration_ms)} (${l.hours_avoided}h) | Failed in ${l.time_of_day_bucket} on ${l.platform} | Trigger: ${(l.triggers || []).join(', ')} | Felt ${l.feeling_before} -> ${l.feeling_after}`,
    ),
  ];

  const text = lines.join('\n');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
  return true;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
