import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { TimerState, UserPrefs } from '../../types/detox';

/**
 * Unified Android native state bridge (NativeStatePlugin.java, P0 §2.3).
 *
 * Syncs both lap state and mirrored UserPrefs into NativeStore and drains queued background
 * events (urges/relapses recorded while the WebView was closed). No-op in browsers.
 */

export type NativeAction = 'urge' | 'relapse_check' | string;

export interface NativeLapSnapshot {
  isRunning: boolean;
  lapStartMs: number | null;
  accumulatedMs: number;
  bestLapMs: number;
  urgesDefeated: number;
}

export interface NativeOutboxItem {
  kind?: string;
  at_ms?: number;
  source?: string;
  outcome?: string;
  package?: string | null;
  client_event_id?: string;
  [key: string]: unknown;
}

export interface NativeActionEvent {
  action: NativeAction;
  package?: string;
  relapsedAtMs?: number;
}

interface NativeStatePlugin {
  sync(payload: {
    lap: NativeLapSnapshot;
    prefs?: UserPrefs;
    lastNextTimePlan?: string;
  }): Promise<void>;
  clear(): Promise<void>;
  drainOutbox(): Promise<{ events: NativeOutboxItem[] }>;
  addListener(
    eventName: 'action',
    listener: (event: NativeActionEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeState = registerPlugin<NativeStatePlugin>('NativeState');

export function nativeStateAvailable(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('NativeState');
}

let lastSent = '';

export function syncNativeState(
  timer: TimerState,
  bestLapMs: number,
  prefs?: UserPrefs | null,
  lastNextTimePlan?: string,
): void {
  if (!nativeStateAvailable()) return;
  const payload: {
    lap: NativeLapSnapshot;
    prefs?: UserPrefs;
    lastNextTimePlan?: string;
  } = {
    lap: {
      isRunning: timer.is_running,
      lapStartMs: timer.current_lap_start_ms,
      accumulatedMs: timer.accumulated_ms,
      bestLapMs: Math.max(0, bestLapMs),
      urgesDefeated: timer.urges_defeated,
    },
    ...(prefs ? { prefs } : {}),
    ...(lastNextTimePlan !== undefined ? { lastNextTimePlan } : {}),
  };
  const key = JSON.stringify(payload);
  if (key === lastSent) return;
  lastSent = key;
  NativeState.sync(payload).catch(() => {
    lastSent = '';
  });
}

export async function drainNativeOutboxEvents(): Promise<NativeOutboxItem[]> {
  if (!nativeStateAvailable()) return [];
  try {
    const res = await NativeState.drainOutbox();
    return Array.isArray(res.events) ? res.events : [];
  } catch {
    return [];
  }
}

export function onNativeAction(handler: (event: NativeActionEvent) => void): () => void {
  if (!nativeStateAvailable()) return () => {};
  let handle: PluginListenerHandle | null = null;
  let cancelled = false;
  void NativeState.addListener('action', (event) => {
    if (event?.action) handler(event);
  }).then((h) => {
    if (cancelled) void h.remove();
    else handle = h;
  });
  return () => {
    cancelled = true;
    void handle?.remove();
  };
}
