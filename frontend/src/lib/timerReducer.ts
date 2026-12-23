/**
 * Deterministic timer event fold reducer matching backend/app/services/timer_reducer.py (F8).
 */
export type TimerEventKind = 'start' | 'pause' | 'reset' | 'backdate';

export interface SyncTimerEvent {
  id: string;
  kind: TimerEventKind;
  at_ms: number;
  payload?: { start_time_ms?: number };
}

export interface FoldedTimerState {
  is_running: boolean;
  current_lap_start_ms: number | null;
  accumulated_ms: number;
  streak_initial_start_ms: number | null;
}

export function foldTimerEvents(events: SyncTimerEvent[]): FoldedTimerState {
  const ordered = [...events].sort((a, b) => {
    if (a.at_ms !== b.at_ms) return a.at_ms - b.at_ms;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  let is_running = false;
  let current_lap_start_ms: number | null = null;
  let accumulated_ms = 0;
  let streak_initial_start_ms: number | null = null;

  for (const ev of ordered) {
    if (ev.kind === 'start') {
      if (!is_running) {
        if (streak_initial_start_ms === null) streak_initial_start_ms = ev.at_ms;
        current_lap_start_ms = ev.at_ms;
        is_running = true;
      }
    } else if (ev.kind === 'pause') {
      if (is_running && current_lap_start_ms !== null) {
        accumulated_ms += Math.max(0, ev.at_ms - current_lap_start_ms);
        current_lap_start_ms = null;
        is_running = false;
      }
    } else if (ev.kind === 'reset') {
      is_running = true;
      current_lap_start_ms = ev.at_ms;
      accumulated_ms = 0;
      streak_initial_start_ms = ev.at_ms;
    } else if (ev.kind === 'backdate') {
      const chosen =
        typeof ev.payload?.start_time_ms === 'number' ? ev.payload.start_time_ms : ev.at_ms;
      is_running = true;
      current_lap_start_ms = chosen;
      accumulated_ms = 0;
      streak_initial_start_ms = chosen;
    }
  }

  return {
    is_running,
    current_lap_start_ms,
    accumulated_ms,
    streak_initial_start_ms,
  };
}
