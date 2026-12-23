import { App as CapApp } from '@capacitor/app';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, onColdStartChange, setAccessToken, warmUpBackend } from './api/client';
import { AnalyticsView } from './components/AnalyticsView';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { AuthModal } from './components/AuthModal';
import { BackupModal } from './components/BackupModal';
import { CheckInSheet } from './components/CheckInSheet';
import { CoachView } from './components/CoachView';
import { E2eeModal } from './components/E2eeModal';
import { JournalView } from './components/JournalView';
import { LapAdjustSection } from './components/LapAdjustSection';
import { RelapseModal } from './components/RelapseModal';
import { SettingsView } from './components/SettingsView';
import { SquadView } from './components/SquadView';
import { UrgeSurferModal } from './components/UrgeSurferModal';
import {
  createIdleTimer,
  formatDateTimeReadable,
  formatDurationCompact,
  getClockDayPart,
  getElapsedMs,
  getSampleLaps,
} from './lib/constants';
import { checkAppVersion, type VersionCheckStatus } from './lib/native/appVersion';
import { refreshLapNotification } from './lib/native/lapNotification';
import { drainNativeOutbox } from './lib/native/nativeOutbox';
import { onNativeAction, syncNativeState } from './lib/native/nativeState';
import { evaluateRelapseNow, fetchNativeDailyTotals, screenTimeAvailable } from './lib/native/screenTime';
import { onNativeGoogleReturn } from './lib/nativeAuth';
import { onWidgetAction } from './lib/nativeWidget';
import {
  applyQueuedEventsToTimer,
  clearAllQueuedTimerEvents,
  flushTimerSync,
  listQueuedTimerEvents,
  queueTimerEvent,
} from './lib/offlineSync';
import type {
  ActiveTab,
  CreateLapInput,
  JournalEntry,
  JournalKeyBundle,
  LapRecord,
  RelapsePrefill,
  ThemeMode,
  TimerState,
  UsageSummary,
  UserProfile,
  UserSettings,
  UserSettingsPatch,
} from './types/detox';

const THEME_LABELS: Record<ThemeMode, string> = {
  auto: 'Follows the hour',
  day: 'Always day',
  night: 'Always night',
};
const THEME_ORDER: ThemeMode[] = ['auto', 'day', 'night'];

function userCacheKey(userId: string): string {
  return `lifeback_cache_v2_${userId}`;
}

function readUserCache(userId: string): { timer?: TimerState; laps?: LapRecord[] } {
  try {
    const raw = localStorage.getItem(userCacheKey(userId));
    return raw ? (JSON.parse(raw) as { timer?: TimerState; laps?: LapRecord[] }) : {};
  } catch {
    return {};
  }
}

function writeUserCache(userId: string, timer: TimerState, laps: LapRecord[]): void {
  try {
    localStorage.setItem(userCacheKey(userId), JSON.stringify({ timer, laps }));
  } catch {
    // ignore storage quota / private browsing errors
  }
}

function clearUserCache(userId: string): void {
  try {
    localStorage.removeItem(userCacheKey(userId));
  } catch {
    // ignore
  }
}

export function App(): React.ReactElement {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [timer, setTimer] = useState<TimerState>(createIdleTimer);
  const [laps, setLaps] = useState<LapRecord[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [versionStatus, setVersionStatus] = useState<VersionCheckStatus>({ state: 'ok' });
  const [activeTab, setActiveTab] = useState<ActiveTab>('stopwatch');
  const [themeMode, setThemeMode] = useState<ThemeMode>('auto');
  const [syncStatus, setSyncStatus] = useState<'local' | 'syncing' | 'synced' | 'offline'>('local');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [wakingServer, setWakingServer] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(Date.now());

  const [e2eeBundle, setE2eeBundle] = useState<JournalKeyBundle | null>(null);
  const [e2eeDek, setE2eeDek] = useState<CryptoKey | null>(null);
  const [e2eeModalOpen, setE2eeModalOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInTarget, setCheckInTarget] = useState<JournalEntry | null>(null);
  const [checkInDecryptedNote, setCheckInDecryptedNote] = useState<string | null>(null);
  const [journalRefreshTick, setJournalRefreshTick] = useState(0);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [relapseModalOpen, setRelapseModalOpen] = useState(false);
  const [relapsePrefill, setRelapsePrefill] = useState<RelapsePrefill | null>(null);
  const [urgeModalOpen, setUrgeModalOpen] = useState(false);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [backdateOpen, setBackdateOpen] = useState(false);
  const [backdateValue, setBackdateValue] = useState('');
  const [resetConfirmPending, setResetConfirmPending] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  const applyTheme = useCallback((mode: ThemeMode) => {
    const clock = getClockDayPart();
    const daypart =
      mode === 'night'
        ? 'night'
        : mode === 'day'
          ? clock === 'morning' || clock === 'afternoon'
            ? clock
            : 'afternoon'
          : clock;
    document.documentElement.setAttribute('data-daypart', daypart);
    document.documentElement.setAttribute('data-theme-mode', mode);
  }, []);

  useEffect(() => {
    applyTheme(themeMode);
    const id = window.setInterval(() => applyTheme(themeMode), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [themeMode, applyTheme]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => onColdStartChange(setWakingServer), []);

  const loadAccountData = useCallback(async (profile: UserProfile) => {
    const cached = readUserCache(profile.id);
    const queued = await listQueuedTimerEvents(profile.id);
    setPendingSyncCount(queued.length);
    if (cached.timer) {
      setTimer(applyQueuedEventsToTimer(cached.timer, queued));
    }
    if (cached.laps) setLaps(cached.laps);

    setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'syncing');
    try {
      if (queued.length > 0) {
        const flushed = await flushTimerSync(profile.id, cached.timer?.urges_defeated ?? 0);
        setPendingSyncCount(flushed.pending);
      }
      const [remoteTimer, remoteLaps, remoteUsage, remoteSettings, remoteKey] = await Promise.all([
        api.getTimer(),
        api.listLaps(),
        api.getUsageMe().catch(() => null),
        api.getSettings().catch(() => null),
        api.getJournalKey().catch(() => null),
      ]);
      const remainingQueue = await listQueuedTimerEvents(profile.id);
      setPendingSyncCount(remainingQueue.length);
      const effectiveTimer = applyQueuedEventsToTimer(remoteTimer, remainingQueue);
      setTimer(effectiveTimer);
      setLaps(remoteLaps);
      setUsage(remoteUsage);
      setE2eeBundle(remoteKey);
      if (remoteSettings) {
        setUserSettings(remoteSettings);
        const browserTz =
          typeof Intl !== 'undefined'
            ? Intl.DateTimeFormat().resolvedOptions().timeZone
            : '';
        if (browserTz && browserTz !== remoteSettings.timezone) {
          void api
            .updateSettings({ timezone: browserTz })
            .then((updated) => setUserSettings(updated))
            .catch(() => undefined);
        }
      }
      void drainNativeOutbox().catch(() => undefined);
      if (screenTimeAvailable()) {
        void (async () => {
          const days = await fetchNativeDailyTotals();
          if (days.length > 0) {
            await api.putScreenTimeDaily(days.slice(0, 500)).catch(() => undefined);
          }
          await evaluateRelapseNow();
        })();
      }
      writeUserCache(profile.id, effectiveTimer, remoteLaps);
      setSyncStatus(remainingQueue.length > 0 ? 'offline' : 'synced');
    } catch {
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'local');
    }
  }, []);

  useEffect(() => {
    void warmUpBackend();
    void checkAppVersion().then(setVersionStatus);
    void (async () => {
      const restored = await api.tryRestoreSession();
      if (restored) {
        setUser(restored.user);
        setThemeMode(restored.user.theme_mode);
        await loadAccountData(restored.user);
      }
    })();
  }, [loadAccountData]);

  useEffect(() => {
    const handleOnline = (): void => {
      setIsOnline(true);
      if (!user) return;
      void (async () => {
        const res = await flushTimerSync(user.id, timer.urges_defeated);
        setPendingSyncCount(res.pending);
        if (res.timer) {
          setTimer(res.timer);
          writeUserCache(user.id, res.timer, laps);
          setSyncStatus('synced');
          showToast(`Synced ${res.pushed} offline timer change${res.pushed === 1 ? '' : 's'}.`);
        }
      })();
    };
    const handleOffline = (): void => {
      setIsOnline(false);
      if (user) setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [user, timer.urges_defeated, laps, showToast]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive && !cancelled) {
        void drainNativeOutbox().catch(() => undefined);
        void flushTimerSync(user.id, timer.urges_defeated).then((res) => {
          if (cancelled) return;
          setPendingSyncCount(res.pending);
          if (res.timer) {
            setTimer(res.timer);
            setSyncStatus('synced');
          }
        });
      }
    });
    return () => {
      cancelled = true;
      void sub.then((h) => h.remove()).catch(() => undefined);
    };
  }, [user, timer.urges_defeated]);

  const elapsedMs = getElapsedMs(timer, nowMs);
  const totalSeconds = Math.floor(elapsedMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const maxPastLapMs = laps.reduce((m, l) => Math.max(m, Number(l.duration_ms) || 0), 0);
  const longestOverallMs = Math.max(maxPastLapMs, elapsedMs);
  const pbLabel =
    maxPastLapMs <= 0
      ? `${Math.min(100, (elapsedMs / (24 * 3600000)) * 100).toFixed(1)}% of the 24-hour milestone`
      : elapsedMs >= maxPastLapMs
        ? `New personal best (${formatDurationCompact(elapsedMs)})`
        : `${Math.min(100, (elapsedMs / maxPastLapMs) * 100).toFixed(1)}% of your best (${formatDurationCompact(maxPastLapMs)})`;
  const pbPct =
    maxPastLapMs <= 0
      ? Math.min(100, (elapsedMs / (24 * 3600000)) * 100)
      : Math.min(100, (elapsedMs / maxPastLapMs) * 100);

  // Android native store + widget + lock-screen timer + Focus Guard: mirror lap state and prefs.
  const lastNextTimePlan = laps[0]?.next_time_plan || '';
  useEffect(() => {
    syncNativeState(timer, maxPastLapMs, userSettings, lastNextTimePlan);
    void refreshLapNotification(Boolean(userSettings?.lock_screen_timer));
  }, [timer, maxPastLapMs, userSettings, lastNextTimePlan]);

  useEffect(() => {
    const offLegacy = onWidgetAction(() => setUrgeModalOpen(true));
    const offNative = onNativeAction((event) => {
      if (event.action === 'urge') {
        setUrgeModalOpen(true);
      } else if (event.action === 'relapse_check') {
        setRelapsePrefill({
          platform: event.package,
          relapsedAtMs: event.relapsedAtMs,
          source: 'detected',
        });
        setRelapseModalOpen(true);
      }
    });
    return () => {
      offLegacy();
      offNative();
    };
  }, []);

  const handleCycleTheme = async (): Promise<void> => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(themeMode) + 1) % THEME_ORDER.length];
    setThemeMode(next);
    if (user) {
      await api.updateProfile({ theme_mode: next }).catch(() => undefined);
    }
  };

  const handleLogin = async (email: string, password: string): Promise<void> => {
    const res = await api.login(email, password);
    setUser(res.user);
    setThemeMode(res.user.theme_mode);
    await loadAccountData(res.user);
    showToast(`Signed in as ${res.user.display_name}`);
  };

  // Google sign-in that didn't complete: the backend redirects to /?auth_error=<reason> (website)
  // or deep-links back with error=<reason> (Android app).
  const googleErrorMessage = (reason: string): string =>
    reason === 'google_cancelled'
      ? 'Google sign-in was cancelled.'
      : 'Google sign-in didn’t complete. Please try again.';

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reason = params.get('auth_error');
    if (!reason) return;
    showToast(googleErrorMessage(reason));
    params.delete('auth_error');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () =>
      onNativeGoogleReturn((result) => {
        if (result.kind === 'error') {
          showToast(googleErrorMessage(result.reason));
          return;
        }
        void (async () => {
          try {
            const res = await api.googleAppExchange(result.code, result.verifier);
            setUser(res.user);
            setThemeMode(res.user.theme_mode);
            await loadAccountData(res.user);
            showToast(`Signed in as ${res.user.display_name}`);
          } catch (err) {
            showToast(err instanceof ApiError ? err.message : googleErrorMessage('google'));
          }
        })();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadAccountData],
  );

  const handleRegister = async (email: string, password: string, displayName: string): Promise<void> => {
    const res = await api.register(email, password, displayName);
    setUser(res.user);
    setThemeMode(res.user.theme_mode);
    await loadAccountData(res.user);
    showToast(`Welcome, ${res.user.display_name}`);
  };

  const handleLogout = async (): Promise<void> => {
    if (user) {
      clearUserCache(user.id);
      await clearAllQueuedTimerEvents(user.id);
    }
    await api.logout().catch(() => undefined);
    setAccessToken(null);
    setUser(null);
    setTimer(createIdleTimer());
    setLaps([]);
    setUsage(null);
    setUserSettings(null);
    setE2eeBundle(null);
    setE2eeDek(null);
    setPendingSyncCount(0);
    setSyncStatus('local');
    showToast('Signed out.');
  };

  const handleSaveSettings = async (patch: UserSettingsPatch): Promise<void> => {
    if (!user) return;
    setSettingsSaving(true);
    try {
      const updated = await api.updateSettings(patch);
      setUserSettings(updated);
      showToast('Settings saved.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not save settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const handleStartLap = async (): Promise<void> => {
    const now = Date.now();
    const optimistic: TimerState = {
      ...timer,
      is_running: true,
      current_lap_start_ms: now,
      streak_initial_start_ms: timer.accumulated_ms === 0 ? now : timer.streak_initial_start_ms,
    };
    setTimer(optimistic);
    showToast('Lap started. The timer is running.');
    if (user) {
      writeUserCache(user.id, optimistic, laps);
      await queueTimerEvent(user.id, 'start', undefined, now);
      const res = await flushTimerSync(user.id, optimistic.urges_defeated);
      setPendingSyncCount(res.pending);
      if (res.timer) {
        setTimer(res.timer);
        writeUserCache(user.id, res.timer, laps);
        setSyncStatus('synced');
      } else {
        setSyncStatus('offline');
      }
    }
  };

  const handleDiscardReset = async (): Promise<void> => {
    if (!resetConfirmPending) {
      setResetConfirmPending(true);
      window.setTimeout(() => setResetConfirmPending(false), 3500);
      return;
    }
    setResetConfirmPending(false);
    const now = Date.now();
    const optimistic: TimerState = {
      ...timer,
      is_running: true,
      current_lap_start_ms: now,
      accumulated_ms: 0,
      streak_initial_start_ms: now,
    };
    setTimer(optimistic);
    setBackdateOpen(false);
    showToast('Lap discarded. Fresh lap started at 00:00:00.');
    if (user) {
      writeUserCache(user.id, optimistic, laps);
      await queueTimerEvent(user.id, 'reset', undefined, now);
      const res = await flushTimerSync(user.id, optimistic.urges_defeated);
      setPendingSyncCount(res.pending);
      if (res.timer) {
        setTimer(res.timer);
        writeUserCache(user.id, res.timer, laps);
        setSyncStatus('synced');
      } else {
        setSyncStatus('offline');
      }
    }
  };

  const handleApplyBackdate = async (): Promise<void> => {
    if (!backdateValue) {
      showToast('Please pick a valid start date and time');
      return;
    }
    const chosenMs = new Date(backdateValue).getTime();
    if (Number.isNaN(chosenMs) || chosenMs > Date.now()) {
      showToast('Start time must be in the past');
      return;
    }
    const optimistic: TimerState = {
      ...timer,
      is_running: true,
      current_lap_start_ms: chosenMs,
      accumulated_ms: 0,
      streak_initial_start_ms: chosenMs,
    };
    setTimer(optimistic);
    setBackdateOpen(false);
    showToast('Start time updated');
    if (user) {
      writeUserCache(user.id, optimistic, laps);
      await queueTimerEvent(user.id, 'backdate', { start_time_ms: chosenMs }, Date.now());
      const res = await flushTimerSync(user.id, optimistic.urges_defeated);
      setPendingSyncCount(res.pending);
      if (res.timer) {
        setTimer(res.timer);
        writeUserCache(user.id, res.timer, laps);
        setSyncStatus('synced');
      } else {
        setSyncStatus('offline');
      }
    }
  };

  const handleLogRelapse = async (payload: CreateLapInput): Promise<void> => {
    if (user) {
      const res = await api.createLap(payload);
      const nextLaps = [res.lap, ...laps];
      setLaps(nextLaps);
      setTimer(res.timer);
      writeUserCache(user.id, res.timer, nextLaps);
    } else {
      const now = Date.now();
      const localLap: LapRecord = {
        id: `local-${now}`,
        duration_ms: payload.duration_ms,
        hours_avoided: Number((payload.duration_ms / 3600000).toFixed(2)),
        started_at_ms: payload.started_at_ms,
        relapsed_at_ms: payload.relapsed_at_ms,
        time_of_day_bucket: payload.time_of_day_bucket,
        platform: payload.platform,
        triggers: payload.triggers,
        what_happened_before: payload.what_happened_before,
        feeling_before: payload.feeling_before,
        feeling_before_note: payload.feeling_before_note,
        feeling_after: payload.feeling_after,
        feeling_after_note: payload.feeling_after_note,
        relapse_duration: payload.relapse_duration,
        next_time_plan: payload.next_time_plan,
      };
      setLaps((prev) => [localLap, ...prev]);
      setTimer((prev) => ({
        ...prev,
        is_running: payload.auto_restart_next_lap,
        current_lap_start_ms: payload.auto_restart_next_lap ? now : null,
        accumulated_ms: 0,
        streak_initial_start_ms: payload.auto_restart_next_lap ? now : null,
      }));
    }
    showToast(`Lap saved: ${formatDurationCompact(payload.duration_ms)} clean.`);
  };

  const handleUrgeDefeated = async (): Promise<void> => {
    setUrgeModalOpen(false);
    const nextCount = (timer.urges_defeated || 0) + 1;
    setTimer((prev) => ({ ...prev, urges_defeated: nextCount }));
    showToast(`Urge surfed. That is ${nextCount} so far.`);
    if (user) {
      const eventId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : undefined;
      const updated = await api.markUrgeDefeated({
        source: 'manual',
        at_ms: Date.now(),
        ...(eventId ? { client_event_id: eventId } : {}),
      });
      setTimer(updated);
      writeUserCache(user.id, updated, laps);
    }
  };

  const handleDeleteLap = async (lapId: string): Promise<void> => {
    const nextLaps = laps.filter((l) => l.id !== lapId);
    setLaps(nextLaps);
    if (user && !lapId.startsWith('local-')) {
      await api.deleteLap(lapId);
      writeUserCache(user.id, timer, nextLaps);
    }
    showToast('Deleted lap entry');
  };

  const handleLoadDemo = async (): Promise<void> => {
    if (user) {
      const res = await api.loadDemoLaps();
      const updated = await api.listLaps();
      setLaps(updated);
      writeUserCache(user.id, timer, updated);
      showToast(`Added ${res.imported_count} sample laps`);
    } else {
      const sample = getSampleLaps();
      setLaps((prev) => [...sample, ...prev]);
      showToast('Added 3 sample laps');
    }
  };

  const handleImportJson = async (body: Record<string, unknown>): Promise<void> => {
    if (user) {
      const res = await api.importLaps(body);
      const [remoteTimer, remoteLaps] = await Promise.all([api.getTimer(), api.listLaps()]);
      setTimer(remoteTimer);
      setLaps(remoteLaps);
      writeUserCache(user.id, remoteTimer, remoteLaps);
      showToast(`Imported ${res.imported_count} new lap(s)`);
    } else {
      showToast('Sign in first to restore your JSON backup to your cloud account.');
      setAuthModalOpen(true);
    }
  };

  const handleResetAll = async (): Promise<void> => {
    const idle = createIdleTimer();
    setTimer(idle);
    setLaps([]);
    setE2eeBundle(null);
    setE2eeDek(null);
    setPendingSyncCount(0);
    if (user) {
      const remoteIdle = await api.resetAllData();
      setTimer(remoteIdle);
      clearUserCache(user.id);
      await clearAllQueuedTimerEvents(user.id);
    }
    showToast('All data reset to a clean slate.');
  };

  const cloudLabel = user
    ? !isOnline || syncStatus === 'offline'
      ? pendingSyncCount > 0
        ? `Offline · ${pendingSyncCount} pending`
        : 'Offline (local)'
      : syncStatus === 'syncing'
        ? 'Syncing...'
        : syncStatus === 'synced'
          ? 'Synced (Neon)'
          : 'Cached locally'
    : 'Guest / Local mode';

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 bg-ground/90 backdrop-blur-md border-b border-line">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <svg className="shrink-0" width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
              <circle cx="16" cy="16" r="16" fill="rgb(var(--c-lamp))" />
              <rect x="0" y="19" width="32" height="13" fill="rgb(var(--c-ground))" />
              <rect x="0" y="19" width="32" height="2" fill="rgb(var(--c-ground))" />
            </svg>
            <h1 className="title !text-[1.35rem] sm:!text-[1.6rem] truncate">Gaining Our Life Back</h1>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden md:inline-flex items-center gap-2 px-3 min-h-[40px] rounded-full border border-line text-sm text-mute">
              <span className={`dot ${syncStatus === 'synced' ? 'bg-lamp' : syncStatus === 'syncing' ? 'bg-faint dot-live' : 'bg-mute'}`} />
              <span>{cloudLabel}</span>
            </div>

            {user ? (
              <div className="hidden sm:flex items-center gap-2 pl-2 pr-1.5 py-1 rounded-full border border-line">
                <div className="w-7 h-7 rounded-full bg-lamp text-lamp-ink flex items-center justify-center text-xs font-bold">
                  {user.display_name.charAt(0).toUpperCase()}
                </div>
                <div className="flex flex-col leading-tight max-w-[140px]">
                  <span className="text-xs font-semibold text-ink truncate">{user.display_name}</span>
                  <span className="text-[11px] text-mute truncate">{user.email}</span>
                </div>
                <button type="button" onClick={handleLogout} className="btn btn-quiet btn-sm !min-h-[32px] !px-3 !text-xs">
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="hidden sm:inline-flex btn btn-quiet btn-sm"
              >
                Sign in
              </button>
            )}

            <button
              type="button"
              onClick={() => setBackupModalOpen(true)}
              className="hidden sm:inline-flex icon-btn"
              title="Backup and export"
              aria-label="Backup and export"
            >
              <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleCycleTheme}
              className="hidden sm:inline-flex icon-btn"
              title={`Theme: ${THEME_LABELS[themeMode]}`}
              aria-label="Change theme"
            >
              <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 3a9 9 0 010 18z" fill="currentColor" />
              </svg>
            </button>

            <div className="relative sm:hidden">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="icon-btn"
                aria-label="Menu"
              >
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="5.5" r="1.7" />
                  <circle cx="12" cy="12" r="1.7" />
                  <circle cx="12" cy="18.5" r="1.7" />
                </svg>
              </button>
              {mobileMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-64 bg-raised border border-line rounded-2xl shadow-2xl py-2 z-50">
                  <div className="px-4 py-2 border-b border-line text-xs text-mute">{cloudLabel}</div>
                  {user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void handleLogout();
                      }}
                      className="w-full px-4 min-h-[48px] text-sm text-ink text-left hover:bg-surface"
                    >
                      Sign out ({user.display_name})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setAuthModalOpen(true);
                      }}
                      className="w-full px-4 min-h-[48px] text-sm text-ink text-left hover:bg-surface"
                    >
                      Sign in / Register
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setBackupModalOpen(true);
                    }}
                    className="w-full px-4 min-h-[48px] text-sm text-ink text-left hover:bg-surface"
                  >
                    Backup and export
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleCycleTheme();
                    }}
                    className="w-full flex items-center justify-between px-4 min-h-[48px] text-sm text-ink text-left hover:bg-surface"
                  >
                    <span>Theme</span>
                    <span className="text-mute text-xs">{THEME_LABELS[themeMode]}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="relative flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-8 pb-28 md:pb-12">
        <AppUpdateBanner status={versionStatus} />

        {wakingServer && (
          <div className="mb-6 border-l-4 border-lamp bg-surface rounded-r-2xl p-4 text-sm text-mute" role="status">
            <strong className="text-ink">Waking free backend server...</strong> First request after idle on Render Free takes ~30–60s; your timer keeps running locally.
          </div>
        )}

        {toast && (
          <div className="fixed left-4 right-4 bottom-24 md:left-auto md:right-6 md:bottom-6 z-50 md:max-w-sm" role="status" aria-live="polite">
            <div className="bg-ink text-ground rounded-2xl px-4 py-3 shadow-2xl flex items-center gap-3">
              <span className="dot bg-lamp shrink-0" />
              <div className="text-sm font-medium">{toast}</div>
            </div>
          </div>
        )}

        <div className="hidden md:flex items-end justify-between border-b border-line mb-8" role="tablist">
          <div className="flex gap-8">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'stopwatch'}
              onClick={() => setActiveTab('stopwatch')}
              className={`tab ${activeTab === 'stopwatch' ? 'is-active' : ''}`}
            >
              Today
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              onClick={() => setActiveTab('analytics')}
              className={`tab ${activeTab === 'analytics' ? 'is-active' : ''}`}
            >
              Patterns
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'journal'}
              onClick={() => setActiveTab('journal')}
              className={`tab ${activeTab === 'journal' ? 'is-active' : ''}`}
            >
              Journal
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'coach'}
              onClick={() => setActiveTab('coach')}
              className={`tab ${activeTab === 'coach' ? 'is-active' : ''}`}
            >
              Coach
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'squad'}
              onClick={() => setActiveTab('squad')}
              className={`tab ${activeTab === 'squad' ? 'is-active' : ''}`}
            >
              Squad
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'settings'}
              onClick={() => setActiveTab('settings')}
              className={`tab inline-flex items-center gap-1.5 ${activeTab === 'settings' ? 'is-active' : ''}`}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              <span>Settings</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setUrgeModalOpen(true)}
            className="link-btn !text-tide-text hover:!text-tide-text mb-2 inline-flex items-center gap-2 font-semibold"
          >
            <span className="dot bg-tide dot-live" />
            <span>Urge to scroll? Start the 90-second wave</span>
          </button>
        </div>

        {activeTab === 'stopwatch' && (
          <section className="hero lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-14 lg:items-end py-2 sm:py-6">
            <div className="hero-disc" aria-hidden="true" />
            <div>
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1">
                <span className={`status ${timer.is_running ? 'status-live' : 'status-idle'}`}>
                  <span className={`dot ${timer.is_running ? 'dot-live' : ''}`} />
                  <span>
                    {timer.is_running
                      ? 'Streak running'
                      : elapsedMs > 0
                        ? 'Ready to resume'
                        : 'Ready to start'}
                  </span>
                </span>
                <span className="text-mute text-sm font-medium">Lap {laps.length + 1}</span>
                <span className="text-tide-text text-sm font-medium">
                  {timer.urges_defeated || 0} {timer.urges_defeated === 1 ? 'urge' : 'urges'} surfed
                </span>
              </div>

              <h2 className="sr-only">Time since your last slip</h2>
              <div className="mt-5 sm:mt-7 select-all" aria-live="off">
                <div className="numeral hero-days text-ink flex items-baseline flex-wrap">
                  <span>{days}</span>
                  <span className="unit">d</span>
                  <span>{hours}</span>
                  <span className="unit">h</span>
                </div>
                <div className="numeral hero-clock text-lamp-text mt-2 sm:mt-3 flex items-baseline">
                  <span>{String(minutes).padStart(2, '0')}</span>
                  <span className="unit">m</span>
                  <span>{String(seconds).padStart(2, '0')}</span>
                  <span className="unit">s</span>
                </div>
              </div>

              <p className="mt-5 text-mute text-[0.95rem]">
                <span className="text-ink font-semibold tabular-nums">
                  {(elapsedMs / 3600000).toFixed(2)} hrs
                </span>{' '}
                banked this lap
              </p>
              <p className="text-faint text-sm mt-0.5">
                {timer.streak_initial_start_ms
                  ? `Streak started ${formatDateTimeReadable(timer.streak_initial_start_ms)}`
                  : 'Streak not started yet'}
              </p>
            </div>

            <div className="mt-9 lg:mt-0">
              <div>
                <div className="flex items-baseline justify-between gap-4 text-sm">
                  <span className="text-mute">Against your best lap</span>
                  <span className="text-ink font-semibold tabular-nums text-right">{pbLabel}</span>
                </div>
                <div className="meter mt-2.5" role="presentation">
                  <div style={{ width: `${pbPct.toFixed(1)}%` }} />
                </div>
              </div>

              <div className="mt-7 flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => setUrgeModalOpen(true)}
                  className="btn btn-tide w-full justify-between text-left !px-5"
                >
                  <span className="flex flex-col leading-tight">
                    <span>Urge to scroll?</span>
                    <span className="text-[0.82rem] font-medium opacity-85">Ride the 90-second wave</span>
                  </span>
                  <svg className="w-6 h-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M2 12c2.5-4 5-4 7.5 0s5 4 7.5 0 3-3 5-2" />
                    <path d="M2 18c2.5-4 5-4 7.5 0s5 4 7.5 0 3-3 5-2" opacity=".5" />
                  </svg>
                </button>

                {!timer.is_running ? (
                  <button type="button" onClick={handleStartLap} className="btn btn-lamp w-full">
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                      <path d="M6.3 4.4a1 1 0 011.5-.86l8 5.6a1 1 0 010 1.72l-8 5.6a1 1 0 01-1.5-.86V4.4z" />
                    </svg>
                    <span>{elapsedMs > 0 ? 'Resume detox lap' : 'Start detox lap'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRelapseModalOpen(true)}
                    className="btn btn-slip w-full"
                  >
                    I slipped. Save this lap and reflect
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setCheckInTarget(null);
                    setCheckInDecryptedNote(null);
                    setCheckInOpen(true);
                  }}
                  className="btn btn-quiet btn-sm w-full"
                >
                  How are you today? Daily check-in
                </button>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            timer={timer}
            laps={laps}
            currentElapsedMs={elapsedMs}
            isAuthenticated={Boolean(user)}
            usage={usage}
            onRefreshUsage={async () => {
              if (user) setUsage(await api.getUsageMe().catch(() => usage));
            }}
            onLoadDemo={handleLoadDemo}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}
        {activeTab === 'analytics' && (
          <LapAdjustSection
            open={backdateOpen}
            onToggle={() => setBackdateOpen((v) => !v)}
            startValue={backdateValue}
            onStartValueChange={setBackdateValue}
            onApplyStart={handleApplyBackdate}
            resetConfirmPending={resetConfirmPending}
            onDiscardReset={handleDiscardReset}
          />
        )}

        {activeTab === 'journal' && (
          <JournalView
            laps={laps}
            longestOverallMs={longestOverallMs}
            isAuthenticated={Boolean(user)}
            userId={user?.id ?? null}
            e2eeConfigured={Boolean(e2eeBundle)}
            e2eeDek={e2eeDek}
            journalRefreshTick={journalRefreshTick}
            onDeleteLap={handleDeleteLap}
            onOpenCheckIn={(entry, decrypted) => {
              setCheckInTarget(entry ?? null);
              setCheckInDecryptedNote(decrypted ?? null);
              setCheckInOpen(true);
            }}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenE2ee={() => setE2eeModalOpen(true)}
            onToast={showToast}
          />
        )}

        {activeTab === 'coach' && (
          <CoachView
            isAuthenticated={Boolean(user)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}

        {activeTab === 'squad' && (
          <SquadView
            isAuthenticated={Boolean(user)}
            currentUserId={user?.id ?? null}
            nowMs={nowMs}
            onOpenAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            isAuthenticated={Boolean(user)}
            settings={userSettings}
            themeMode={themeMode}
            saving={settingsSaving}
            e2eeConfigured={Boolean(e2eeBundle)}
            e2eeUnlocked={Boolean(e2eeDek)}
            onSaveSettings={handleSaveSettings}
            onCycleTheme={handleCycleTheme}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOpenBackup={() => setBackupModalOpen(true)}
            onOpenE2ee={() => setE2eeModalOpen(true)}
            onLockE2ee={() => {
              setE2eeDek(null);
              showToast('Journal locked.');
            }}
          />
        )}
      </main>

      <footer className="hidden sm:block border-t border-line py-6">
        <div className="max-w-6xl mx-auto px-6 flex items-center justify-between gap-3 text-sm text-faint">
          <div>
            <span className="text-mute font-medium">Gaining Our Life Back</span>, screen recovery one lap at a time
          </div>
          <div>Sync {user ? user.id.slice(0, 8) : 'Local Preview'}</div>
        </div>
      </footer>

      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-ground/95 backdrop-blur-lg border-t border-line pb-safe" aria-label="Sections">
        <div className="grid grid-cols-6 h-16 max-w-lg mx-auto px-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('stopwatch')}
            className={`navbtn ${activeTab === 'stopwatch' ? 'is-active' : ''}`}
          >
            <span>Today</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`navbtn ${activeTab === 'analytics' ? 'is-active' : ''}`}
          >
            <span>Patterns</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('journal')}
            className={`navbtn ${activeTab === 'journal' ? 'is-active' : ''}`}
          >
            <span>Journal</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('coach')}
            className={`navbtn ${activeTab === 'coach' ? 'is-active' : ''}`}
          >
            <span>Coach</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('squad')}
            className={`navbtn ${activeTab === 'squad' ? 'is-active' : ''}`}
          >
            <span>Squad</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`navbtn ${activeTab === 'settings' ? 'is-active' : ''}`}
          >
            <span>Settings</span>
          </button>
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
      />

      <RelapseModal
        open={relapseModalOpen}
        capturedMs={elapsedMs}
        streakInitialStartMs={timer.streak_initial_start_ms}
        nextLapNumber={laps.length + 2}
        prefill={relapsePrefill}
        onClose={() => {
          setRelapseModalOpen(false);
          setRelapsePrefill(null);
        }}
        onSubmit={handleLogRelapse}
        onError={showToast}
      />

      <UrgeSurferModal
        open={urgeModalOpen}
        laps={laps}
        isAuthenticated={Boolean(user)}
        onClose={() => setUrgeModalOpen(false)}
        onDefeated={handleUrgeDefeated}
        onRelapsed={() => {
          setUrgeModalOpen(false);
          setRelapseModalOpen(true);
        }}
      />

      <BackupModal
        open={backupModalOpen}
        cloudLabel={cloudLabel}
        timer={timer}
        laps={laps}
        currentElapsedMs={elapsedMs}
        onClose={() => setBackupModalOpen(false)}
        onImportJson={handleImportJson}
        onResetAll={handleResetAll}
        onToast={showToast}
      />

      <CheckInSheet
        open={checkInOpen}
        isAuthenticated={Boolean(user)}
        userId={user?.id ?? null}
        e2eeConfigured={Boolean(e2eeBundle)}
        e2eeDek={e2eeDek}
        initialEntry={checkInTarget}
        initialDecryptedNote={checkInDecryptedNote}
        onClose={() => {
          setCheckInOpen(false);
          setCheckInTarget(null);
          setCheckInDecryptedNote(null);
        }}
        onSaved={() => {
          setJournalRefreshTick((n) => n + 1);
        }}
        onOpenAuth={() => {
          setCheckInOpen(false);
          setAuthModalOpen(true);
        }}
        onOpenE2ee={() => setE2eeModalOpen(true)}
        onToast={showToast}
      />

      {user && (
        <E2eeModal
          open={e2eeModalOpen}
          userId={user.id}
          existingBundle={e2eeBundle}
          onClose={() => setE2eeModalOpen(false)}
          onUnlocked={(dek, bundle) => {
            setE2eeDek(dek);
            setE2eeBundle(bundle);
            setJournalRefreshTick((n) => n + 1);
          }}
          onToast={showToast}
        />
      )}
    </div>
  );
}
export default App;
