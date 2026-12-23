import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import App from './App';
import { CheckInSheet } from './components/CheckInSheet';
import { CoachView } from './components/CoachView';
import { E2eeModal } from './components/E2eeModal';
import { JournalView } from './components/JournalView';
import { createIdleTimer } from './lib/constants';
import {
  createCheckBlob,
  decodeSalt,
  deriveKek,
  encryptNote,
  generateDek,
  randomSaltB64,
  wrapDek,
} from './lib/e2ee';
import {
  applyQueuedEventsToTimer,
  clearAllQueuedTimerEvents,
  flushTimerSync,
  listQueuedTimerEvents,
  queueTimerEvent,
} from './lib/offlineSync';
import type { JournalKeyBundle } from './types/detox';

function mockLocalStorage(): void {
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
}

function makeSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
}

describe('Extended testing (F6, F7, F8, F10)', () => {
  beforeEach(() => {
    mockLocalStorage();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cycles cleanly across all 6 tabs in App without crashing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 }),
    );
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Gaining Our Life Back' })).toBeInTheDocument();

    for (const [tabName, headingText] of [
      ['Patterns', 'Your numbers'],
      ['Journal', 'Milestones'],
      ['Coach', 'Coach'],
      ['Squad', 'Squad'],
      ['Settings', 'Settings'],
    ] as const) {
      const tabs = screen.getAllByRole('tab', { name: new RegExp(tabName, 'i') });
      fireEvent.click(tabs[0]);
      expect(await screen.findByRole('heading', { name: headingText })).toBeInTheDocument();
    }

    // Back to Today and open Daily check-in sheet directly.
    fireEvent.click(screen.getAllByRole('tab', { name: /Today/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /How are you today\?/i }));
    expect(await screen.findByRole('heading', { name: 'Daily check-in' })).toBeInTheDocument();
  });

  it('streams split SSE chunks in CoachView, shows crisis card, and manages memories', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/coach/conversations') && method === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/coach/memories') && method === 'GET') {
        return new Response(
          JSON.stringify([
            {
              id: 'mem-1',
              source_type: 'lap',
              source_id: null,
              text: 'Late night boredom triggers Instagram.',
              created_at: '2026-12-23T00:00:00Z',
            },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith('/coach/memories/mem-1') && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/coach/chat') && method === 'POST') {
        return new Response(
          makeSseStream([
            'event: del',
            'ta\ndata: {"text":"Try putting your ","conversation_id":"conv-1"}\n\n',
            'event: delta\ndata: {"text":"phone across the room.","conversation_id":"conv-1"}\n\n',
            'event: done\ndata: {"conversation_id":"conv-1","crisis_flagged":true}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const onToast = vi.fn();
    render(<CoachView isAuthenticated={true} onOpenAuth={() => undefined} onToast={onToast} />);

    expect(await screen.findByRole('button', { name: /Memories \(1\)/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Message coach/i), {
      target: { value: 'Help me tonight' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText(/Try putting your phone across the room\./i)).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/14416/);
    expect(fetchMock).toHaveBeenCalled();

    // Switch to Memories and delete the item.
    fireEvent.click(screen.getByRole('button', { name: /Memories \(1\)/i }));
    expect(await screen.findByText(/Late night boredom triggers Instagram\./i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.queryByText(/Late night boredom triggers Instagram\./i)).not.toBeInTheDocument();
    });
    expect(onToast).toHaveBeenCalledWith('Memory removed.');
  });

  it('encrypts check-in notes with F10 before upload (never sends plaintext) and decrypts in JournalView', async () => {
    const userId = 'user-e2ee-1';
    const day = '2026-12-23';
    const dek = await generateDek();
    const secretNote = 'Super private reflection about cravings';

    let capturedBody: Record<string, unknown> | null = null;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes(`/journal/${day}`) && init?.method === 'PUT') {
        capturedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: 'j-1',
            day,
            mood: 4,
            energy: 3,
            sleep_hours: 7.5,
            tags: ['rested'],
            note: null,
            note_ciphertext: capturedBody.note_ciphertext,
            sentiment: null,
            emotions: null,
            crisis_detected: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/journal')) {
        const cipher = await encryptNote(dek, userId, day, secretNote);
        return new Response(
          JSON.stringify([
            {
              id: 'j-1',
              day,
              mood: 4,
              energy: 3,
              sleep_hours: 7.5,
              tags: ['rested'],
              note: null,
              note_ciphertext: cipher,
              sentiment: null,
              emotions: null,
            },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith('/journal/insights')) {
        return new Response(
          JSON.stringify({
            total_entries: 16,
            insights: [
              {
                factor: 'sleep_hours',
                rho: 0.62,
                n: 16,
                summary: 'More sleep tends to go with longer laps (based on 16 days).',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const onSaved = vi.fn();
    const { unmount } = render(
      <CheckInSheet
        open={true}
        isAuthenticated={true}
        userId={userId}
        e2eeConfigured={true}
        e2eeDek={dek}
        onClose={() => undefined}
        onSaved={onSaved}
        onOpenAuth={() => undefined}
        onOpenE2ee={() => undefined}
        onToast={() => undefined}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Date/i), { target: { value: day } });
    fireEvent.change(screen.getByLabelText(/Private note/i), { target: { value: secretNote } });
    fireEvent.click(screen.getByRole('button', { name: 'Save check-in' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(capturedBody).not.toBeNull();
    expect(capturedBody!.note).toBeNull();
    expect(typeof capturedBody!.note_ciphertext).toBe('string');
    expect(String(capturedBody!.note_ciphertext)).not.toContain(secretNote);
    unmount();

    // Locked JournalView hides ciphertext and prompts unlock.
    const { rerender } = render(
      <JournalView
        laps={[]}
        longestOverallMs={0}
        isAuthenticated={true}
        userId={userId}
        e2eeConfigured={true}
        e2eeDek={null}
        journalRefreshTick={0}
        onDeleteLap={async () => undefined}
        onOpenCheckIn={() => undefined}
        onOpenAuth={() => undefined}
        onOpenE2ee={() => undefined}
        onToast={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Check-ins/i }));
    expect(await screen.findByText(/More sleep tends to go with longer laps/i)).toBeInTheDocument();
    expect(await screen.findByText(/Encrypted note — unlock journal to read/i)).toBeInTheDocument();
    expect(screen.queryByText(secretNote)).not.toBeInTheDocument();

    // Unlocked JournalView decrypts seamlessly.
    rerender(
      <JournalView
        laps={[]}
        longestOverallMs={0}
        isAuthenticated={true}
        userId={userId}
        e2eeConfigured={true}
        e2eeDek={dek}
        journalRefreshTick={1}
        onDeleteLap={async () => undefined}
        onOpenCheckIn={() => undefined}
        onOpenAuth={() => undefined}
        onOpenE2ee={() => undefined}
        onToast={() => undefined}
      />,
    );
    expect(await screen.findByText(secretNote)).toBeInTheDocument();
  });

  it('unlocks E2eeModal with fast test iterations, rejects wrong passphrase, and accepts recovery key', async () => {
    const userId = 'user-unlock-1';
    const saltB64 = randomSaltB64();
    const salt = decodeSalt(saltB64);
    const fastIterations = 1000;
    const dek = await generateDek();
    const kek = await deriveKek('correct-pass', salt, fastIterations);
    const recKek = await deriveKek('ABCD-EFGH-JKLM-NPQR-STUV', salt, fastIterations);
    const bundle: JournalKeyBundle = {
      wrapped_dek: await wrapDek(dek, kek),
      salt: saltB64,
      kdf: 'PBKDF2-SHA256',
      kdf_params: { iterations: fastIterations },
      recovery_wrapped_dek: await wrapDek(dek, recKek),
      check_blob: await createCheckBlob(dek, userId),
      rotated_at: null,
    };

    const onUnlocked = vi.fn();
    render(
      <E2eeModal
        open={true}
        userId={userId}
        existingBundle={bundle}
        onClose={() => undefined}
        onUnlocked={onUnlocked}
        onToast={() => undefined}
      />,
    );

    // Wrong passphrase rejected.
    fireEvent.change(screen.getByLabelText(/^Passphrase/i), { target: { value: 'wrong-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock journal' }));
    expect(await screen.findByText(/Passphrase is incorrect/i)).toBeInTheDocument();
    expect(onUnlocked).not.toHaveBeenCalled();

    // Recovery key succeeds.
    fireEvent.click(screen.getByRole('button', { name: 'Recovery key' }));
    fireEvent.change(screen.getByLabelText(/Recovery key/i), {
      target: { value: 'ABCD-EFGH-JKLM-NPQR-STUV' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock journal' }));
    await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(1));
  });

  it('keeps queued offline timer events intact on network failure and flushes cleanly on retry', async () => {
    const uid = 'u-retry-1';
    await clearAllQueuedTimerEvents(uid);
    await queueTimerEvent(uid, 'start', undefined, 1_700_000_000_000);
    await queueTimerEvent(uid, 'backdate', { start_time_ms: 1_699_999_000_000 }, 1_700_000_010_000);

    // First flush fails (offline / 503): queue must NOT be cleared.
    const fetchFail = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const failed = await flushTimerSync(uid, 3);
    expect(failed.pushed).toBe(0);
    expect(failed.pending).toBe(2);
    expect(await listQueuedTimerEvents(uid)).toHaveLength(2);
    fetchFail.mockRestore();

    // Second flush succeeds: clears queue and merges urges_defeated.
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          inserted_count: 2,
          skipped_duplicates: 0,
          timer: {
            is_running: true,
            current_lap_start_ms: 1_699_999_000_000,
            accumulated_ms: 0,
            streak_initial_start_ms: 1_699_999_000_000,
          },
          server_time_ms: 1_700_000_020_000,
        }),
        { status: 200 },
      ),
    );

    const ok = await flushTimerSync(uid, 3);
    expect(ok.pushed).toBe(2);
    expect(ok.pending).toBe(0);
    expect(ok.timer?.urges_defeated).toBe(3);
    expect(ok.timer?.current_lap_start_ms).toBe(1_699_999_000_000);
    expect(await listQueuedTimerEvents(uid)).toHaveLength(0);

    // Verify local folding matches backdate overriding start.
    const folded = applyQueuedEventsToTimer(createIdleTimer(), [
      { id: 'b', kind: 'backdate', at_ms: 200, payload: { start_time_ms: 50 } },
      { id: 'a', kind: 'start', at_ms: 100 },
    ]);
    expect(folded.current_lap_start_ms).toBe(50);
  });
});
