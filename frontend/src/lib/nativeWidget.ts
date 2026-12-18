import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { TimerState } from '../types/detox';

/**
 * Android home-screen widget bridge (frontend/android, LifebackWidgetPlugin.java).
 * Every function is a no-op in a normal browser, so the website is unaffected.
 */

export type WidgetAction = 'urge';

interface WidgetSnapshot {
  isRunning: boolean;
  lapStartMs: number | null;
  accumulatedMs: number;
  bestLapMs: number;
  urgesDefeated: number;
}

interface LifebackWidgetPlugin {
  update(snapshot: WidgetSnapshot): Promise<void>;
  clear(): Promise<void>;
  addListener(
    eventName: 'action',
    listener: (event: { action: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const LifebackWidget = registerPlugin<LifebackWidgetPlugin>('LifebackWidget');

function widgetAvailable(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('LifebackWidget');
}

let lastSent = '';

/** Push the timer to the widget. Skips the bridge call when nothing changed. */
export function syncWidget(timer: TimerState, bestLapMs: number): void {
  if (!widgetAvailable()) return;
  const snapshot: WidgetSnapshot = {
    isRunning: timer.is_running,
    lapStartMs: timer.current_lap_start_ms,
    accumulatedMs: timer.accumulated_ms,
    bestLapMs: Math.max(0, bestLapMs),
    urgesDefeated: timer.urges_defeated,
  };
  const key = JSON.stringify(snapshot);
  if (key === lastSent) return;
  lastSent = key;
  LifebackWidget.update(snapshot).catch(() => {
    lastSent = ''; // retry on the next change
  });
}

/** Listen for widget button taps (e.g. "Ride the wave"). Returns an unsubscribe function. */
export function onWidgetAction(handler: (action: WidgetAction) => void): () => void {
  if (!widgetAvailable()) return () => {};
  let handle: PluginListenerHandle | null = null;
  let cancelled = false;
  void LifebackWidget.addListener('action', ({ action }) => {
    if (action === 'urge') handler(action);
  }).then((h) => {
    if (cancelled) void h.remove();
    else handle = h;
  });
  return () => {
    cancelled = true;
    void handle?.remove();
  };
}
