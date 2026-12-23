import { api } from '../../api/client';
import type { UrgeEventCreateInput, UrgeOutcome, UrgeSource } from '../../types/detox';
import { drainNativeOutboxEvents } from './nativeState';

const VALID_SOURCES = new Set<UrgeSource>(['manual', 'widget', 'blocker', 'notification']);
const VALID_OUTCOMES = new Set<UrgeOutcome>(['defeated', 'gave_in', 'dismissed']);

/**
 * Drain background events collected by Android native plugins and upload them idempotently
 * via the normal authenticated session (P0 §2.3). Safe no-op on the web.
 */
export async function drainNativeOutbox(): Promise<{ urgesUploaded: number }> {
  const raw = await drainNativeOutboxEvents();
  if (raw.length === 0) return { urgesUploaded: 0 };

  const urgeBatch: UrgeEventCreateInput[] = [];
  for (const item of raw) {
    if (item.kind !== 'urge') continue;
    const atMs = Number(item.at_ms);
    if (!Number.isFinite(atMs) || atMs <= 0) continue;
    const source = VALID_SOURCES.has(item.source as UrgeSource)
      ? (item.source as UrgeSource)
      : 'blocker';
    const outcome = VALID_OUTCOMES.has(item.outcome as UrgeOutcome)
      ? (item.outcome as UrgeOutcome)
      : 'defeated';
    urgeBatch.push({
      at_ms: Math.floor(atMs),
      source,
      outcome,
      package: typeof item.package === 'string' ? item.package.slice(0, 120) : null,
      client_event_id:
        typeof item.client_event_id === 'string' && item.client_event_id.length > 0
          ? item.client_event_id
          : null,
    });
  }

  let uploaded = 0;
  for (let i = 0; i < urgeBatch.length; i += 100) {
    const chunk = urgeBatch.slice(i, i + 100);
    const res = await api.postUrgeBatch(chunk);
    uploaded += res.inserted_count;
  }
  return { urgesUploaded: uploaded };
}
