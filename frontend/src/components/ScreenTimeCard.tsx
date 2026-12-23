import { App as CapApp } from '@capacitor/app';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import {
  fetchNativeDailyTotals,
  getScreenTimePermission,
  screenTimeAvailable,
} from '../lib/native/screenTime';
import type { ScreenTimeRange, ScreenTimeSummary } from '../types/detox';
import { ScreenTimeOnboarding } from './ScreenTimeOnboarding';

const PACKAGE_LABELS: Record<string, string> = {
  'com.instagram.android': 'Instagram',
  'com.google.android.youtube': 'YouTube',
  'com.facebook.katana': 'Facebook',
  'com.twitter.android': 'X',
  'com.snapchat.android': 'Snapchat',
  'com.reddit.frontpage': 'Reddit',
  'in.mohalla.sharechat': 'ShareChat',
  'in.mohalla.video': 'Moj',
  'com.instagram.barcelona': 'Threads',
  'com.whatsapp': 'WhatsApp',
};

function formatMinutes(ms: number): string {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function labelForPackage(pkg: string): string {
  return PACKAGE_LABELS[pkg] || pkg.split('.').pop() || pkg;
}

interface ScreenTimeCardProps {
  isAuthenticated: boolean;
  onOpenAuth: () => void;
}

export function ScreenTimeCard({
  isAuthenticated,
  onOpenAuth,
}: ScreenTimeCardProps): React.ReactElement {
  const [range, setRange] = useState<ScreenTimeRange>('7d');
  const [summary, setSummary] = useState<ScreenTimeSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [nativeGranted, setNativeGranted] = useState<boolean | null>(null);
  const isAndroid = screenTimeAvailable();

  const loadData = useCallback(async () => {
    if (isAndroid) {
      const granted = await getScreenTimePermission();
      setNativeGranted(granted);
      if (granted && isAuthenticated) {
        const days = await fetchNativeDailyTotals();
        if (days.length > 0) {
          await api.putScreenTimeDaily(days.slice(0, 500)).catch(() => undefined);
        }
      }
    }
    if (!isAuthenticated) {
      setSummary(null);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getScreenTimeSummary(range);
      setSummary(data);
    } catch {
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [isAndroid, isAuthenticated, range]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isAndroid) return;
    let cancelled = false;
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive && !cancelled) void loadData();
    });
    return () => {
      cancelled = true;
      void sub.then((h) => h.remove()).catch(() => undefined);
    };
  }, [isAndroid, loadData]);

  const series = summary?.series || [];
  const maxSeriesMs = Math.max(1, ...series.map((s) => s.foreground_ms));
  const maxAppMs = Math.max(1, ...(summary?.per_app || []).map((a) => a.foreground_ms));

  const sparklinePoints =
    series.length > 1
      ? series
          .map((pt, idx) => {
            const x = (idx / (series.length - 1)) * 280;
            const y = 52 - (pt.foreground_ms / maxSeriesMs) * 44;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  return (
    <section className="rule-top pt-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="title !text-[1.8rem]">Screen time</h2>
          <p className="lede mt-2">
            Daily aggregates from tracked social apps (synced privately from Android).
          </p>
        </div>
        {isAuthenticated && (
          <div className="inline-flex rounded-full border border-line p-0.5 self-start sm:self-auto">
            {(['7d', '30d'] as ScreenTimeRange[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setRange(opt)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                  range === opt ? 'bg-lamp text-lamp-ink' : 'text-mute hover:text-ink'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-6 well p-5 sm:p-6 space-y-5">
        {!isAuthenticated ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-mute text-sm">
              Sign in to view and sync daily screen-time trends across your tracked social apps.
            </p>
            <button type="button" onClick={onOpenAuth} className="btn btn-lamp btn-sm shrink-0">
              Sign in
            </button>
          </div>
        ) : isAndroid && nativeGranted === false ? (
          <ScreenTimeOnboarding onRefresh={() => void loadData()} />
        ) : loading && !summary ? (
          <p className="text-sm text-mute">Loading screen-time summary…</p>
        ) : !summary || summary.tracked_days === 0 ? (
          <p className="text-sm text-mute">
            No screen-time totals synced yet. Install the Android app and grant Usage Access to
            track daily social app minutes automatically.
          </p>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <p className="text-sm text-mute">
                {summary.baseline_daily_ms !== null && summary.baseline_daily_ms > 0 ? (
                  <>
                    Early baseline:{' '}
                    <strong className="text-ink tabular-nums">
                      {formatMinutes(summary.baseline_daily_ms)}/day
                    </strong>
                    {' · '}
                    This window:{' '}
                    <strong className="text-lamp-text tabular-nums">
                      {formatMinutes(summary.avg_daily_ms)}/day
                    </strong>
                  </>
                ) : (
                  <>
                    Average:{' '}
                    <strong className="text-ink tabular-nums">
                      {formatMinutes(summary.avg_daily_ms)}/day
                    </strong>
                  </>
                )}
              </p>
              <span className="text-xs text-faint tabular-nums">
                {summary.tracked_days} tracked {summary.tracked_days === 1 ? 'day' : 'days'}
              </span>
            </div>

            {sparklinePoints && (
              <div className="w-full overflow-hidden">
                <svg
                  viewBox="0 0 280 56"
                  className="w-full h-14"
                  role="img"
                  aria-label="Daily screen-time trend sparkline"
                >
                  <polyline
                    fill="none"
                    stroke="rgb(var(--c-lamp))"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={sparklinePoints}
                  />
                </svg>
              </div>
            )}

            <div className="space-y-3">
              {summary.per_app.slice(0, 6).map((app) => {
                const pct = Math.max(4, Math.round((app.foreground_ms / maxAppMs) * 100));
                return (
                  <div key={app.package} className="space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-ink font-medium">{labelForPackage(app.package)}</span>
                      <span className="text-mute tabular-nums text-xs">
                        {formatMinutes(app.foreground_ms)}
                        {app.opens > 0 ? ` · ${app.opens} opens` : ''}
                      </span>
                    </div>
                    <div className="meter" role="presentation">
                      <div style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
