import React, { useEffect, useState } from 'react';
import {
  fetchInstalledApps,
  screenTimeAvailable,
  type InstalledAppInfo,
} from '../lib/native/screenTime';
import type { AutoRelapseMode, ThemeMode, UserSettings, UserSettingsPatch } from '../types/detox';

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
  onSaveSettings: (patch: UserSettingsPatch) => Promise<void>;
  onCycleTheme: () => Promise<void>;
  onOpenAuth: () => void;
  onOpenBackup: () => void;
}

export function SettingsView({
  isAuthenticated,
  settings,
  themeMode,
  saving,
  onSaveSettings,
  onCycleTheme,
  onOpenAuth,
  onOpenBackup,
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
  const [installedApps, setInstalledApps] = useState<InstalledAppInfo[]>([]);

  useEffect(() => {
    if (!screenTimeAvailable()) return;
    void fetchInstalledApps().then((apps) => {
      if (apps.length > 0) setInstalledApps(apps);
    });
  }, []);

  useEffect(() => {
    if (!settings) return;
    setTimezone(settings.timezone);
    setAutoRelapse(settings.auto_relapse);
    setGraceMinutes(settings.relapse_grace_minutes);
    setPauseSeconds(settings.blocker_pause_seconds);
    setUnlockMinutes(settings.blocker_unlock_minutes);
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
      blocker_pause_seconds: pauseSeconds,
      blocker_unlock_minutes: unlockMinutes,
      notif_milestones: notifMilestones,
      notif_risk_windows: notifRiskWindows,
      notif_squad: notifSquad,
      quiet_hours: [quietStart, quietEnd],
      lock_screen_timer: lockScreenTimer,
      tracked_packages: trackedPackages,
    });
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
            <h3 className="text-lg font-semibold text-ink">Focus guard defaults</h3>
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
            <p className="text-xs text-faint">
              Android app blocking controls activate when Focus Guard is added in P2.
            </p>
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
