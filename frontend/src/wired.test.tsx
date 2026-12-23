import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import App from './App';
import { CheckInSheet } from './components/CheckInSheet';
import { E2eeModal } from './components/E2eeModal';
import { createIdleTimer } from './lib/constants';
import {
  applyQueuedEventsToTimer,
  clearAllQueuedTimerEvents,
  listQueuedTimerEvents,
  queueTimerEvent,
} from './lib/offlineSync';

describe('Wired UI surfaces (F6, F7, F8, F10)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => {
          store.clear();
        },
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens Coach tab cleanly for signed-out guests', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 }),
    );
    render(<App />);
    const coachTabs = await screen.findAllByRole('tab', { name: /Coach/i });
    fireEvent.click(coachTabs[0]);
    expect(await screen.findByRole('heading', { level: 2, name: 'Coach' })).toBeInTheDocument();
  });

  it('opens CheckInSheet from Today tab and shows crisis support alert offline', async () => {
    render(
      <CheckInSheet
        open={true}
        isAuthenticated={true}
        userId="u-test"
        e2eeConfigured={false}
        e2eeDek={null}
        onClose={() => undefined}
        onSaved={() => undefined}
        onOpenAuth={() => undefined}
        onOpenE2ee={() => undefined}
        onToast={() => undefined}
      />,
    );
    const noteBox = screen.getByLabelText(/Private note/i);
    fireEvent.change(noteBox, { target: { value: 'I want to hurt myself' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/14416/);
  });

  it('renders E2eeModal setup mode and validates passphrase mismatch', () => {
    render(
      <E2eeModal
        open={true}
        userId="u-test"
        existingBundle={null}
        onClose={() => undefined}
        onUnlocked={() => undefined}
        onToast={() => undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText(/^Passphrase/i), { target: { value: 'secret123' } });
    fireEvent.change(screen.getByLabelText(/Confirm passphrase/i), {
      target: { value: 'different123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enable end-to-end encryption/i }));
    expect(screen.getByText(/Passphrases do not match/i)).toBeInTheDocument();
  });

  it('queues, folds, and clears offline timer events', async () => {
    const uid = 'u-offline-1';
    await clearAllQueuedTimerEvents(uid);
    const ev = await queueTimerEvent(uid, 'start', undefined, 1_700_000_000_000);
    expect(ev.kind).toBe('start');

    const queued = await listQueuedTimerEvents(uid);
    expect(queued).toHaveLength(1);

    const folded = applyQueuedEventsToTimer(createIdleTimer(), queued);
    expect(folded.is_running).toBe(true);
    expect(folded.current_lap_start_ms).toBe(1_700_000_000_000);

    await clearAllQueuedTimerEvents(uid);
    expect(await listQueuedTimerEvents(uid)).toHaveLength(0);
  });
});
