import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import App from './App';
import { api, getAccessToken, setAccessToken } from './api/client';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { BlockedAttemptsCard } from './components/BlockedAttemptsCard';
import { ScreenTimeCard } from './components/ScreenTimeCard';
import { computeUpcomingMilestones } from './lib/notifications';
import { hasCrisisKeywords } from './lib/crisisCheck';
import { createSseParser } from './lib/sse';

describe('LifeBack App', () => {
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
    setAccessToken(null);
  });

  it('renders idle detox timer without auto-starting', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 }),
    );
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Gaining Our Life Back' })).toBeInTheDocument();
    expect(screen.getByText('Ready to start')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start detox lap/i })).toBeInTheDocument();
  });

  it('restores session across new tabs via stored access token before calling refresh', async () => {
    setAccessToken('jwt-from-tab-1');
    expect(localStorage.getItem('lifeback_access_token_v1')).toBe('jwt-from-tab-1');
    expect(getAccessToken()).toBe('jwt-from-tab-1');

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'u-1',
          email: 'user@example.com',
          display_name: 'Meeran',
          avatar_url: null,
          plan: 'free',
          role: 'user',
          theme_mode: 'auto',
          created_at: new Date().toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const restored = await api.tryRestoreSession();
    expect(restored?.user.email).toBe('user@example.com');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/auth/me');
  });

  it('opens Settings tab and renders update banner when newer build exists', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 }),
    );
    render(<App />);
    const settingsTabs = await screen.findAllByRole('tab', { name: /Settings/i });
    fireEvent.click(settingsTabs[0]);
    expect(await screen.findByRole('heading', { level: 2, name: 'Settings' })).toBeInTheDocument();

    render(
      <AppUpdateBanner
        status={{
          state: 'update',
          currentVersionCode: 1,
          info: {
            latest_version_code: 2,
            min_supported_version_code: 1,
            download_url: 'https://github.com/MEERANSAHIB/gaining-our-life-back/releases/latest',
          },
        }}
      />,
    );
    expect(screen.getByText(/New app version available/i)).toBeInTheDocument();
  });

  it('renders ScreenTimeCard summary with baseline and per-app breakdown', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          range: '7d',
          total_ms: 5_400_000,
          avg_daily_ms: 2_700_000,
          baseline_daily_ms: 3_600_000,
          tracked_days: 2,
          per_app: [{ package: 'com.instagram.android', foreground_ms: 5_400_000, opens: 4 }],
          series: [
            { day: '2026-12-22', foreground_ms: 3_600_000, opens: 2 },
            { day: '2026-12-23', foreground_ms: 1_800_000, opens: 2 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    render(<ScreenTimeCard isAuthenticated={true} onOpenAuth={() => undefined} />);
    expect(await screen.findByText('Instagram')).toBeInTheDocument();
    expect(screen.getByText(/1h\/day/)).toBeInTheDocument();
    expect(screen.getByText(/45m\/day/)).toBeInTheDocument();
  });

  it('renders BlockedAttemptsCard hold rate from blocker urge events', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: '1',
            at_ms: 1700000000000,
            source: 'blocker',
            outcome: 'defeated',
            package: 'com.instagram.android',
            client_event_id: null,
          },
          {
            id: '2',
            at_ms: 1700000100000,
            source: 'blocker',
            outcome: 'defeated',
            package: 'com.instagram.android',
            client_event_id: null,
          },
          {
            id: '3',
            at_ms: 1700000200000,
            source: 'blocker',
            outcome: 'gave_in',
            package: 'com.instagram.android',
            client_event_id: null,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    render(<BlockedAttemptsCard isAuthenticated={true} />);
    expect(await screen.findByText('67%')).toBeInTheDocument();
    expect(screen.getByText(/2 held \/ 1 opened/)).toBeInTheDocument();
  });

  it('computes next 3 upcoming milestone notifications from lapStartMs', () => {
    const start = 1_000_000;
    const after30h = start + 30 * 3_600_000;
    const upcoming = computeUpcomingMilestones(start, true, after30h, 3);
    expect(upcoming.map((m) => m.id)).toEqual(['m2', 'm3', 'm4']);
    expect(computeUpcomingMilestones(start, false, after30h)).toEqual([]);
  });

  it('opens Squad tab cleanly for signed-out guests', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 }),
    );
    render(<App />);
    const squadTabs = await screen.findAllByRole('tab', { name: /Squad/i });
    fireEvent.click(squadTabs[0]);
    expect(await screen.findByRole('heading', { level: 2, name: 'Squad' })).toBeInTheDocument();
  });

  it('detects crisis keywords offline and parses split SSE chunks', () => {
    expect(hasCrisisKeywords('I feel like I want to end my life')).toBe(true);
    expect(hasCrisisKeywords('Great day staying off Instagram')).toBe(false);

    const events: { event: string; data: string }[] = [];
    const feed = createSseParser((ev) => events.push(ev));
    feed('event: del');
    feed('ta\ndata: {"text":"hi"}\n\n');
    feed('event: done\ndata: {"ok":true}\n\n');
    expect(events).toEqual([
      { event: 'delta', data: '{"text":"hi"}' },
      { event: 'done', data: '{"ok":true}' },
    ]);
  });
});
