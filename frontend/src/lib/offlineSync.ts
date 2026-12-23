/**
 * Offline-first timer event outbox (F8).
 * Uses IndexedDB when available and transparently falls back to localStorage
 * in restricted environments (e.g. private browsing or jsdom tests).
 */
import { api } from '../api/client';
import type { SyncTimerEventPushItem, TimerState } from '../types/detox';
import { foldTimerEvents, type TimerEventKind } from './timerReducer';

const DB_NAME = 'lifeback_offline_v1';
const DB_VERSION = 1;
const STORE_NAME = 'timer_events';
const DEVICE_ID_KEY = 'lifeback_device_id_v1';
const FALLBACK_PREFIX = 'lifeback_timer_queue_v1_';

interface StoredTimerEvent extends SyncTimerEventPushItem {
  user_id: string;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const next = makeUuid();
    localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return 'web-ephemeral';
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('user_id', 'user_id', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFallback(userId: string): StoredTimerEvent[] {
  try {
    const raw = localStorage.getItem(`${FALLBACK_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as StoredTimerEvent[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(userId: string, events: StoredTimerEvent[]): void {
  try {
    if (events.length === 0) localStorage.removeItem(`${FALLBACK_PREFIX}${userId}`);
    else localStorage.setItem(`${FALLBACK_PREFIX}${userId}`, JSON.stringify(events));
  } catch {
    // ignore storage quota errors
  }
}

export async function listQueuedTimerEvents(userId: string): Promise<StoredTimerEvent[]> {
  const db = await openDb();
  if (!db) return readFallback(userId);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('user_id');
      const req = idx.getAll(IDBKeyRange.only(userId));
      req.onsuccess = () => resolve((req.result as StoredTimerEvent[]) || []);
      req.onerror = () => resolve(readFallback(userId));
    } catch {
      resolve(readFallback(userId));
    } finally {
      db.close();
    }
  });
}

export async function queueTimerEvent(
  userId: string,
  kind: TimerEventKind,
  payload?: { start_time_ms?: number },
  atMs = Date.now(),
): Promise<StoredTimerEvent> {
  const event: StoredTimerEvent = {
    id: makeUuid(),
    user_id: userId,
    kind,
    at_ms: atMs,
    payload: payload ?? {},
    device_id: getDeviceId(),
  };
  const db = await openDb();
  if (!db) {
    const existing = readFallback(userId);
    writeFallback(userId, [...existing, event]);
    return event;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(event);
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        const existing = readFallback(userId);
        writeFallback(userId, [...existing, event]);
        resolve();
      };
    } catch {
      const existing = readFallback(userId);
      writeFallback(userId, [...existing, event]);
      resolve();
    } finally {
      db.close();
    }
  });
  return event;
}

export async function clearQueuedTimerEvents(userId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const idSet = new Set(ids);
  const db = await openDb();
  if (!db) {
    writeFallback(
      userId,
      readFallback(userId).filter((e) => !idSet.has(e.id)),
    );
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const id of ids) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      db.close();
    }
  });
}

export async function clearAllQueuedTimerEvents(userId: string): Promise<void> {
  const queued = await listQueuedTimerEvents(userId);
  await clearQueuedTimerEvents(
    userId,
    queued.map((e) => e.id),
  );
  writeFallback(userId, []);
}

export function applyQueuedEventsToTimer(
  baseTimer: TimerState,
  events: SyncTimerEventPushItem[],
): TimerState {
  if (events.length === 0) return baseTimer;
  const seed: SyncTimerEventPushItem[] = [];
  if (baseTimer.streak_initial_start_ms) {
    seed.push({ id: '00000000-seed-start', kind: 'start', at_ms: baseTimer.streak_initial_start_ms });
  }
  if (!baseTimer.is_running && baseTimer.current_lap_start_ms === null && baseTimer.accumulated_ms > 0) {
    const startRef = baseTimer.streak_initial_start_ms ?? 0;
    seed.push({ id: '00000000-seed-pause', kind: 'pause', at_ms: startRef + baseTimer.accumulated_ms });
  }
  const folded = foldTimerEvents([...seed, ...events]);
  return {
    ...baseTimer,
    is_running: folded.is_running,
    current_lap_start_ms: folded.current_lap_start_ms,
    accumulated_ms: folded.accumulated_ms,
    streak_initial_start_ms: folded.streak_initial_start_ms,
  };
}

export async function flushTimerSync(
  userId: string,
  baseUrgesDefeated: number,
): Promise<{ pushed: number; pending: number; timer: TimerState | null }> {
  const queued = await listQueuedTimerEvents(userId);
  if (queued.length === 0) return { pushed: 0, pending: 0, timer: null };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { pushed: 0, pending: queued.length, timer: null };
  }

  const batch = queued.slice(0, 200);
  try {
    const res = await api.syncPush(
      batch.map(({ id, kind, at_ms, payload, device_id }) => ({
        id,
        kind,
        at_ms,
        payload,
        device_id,
      })),
    );
    await clearQueuedTimerEvents(
      userId,
      batch.map((e) => e.id),
    );
    const remaining = queued.length - batch.length;
    return {
      pushed: batch.length,
      pending: remaining,
      timer: {
        is_running: res.timer.is_running,
        current_lap_start_ms: res.timer.current_lap_start_ms,
        accumulated_ms: res.timer.accumulated_ms,
        streak_initial_start_ms: res.timer.streak_initial_start_ms,
        urges_defeated: baseUrgesDefeated,
      },
    };
  } catch {
    return { pushed: 0, pending: queued.length, timer: null };
  }
}
