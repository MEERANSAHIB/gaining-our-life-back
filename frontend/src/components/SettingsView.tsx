import { App as CapApp } from '@capacitor/app';
import React, { useCallback, useEffect, useState } from 'react';
import {
  focusGuardAvailable,
  getFocusGuardStatus,
  refreshFocusGuardConfig,
  type FocusGuardStatus,
} from '../lib/native/focusGuard';
import {
  fetchInstalledApps,
  screenTimeAvailable,
  type InstalledAppInfo,
} from '../lib/native/screenTime';
import type { AutoRelapseMode, ThemeMode, UserSettings, UserSettingsPatch } from '../types/detox';
import { FocusGuardOnboarding } from './FocusGuardOnboarding';

const DEFAULT_TRACKED_OPTIONS: { pkg: string; label: string }[] = [
  { pkg: 'com.instagram.android', label: 'Instagram' },
  { pkg: 'com.google.android.youtube', label: 'YouTube' },
  { pkg: 'com.facebook.katana', label: 'Facebook' },
  { pkg: 'com.twitter.android', label: 'X' },
  { pkg: 'com.snapchat.android', label: 'Snapchat' },
  { pkg: 'com.reddit.frontpage', label: 'Reddit' },
  { pkg: 'in.mohalla.sharechat', label: 'ShareChat' },
  { pkg: 'in.mohalla.video', label: 'Moj' },
  { pkg: 'com.instagram.barcelona', label: 'Threads' },
  { pkg: 'com.whatsapp', label: 'WhatsApp' },
];

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
];

const THEME_LABELS: Record<ThemeMode, string> = {
  auto: 'Follows the hour',
  day: 'Always day',
  night: 'Always night',
};

const AUTO_RELAPSE_OPTIONS: { value: AutoRelapseMode; label: string; desc: string }[] = [
  { value: 'off', label: 'Off', desc: 'Log relapses manually only.' },
  { value: 'ask', label: 'Ask me', desc: 'Prompt before ending the lap (recommended).' },
  { value: 'auto', label: 'Automatic', desc: 'End the lap automatically after the grace period.' },
];

interface SettingsViewProps {
  isAuthenticated: boolean;
  settings: UserSettings | null;
  themeMode: ThemeMode;
  saving: boolean;
  e2eeConfigured: boolean;
  e2eeUnlocked: boolean;
  onSaveSettings: (patch: UserSettingsPatch) => Promise<void>;
  onCycleTheme: () => Promise<void>;
  onOpenAuth: () => void;
  onOpenBackup: () => void;
  onOpenE2ee: () => void;
  onLockE2ee: () => void;
}

export function SettingsView({
  isAuthenticated,
  settings,
  themeMode,
  saving,
  e2eeConfigured,
  e2eeUnlocked,
  onSaveSettings,
  onCycleTheme,
  onOpenAuth,
  onOpenBackup,
  onOpenE2ee,
  onLockE2ee,
}: SettingsViewProps): React.ReactElement {
  const [timezone, setTimezone] = useState(settings?.timezone || 'Asia/Kolkata');
  const [autoRelapse, setAutoRelapse] = useState<AutoRelapseMode>(settings?.auto_relapse || 'ask');
  const [graceMinutes, setGraceMinutes] = useState<number>(settings?.relapse_grace_minutes ?? 3);
  const [pauseSeconds, setPauseSeconds] = useState<number>(settings?.blocker_pause_seconds ?? 60);
  const [unlockMinutes, setUnlockMinutes] = useState<number>(settings?.blocker_unlock_minutes ?? 10);
  const [notifMilestones, setNotifMilestones] = useState<boolean>(settings?.notif_milestones ?? true);
  const [notifRiskWindows, setNotifRiskWindows] = useState<boolean>(
    settings?.notif_risk_windows ?? true,
  );
  const [notifSquad, setNotifSquad] = useState<boolean>(settings?.notif_squad ?? true);
  const [quietStart, setQuietStart] = useState<number>(settings?.quiet_hours?.[0] ?? 23);
  const [quietEnd, setQuietEnd] = useState<number>(settings?.quiet_hours?.[1] ?? 7);
  const [lockScreenTimer, setLockScreenTimer] = useState<boolean>(
    settings?.lock_screen_timer ?? false,
  );
  const [trackedPackages, setTrackedPackages] = useState<string[]>(
    settings?.tracked_packages ?? DEFAULT_TRACKED_OPTIONS.slice(0, 9).map((o) => o.pkg),
  );
  const [blockerEnabled, setBlockerEnabled] = useState<boolean>(
    settings?.blocker_enabled ?? false,
  );
  const [blockedPackages, setBlockedPackages] = useState<string[]>(
    settings?.blocked_packages ?? [],
  );
  const [strictEnabled, setStrictEnabled] = useState<boolean>(Boolean(settings?.strict_hours));
  const [strictStart, setStrictStart] = useState<number>(settings?.strict_hours?.[0] ?? 22);
  const [strictEnd, setStrictEnd] = useState<number>(settings?.strict_hours?.[1] ?? 7);
  const [guardStatus, setGuardStatus] = useState<FocusGuardStatus>({
    enabled: false,
    serviceActive: false,
  });
  const [installedApps, setInstalledApps] = useState<InstalledAppInfo[]>([]);

  const checkGuardStatus = useCallback(async () => {
    if (!focusGuardAvailable()) return;
    setGuardStatus(await getFocusGuardStatus());
  }, []);

  useEffect(() => {
    if (screenTimeAvailable()) {
      void fetchInstalledApps().then((apps) => {
        if (apps.length > 0) setInstalledApps(apps);
      });
    }
    void checkGuardStatus();
  }, [checkGuardStatus]);

  useEffect(() => {
    if (!focusGuardAvailable()) return;
    let cancelled = false;
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive && !cancelled) void checkGuardStatus();
    });
    return () => {
      cancelled = true;
      void sub.then((h) => h.remove()).catch(() => undefined);
    };
  }, [checkGuardStatus]);

  useEffect(() => {
    if (!settings) return;
    setTimezone(settings.timezone);
    setAutoRelapse(settings.auto_relapse);
    setGraceMinutes(settings.relapse_grace_minutes);
    setPauseSeconds(settings.blocker_pause_seconds);
    setUnlockMinutes(settings.blocker_unlock_minutes);
    setBlockerEnabled(settings.blocker_enabled);
    setBlockedPackages(settings.blocked_packages);
    setStrictEnabled(Boolean(settings.strict_hours));
    if (settings.strict_hours) {
      setStrictStart(settings.strict_hours[0]);
      setStrictEnd(settings.strict_hours[1]);
    }
    setNotifMilestones(settings.notif_milestones);
    setNotifRiskWindows(settings.notif_risk_windows);
    setNotifSquad(settings.notif_squad);
    setQuietStart(settings.quiet_hours[0]);
    setQuietEnd(settings.quiet_hours[1]);
    setLockScreenTimer(settings.lock_screen_timer);
    setTrackedPackages(settings.tracked_packages);
  }, [settings]);

  const toggleTrackedPackage = (pkg: string): void => {
    setTrackedPackages((prev) =>
      prev.includes(pkg) ? prev.filter((item) => item !== pkg) : [...prev, pkg],
    );
  };

  const toggleBlockedPackage = (pkg: string): void => {
    setBlockedPackages((prev) =>
      prev.includes(pkg) ? prev.filter((item) => item !== pkg) : [...prev, pkg],
    );
  };

  const detectedTz =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'Asia/Kolkata';

  const timezoneOptions = Array.from(new Set([timezone, detectedTz, ...COMMON_TIMEZONES])).filter(
    Boolean,
  );

  const handleSave = async (): Promise<void> => {
    await onSaveSettings({
      timezone,
      auto_relapse: autoRelapse,
      relapse_grace_minutes: graceMinutes,
      blocker_enabled: blockerEnabled,
      blocked_packages: blockedPackages,
      blocker_pause_seconds: pauseSeconds,
      blocker_unlock_minutes: unlockMinutes,
      strict_hours: strictEnabled ? [strictStart, strictEnd] : null,
      notif_milestones: notifMilestones,
      notif_risk_windows: notifRiskWindows,
      notif_squad: notifSquad,
      quiet_hours: [quietStart, quietEnd],
      lock_screen_timer: lockScreenTimer,
      tracked_packages: trackedPackages,
    });
    void refreshFocusGuardConfig();
  };

  return (
    <div className="space-y-10 max-w-3xl">
      <div>
        <h2 className="title">Settings</h2>
        <p className="lede mt-2">
          Preferences synced to your account and mirrored to the Android app.
        </p>
      </div>

      <section className="well p-5 sm:p-6 space-y-4">
        <h3 className="text-lg font-semibold text-ink">Appearance</h3>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-ink">Time-of-day theme</div>
            <p className="text-xs text-mute">Current mode: {THEME_LABELS[themeMode]}</p>
          </div>
          <button type="button" onClick={onCycleTheme} className="btn btn-quiet btn-sm">
            Change theme
          </button>
        </div>
      </section>

      {!isAuthenticated ? (
        <section className="well p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-ink">Sync preferences</h3>
            <p className="text-sm text-mute mt-1">
              Sign in to store your timezone, quiet hours, relapse rules, and notification settings.
            </p>
          </div>
          <button type="button" onClick={onOpenAuth} className="btn btn-lamp btn-sm shrink-0">
            Sign in
          </button>
        </section>
      ) : (
        <>
          <section className="well p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold text-ink">Timezone</h3>
            <p className="text-sm text-mute">
              Used to bucket relapses into Morning / Afternoon / Evening / Late Night and to
              schedule quiet hours accurately.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <select
                aria-label="Timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="field flex-1"
              >
                {timezoneOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              {detectedTz && detectedTz !== timezone && (
                <button
                  type="button"
                  onClick={() => setTimezone(detectedTz)}
                  className="btn btn-quiet btn-sm shrink-0"
                >
                  Use {detectedTz}
                </button>
              )}
            </div>
          </section>

          <section className="well p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold text-ink">Tracked apps &amp; relapse detection</h3>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {AUTO_RELAPSE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAutoRelapse(opt.value)}
                  className={`text-left p-3.5 rounded-2xl border transition ${
                    autoRelapse === opt.value
                      ? 'border-lamp bg-surface text-ink'
                      : 'border-line text-mute hover:border-faint'
                  }`}
                >
                  <div className="text-sm font-semibold text-ink">{opt.label}</div>
                  <div className="text-xs text-mute mt-1">{opt.desc}</div>
                </button>
              ))}
            </div>

            <div className="pt-2">
              <div className="flex items-center justify-between text-sm">
                <label htmlFor="graceMinutes" className="text-ink font-medium">
                  Relapse grace period
                </label>
                <span className="text-mute tabular-nums">{graceMinutes} min</span>
              </div>
              <input
                id="graceMinutes"
                type="range"
                min={0}
                max={30}
                value={graceMinutes}
                onChange={(e) => setGraceMinutes(Number(e.target.value))}
                className="w-full mt-2 accent-lamp"
              />
            </div>

            <div className="pt-2 space-y-2">
              <div className="text-sm font-medium text-ink">Tracked apps</div>
              <div className="flex flex-wrap gap-2">
                {(installedApps.length > 0
                  ? installedApps.map((app) => ({ pkg: app.package, label: app.label }))
                  : DEFAULT_TRACKED_OPTIONS
                ).map((opt) => {
                  const active = trackedPackages.includes(opt.pkg);
                  return (
                    <button
                      key={opt.pkg}
                      type="button"
                      onClick={() => toggleTrackedPackage(opt.pkg)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                        active
                          ? 'border-lamp bg-surface text-ink'
                          : 'border-line text-mute hover:border-faint'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-faint">
                {trackedPackages.length} {trackedPackages.length === 1 ? 'app' : 'apps'} selected.
              </p>
            </div>
          </section>

          <section className="well p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-ink">Focus guard</h3>
                <p className="text-xs text-mute mt-0.5">
                  Show a full-screen breathing pause before blocked apps open during a running lap.
                </p>
              </div>
              {focusGuardAvailable() && (
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
                    guardStatus.serviceActive && blockerEnabled
                      ? 'border-lamp text-lamp-text'
                      : 'border-line text-mute'
                  }`}
                >
                  {guardStatus.serviceActive && blockerEnabled
                    ? 'Active'
                    : blockerEnabled
                      ? 'Needs permission'
                      : 'Off'}
                </span>
              )}
            </div>

            <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
              <span>Enable Focus Guard app blocker</span>
              <input
                type="checkbox"
                checked={blockerEnabled}
                onChange={(e) => setBlockerEnabled(e.target.checked)}
                className="w-4 h-4 accent-lamp"
              />
            </label>

            {focusGuardAvailable() && blockerEnabled && !guardStatus.serviceActive && (
              <FocusGuardOnboarding onRefresh={() => void checkGuardStatus()} />
            )}

            <div className="space-y-2">
              <div className="text-sm font-medium text-ink">Blocked apps</div>
              <div className="flex flex-wrap gap-2">
                {(installedApps.length > 0
                  ? installedApps.map((app) => ({ pkg: app.package, label: app.label }))
                  : DEFAULT_TRACKED_OPTIONS
                ).map((opt) => {
                  const active = blockedPackages.includes(opt.pkg);
                  return (
                    <button
                      key={opt.pkg}
                      type="button"
                      onClick={() => toggleBlockedPackage(opt.pkg)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                        active
                          ? 'border-ember bg-surface text-ink'
                          : 'border-line text-mute hover:border-faint'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-faint">
                {blockedPackages.length} {blockedPackages.length === 1 ? 'app' : 'apps'} blocked
                while a lap is running.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between text-sm">
                  <label htmlFor="pauseSeconds" className="text-ink font-medium">
                    Breathing pause
                  </label>
                  <span className="text-mute tabular-nums">{pauseSeconds}s</span>
                </div>
                <input
                  id="pauseSeconds"
                  type="range"
                  min={10}
                  max={300}
                  step={5}
                  value={pauseSeconds}
                  onChange={(e) => setPauseSeconds(Number(e.target.value))}
                  className="w-full mt-2 accent-lamp"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-sm">
                  <label htmlFor="unlockMinutes" className="text-ink font-medium">
                    Temporary unlock
                  </label>
                  <span className="text-mute tabular-nums">{unlockMinutes} min</span>
                </div>
                <input
                  id="unlockMinutes"
                  type="range"
                  min={1}
                  max={60}
                  value={unlockMinutes}
                  onChange={(e) => setUnlockMinutes(Number(e.target.value))}
                  className="w-full mt-2 accent-lamp"
                />
              </div>
            </div>

            <div className="pt-1 space-y-3">
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>Strict hours (hide &ldquo;Open anyway&rdquo;)</span>
                <input
                  type="checkbox"
                  checked={strictEnabled}
                  onChange={(e) => setStrictEnabled(e.target.checked)}
                  className="w-4 h-4 accent-lamp"
                />
              </label>
              {strictEnabled && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="strictStart" className="text-xs text-mute block mb-1">
                      Strict start
                    </label>
                    <select
                      id="strictStart"
                      value={strictStart}
                      onChange={(e) => setStrictStart(Number(e.target.value))}
                      className="field w-full"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="strictEnd" className="text-xs text-mute block mb-1">
                      Strict end
                    </label>
                    <select
                      id="strictEnd"
                      value={strictEnd}
                      onChange={(e) => setStrictEnd(Number(e.target.value))}
                      className="field w-full"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="well p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold text-ink">Notifications &amp; quiet hours</h3>
            <div className="space-y-3">
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>Milestone alerts (24h, 3d, 7d…)</span>
                <input
                  type="checkbox"
                  checked={notifMilestones}
                  onChange={(e) => setNotifMilestones(e.target.checked)}
                  className="w-4 h-4 accent-lamp"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>Risk-window check-ins</span>
                <input
                  type="checkbox"
                  checked={notifRiskWindows}
                  onChange={(e) => setNotifRiskWindows(e.target.checked)}
                  className="w-4 h-4 accent-lamp"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>Squad cheers and nudges</span>
                <input
                  type="checkbox"
                  checked={notifSquad}
                  onChange={(e) => setNotifSquad(e.target.checked)}
                  className="w-4 h-4 accent-lamp"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>Lock-screen lap timer (Android)</span>
                <input
                  type="checkbox"
                  checked={lockScreenTimer}
                  onChange={(e) => setLockScreenTimer(e.target.checked)}
                  className="w-4 h-4 accent-lamp"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2">
              <div>
                <label htmlFor="quietStart" className="text-xs text-mute block mb-1">
                  Quiet hours start
                </label>
                <select
                  id="quietStart"
                  value={quietStart}
                  onChange={(e) => setQuietStart(Number(e.target.value))}
                  className="field w-full"
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="quietEnd" className="text-xs text-mute block mb-1">
                  Quiet hours end
                </label>
                <select
                  id="quietEnd"
                  value={quietEnd}
                  onChange={(e) => setQuietEnd(Number(e.target.value))}
                  className="field w-full"
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className="well p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-ink">Encrypted journal (E2EE)</h3>
                <p className="text-xs text-mute mt-0.5">
                  Encrypt private check-in notes in your browser before upload. Encrypted notes are
                  never sent to the AI coach or sentiment analysis.
                </p>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full border shrink-0 ${
                  e2eeUnlocked
                    ? 'border-lamp text-lamp-text'
                    : 'border-line text-mute'
                }`}
              >
                {e2eeUnlocked ? 'Unlocked' : e2eeConfigured ? 'Locked' : 'Not set up'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {e2eeUnlocked ? (
                <button type="button" onClick={onLockE2ee} className="btn btn-quiet btn-sm">
                  Lock journal now
                </button>
              ) : (
                <button type="button" onClick={onOpenE2ee} className="btn btn-quiet btn-sm">
                  {e2eeConfigured ? 'Unlock journal' : 'Set up encryption'}
                </button>
              )}
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="btn btn-lamp"
            >
              {saving ? 'Saving…' : 'Save settings'}
            </button>
            <button type="button" onClick={onOpenBackup} className="btn btn-quiet">
              Backup &amp; export
            </button>
          </div>
        </>
      )}
    </div>
  );
}
