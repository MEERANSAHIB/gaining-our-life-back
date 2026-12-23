import React, { useState } from 'react';
import { ApiError, api } from '../api/client';
import {
  NEGATIVE_AFTER_FEELINGS,
  formatDurationCompact,
  formatHoursLabel,
} from '../lib/constants';
import { SafeMarkdown } from '../lib/markdown';
import { BlockedAttemptsCard } from './BlockedAttemptsCard';
import { RiskHeatmap } from './RiskHeatmap';
import { ScreenTimeCard } from './ScreenTimeCard';
import type { AiCoachResponse, LapRecord, TimerState, UsageSummary } from '../types/detox';

interface AnalyticsViewProps {
  timer: TimerState;
  laps: LapRecord[];
  currentElapsedMs: number;
  isAuthenticated: boolean;
  usage: UsageSummary | null;
  onRefreshUsage: () => Promise<void>;
  onLoadDemo: () => Promise<void>;
  onOpenAuth: () => void;
}

export function AnalyticsView({
  timer,
  laps,
  currentElapsedMs,
  isAuthenticated,
  usage,
  onRefreshUsage,
  onLoadDemo,
  onOpenAuth,
}: AnalyticsViewProps): React.ReactElement {
  const [includeNotes, setIncludeNotes] = useState(false);
  const [focusQuestion, setFocusQuestion] = useState('');
  const [coachResult, setCoachResult] = useState<AiCoachResponse | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const pastTotalMs = laps.reduce((acc, l) => acc + (Number(l.duration_ms) || 0), 0);
  const grandTotalMs = pastTotalMs + currentElapsedMs;
  const maxPastMs = laps.reduce((max, l) => Math.max(max, Number(l.duration_ms) || 0), 0);
  const longestOverallMs = Math.max(maxPastMs, currentElapsedMs);
  const avgMs = laps.length > 0 ? pastTotalMs / laps.length : 0;
  const totalHoursNum = grandTotalMs / 3600000;

  // Risky hours buckets
  const buckets = [
    { key: 'Morning', label: 'Morning (6am to 12pm)', count: 0 },
    { key: 'Afternoon', label: 'Afternoon (12pm to 5pm)', count: 0 },
    { key: 'Evening', label: 'Evening (5pm to 10pm)', count: 0 },
    { key: 'Late Night', label: 'Late night (10pm to 6am)', count: 0 },
  ];
  laps.forEach((l) => {
    const found = buckets.find((b) => b.key === l.time_of_day_bucket);
    if (found) found.count += 1;
  });
  const total = laps.length || 1;
  const peakBucket = buckets.reduce((a, b) => (b.count > a.count ? b : a), buckets[0]);
  const peakPct = laps.length > 0 ? Math.round((peakBucket.count / laps.length) * 100) : 0;

  // Triggers & platforms
  const triggerCounts: Record<string, number> = {};
  const platformCounts: Record<string, number> = {};
  const pairCounts: Record<string, number> = {};
  let negAfterCount = 0;
  const negSet = new Set<string>(NEGATIVE_AFTER_FEELINGS);

  laps.forEach((l) => {
    (l.triggers || []).forEach((t) => {
      triggerCounts[t] = (triggerCounts[t] || 0) + 1;
    });
    if (l.platform) platformCounts[l.platform] = (platformCounts[l.platform] || 0) + 1;
    const pairKey = `${l.feeling_before || 'Unspecified'}___${l.feeling_after || 'Unspecified'}`;
    pairCounts[pairKey] = (pairCounts[pairKey] || 0) + 1;
    if (l.feeling_after && negSet.has(l.feeling_after)) negAfterCount += 1;
  });

  const sortedTriggers = Object.entries(triggerCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const sortedPlatforms = Object.entries(platformCounts).sort((a, b) => b[1] - a[1]);
  const sortedPairs = Object.entries(pairCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const negPct = laps.length > 0 ? Math.round((negAfterCount / laps.length) * 100) : 0;

  // 30-day consistency heatmap
  const now = new Date();
  const daySlots = Array.from({ length: 30 }, (_, idx) => {
    const i = 29 - idx;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const dayStartMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0).getTime();
    const dayEndMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
    let cleanMs = 0;

    if (timer.streak_initial_start_ms && timer.streak_initial_start_ms <= dayEndMs) {
      const runningMs =
        timer.is_running && timer.current_lap_start_ms
          ? Math.max(0, Date.now() - timer.current_lap_start_ms)
          : 0;
      const streakEnd =
        timer.streak_initial_start_ms + Math.max(0, Number(timer.accumulated_ms) || 0) + runningMs;
      const overlapStart = Math.max(dayStartMs, timer.streak_initial_start_ms);
      const overlapEnd = Math.min(dayEndMs, streakEnd);
      if (overlapEnd > overlapStart) cleanMs += overlapEnd - overlapStart;
    }

    laps.forEach((lap) => {
      const lStart = lap.started_at_ms || lap.relapsed_at_ms - (lap.duration_ms || 0);
      const lEnd = lap.relapsed_at_ms;
      if (lStart <= dayEndMs && lEnd >= dayStartMs) {
        const oStart = Math.max(dayStartMs, lStart);
        const oEnd = Math.min(dayEndMs, lEnd);
        if (oEnd > oStart) cleanMs += oEnd - oStart;
      }
    });

    const hours = Math.min(86400000, cleanMs) / 3600000;
    return {
      key: d.toISOString(),
      dateStr: d.toLocaleDateString([], { month: 'short', day: 'numeric' }),
      dayName: d.toLocaleDateString([], { weekday: 'narrow' }),
      dayNum: d.getDate(),
      hours,
      isToday: d.toDateString() === now.toDateString(),
    };
  });

  const handleRunCoach = async (): Promise<void> => {
    setCoachLoading(true);
    setCoachError(null);
    try {
      const res = await api.getPatternCoach(includeNotes, focusQuestion);
      setCoachResult(res);
      await onRefreshUsage();
    } catch (err) {
      if (err instanceof ApiError) {
        setCoachError(err.message);
      } else {
        setCoachError('Could not load pattern insight right now.');
      }
    } finally {
      setCoachLoading(false);
    }
  };

  return (
    <div className="space-y-14">
      <h2 className="title">Your numbers</h2>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-y-8 gap-x-6 -mt-6">
        <div>
          <div className="stat-num">{formatHoursLabel(grandTotalMs)}</div>
          <div className="text-ink font-semibold mt-2">Total clean time</div>
          <p className="text-mute text-sm">
            {(pastTotalMs / 3600000).toFixed(1)}h in past laps, {(currentElapsedMs / 3600000).toFixed(1)}h in this one
          </p>
        </div>
        <div>
          <div className="stat-num !text-lamp-text">{formatDurationCompact(longestOverallMs)}</div>
          <div className="text-ink font-semibold mt-2">Personal best</div>
          <p className="text-mute text-sm">
            {(longestOverallMs / 3600000).toFixed(2)} hours in your longest lap
          </p>
        </div>
        <div>
          <div className="stat-num">
            {laps.length > 0 ? formatDurationCompact(avgMs) : 'None yet'}
          </div>
          <div className="text-ink font-semibold mt-2">Average lap</div>
          <p className="text-mute text-sm">
            {laps.length > 0 ? `${(avgMs / 3600000).toFixed(2)} hrs between slips` : 'Finish a lap to see this'}
          </p>
        </div>
        <div>
          <div className="stat-num !text-ember-text">{laps.length}</div>
          <div className="text-ink font-semibold mt-2">Slips logged</div>
          <p className="text-mute text-sm">Each one shows a pattern</p>
        </div>
      </section>

      <section className="rule-top pt-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="title !text-[1.8rem]">Time reclaimed</h2>
            <p className="lede mt-2">Hours you did not spend in feeds, in terms of what else they could hold.</p>
          </div>
          <p className="text-ink font-semibold">
            <span className="tabular-nums">{totalHoursNum.toFixed(1)}</span> hrs in total
          </p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-y-8 gap-x-6 mt-8">
          <div>
            <div className="stat-num">{(totalHoursNum / 5).toFixed(1)}</div>
            <div className="text-ink font-semibold mt-2">Books read</div>
            <p className="text-mute text-sm">At 5 hours per ~300 pages</p>
          </div>
          <div>
            <div className="stat-num">{Math.floor(totalHoursNum)}</div>
            <div className="text-ink font-semibold mt-2">Workouts</div>
            <p className="text-mute text-sm">At one hour each</p>
          </div>
          <div>
            <div className="stat-num">{Math.floor(totalHoursNum / 1.5)}</div>
            <div className="text-ink font-semibold mt-2">Focus blocks</div>
            <p className="text-mute text-sm">At 90 minutes of deep work</p>
          </div>
          <div>
            <div className="stat-num !text-tide-text">{timer.urges_defeated || 0}</div>
            <div className="text-ink font-semibold mt-2">Urges surfed</div>
            <p className="text-mute text-sm">Cravings you rode out</p>
          </div>
        </div>
      </section>

      <ScreenTimeCard isAuthenticated={isAuthenticated} onOpenAuth={onOpenAuth} />
      <BlockedAttemptsCard isAuthenticated={isAuthenticated} />
      <RiskHeatmap isAuthenticated={isAuthenticated} />

      <section className="rule-top pt-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="title !text-[1.8rem]">AI Pattern Coach &amp; Quota</h2>
            <p className="lede mt-2">
              Optional free-tier behavioral coach routed safely through your FastAPI gateway.
            </p>
          </div>
          {isAuthenticated && usage && (
            <div className="text-xs text-mute px-3 py-1.5 rounded-full border border-line tabular-nums">
              AI today: <strong className="text-ink">{usage.calls_today}/{usage.daily_message_limit}</strong> msgs
              {' · '}
              <strong className="text-ink">{usage.tokens_today.toLocaleString()}/{usage.daily_token_limit.toLocaleString()}</strong> tokens
              {usage.cached_hits_today > 0 ? ` · ${usage.cached_hits_today} cached` : ''}
            </div>
          )}
        </div>

        <div className="mt-6 well p-5 sm:p-6 space-y-4">
          {!isAuthenticated ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-mute text-sm">
                Sign in to save patterns to Neon Postgres and generate private AI coaching insights (100% free tier).
              </p>
              <button type="button" onClick={onOpenAuth} className="btn btn-lamp btn-sm shrink-0">
                Sign in to enable
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  maxLength={300}
                  value={focusQuestion}
                  onChange={(e) => setFocusQuestion(e.target.value)}
                  placeholder="Ask about a habit pattern (e.g. How do I stop late-night Reels?)"
                  className="field flex-1"
                />
                <button
                  type="button"
                  onClick={handleRunCoach}
                  disabled={coachLoading}
                  className="btn btn-lamp btn-sm sm:min-h-[48px] shrink-0"
                >
                  {coachLoading ? 'Analyzing...' : 'Analyze patterns'}
                </button>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-mute cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeNotes}
                  onChange={(e) => setIncludeNotes(e.target.checked)}
                  className="w-4 h-4 accent-[rgb(var(--c-lamp))]"
                />
                <span>
                  Include anonymized reflection notes (off by default on free-tier Gemini for extra privacy)
                </span>
              </label>

              {coachError && (
                <p className="text-ember-text text-sm font-medium" role="alert">
                  {coachError}
                </p>
              )}

              {coachResult && (
                <div className="pt-4 border-t border-line space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
                    <span className="tag tag-lamp">{coachResult.model}</span>
                    <span>{coachResult.cached ? 'Cached (<100ms, 0 tokens)' : `${coachResult.latency_ms}ms`}</span>
                    {coachResult.used_fallback && <span className="tag">Fallback model</span>}
                    {coachResult.injection_flagged && <span className="tag tag-ember">Prompt safety filtered</span>}
                  </div>
                  <SafeMarkdown content={coachResult.summary_md} />
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section className="rule-top pt-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="title !text-[1.8rem]">When and why you slip</h2>
            <p className="lede mt-2">Your risky hours and triggers, so you can plan for them.</p>
          </div>
          <button type="button" onClick={onLoadDemo} className="btn btn-quiet btn-sm self-start sm:self-auto">
            Fill sample data
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 md:grid-cols-3 md:divide-x md:divide-line gap-10 md:gap-0">
          <div className="md:pr-8 flex flex-col">
            <h3 className="font-semibold text-ink text-lg">Risky hours</h3>
            <p className="text-mute text-sm mt-1 mb-5">
              {laps.length === 0 ? (
                'Log a slip to see which time of day is hardest for you.'
              ) : (
                <>
                  <span className="text-ink font-semibold">{peakPct}% of your slips</span> happen in the{' '}
                  <span className="text-ink font-semibold">{peakBucket.label.toLowerCase()}</span>.
                </>
              )}
            </p>
            <div className="space-y-4">
              {buckets.map((b) => {
                const pct = laps.length > 0 ? Math.round((b.count / total) * 100) : 0;
                const isPeak = laps.length > 0 && b.key === peakBucket.key && b.count > 0;
                return (
                  <div key={b.key}>
                    <div className="flex items-baseline justify-between text-sm mb-1.5">
                      <span className={isPeak ? 'text-ink font-semibold' : 'text-mute'}>{b.label}</span>
                      <span className={`tabular-nums ${isPeak ? 'text-ember-text font-semibold' : 'text-mute'}`}>
                        {b.count} ({pct}%)
                      </span>
                    </div>
                    <div className="meter">
                      <div className={isPeak ? '!bg-ember' : '!bg-faint/60'} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-6 border-l-4 border-lamp pl-4 text-sm">
              {laps.length === 0 ? (
                <>
                  <span className="font-semibold text-ink">Momentum:</span>{' '}
                  <span className="text-mute">You haven&apos;t slipped yet. Keep it going.</span>
                </>
              ) : (
                <>
                  <span className="font-semibold text-ink">Plan:</span>{' '}
                  <span className="text-mute">
                    your riskiest window is {peakBucket.label.toLowerCase()}. Put your phone in another room or use an app blocker then.
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="md:px-8 flex flex-col">
            <h3 className="font-semibold text-ink text-lg">Triggers</h3>
            <p className="text-mute text-sm mt-1 mb-5">What was going on right before you slipped.</p>
            <div className="space-y-4">
              {sortedTriggers.length === 0 ? (
                <p className="text-mute text-sm">No trigger data yet.</p>
              ) : (
                sortedTriggers.map(([trig, count], idx) => {
                  const pct = Math.round((count / laps.length) * 100);
                  return (
                    <div key={trig}>
                      <div className="flex items-baseline justify-between gap-3 text-sm mb-1.5">
                        <span className={idx === 0 ? 'text-ink font-semibold' : 'text-mute'}>{trig}</span>
                        <span className={`tabular-nums shrink-0 ${idx === 0 ? 'text-ember-text font-semibold' : 'text-mute'}`}>
                          {count}x ({pct}%)
                        </span>
                      </div>
                      <div className="meter">
                        <div className={idx === 0 ? '!bg-ember' : '!bg-faint/60'} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="mt-6 pt-5 rule-top">
              <span className="field-label !text-sm mb-2">Where you slipped</span>
              <div className="flex flex-wrap gap-2">
                {sortedPlatforms.length === 0 ? (
                  <span className="text-mute text-sm">None logged yet</span>
                ) : (
                  sortedPlatforms.map(([plat, count]) => (
                    <span key={plat} className="tag">
                      {plat}
                      <span className="text-ember-text font-semibold ml-1.5 tabular-nums">{count}</span>
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="md:pl-8 flex flex-col">
            <h3 className="font-semibold text-ink text-lg">Before and after</h3>
            <p className="text-mute text-sm mt-1 mb-5">How you felt just before a slip, and right after.</p>
            <div className="space-y-3">
              {sortedPairs.length === 0 ? (
                <p className="text-mute text-sm">No feelings logged yet.</p>
              ) : (
                sortedPairs.map(([key, count]) => {
                  const [before, after] = key.split('___');
                  const pct = Math.round((count / laps.length) * 100);
                  return (
                    <div key={key} className="flex items-baseline justify-between gap-3 text-sm pb-3 border-b border-line last:border-b-0">
                      <span className="text-mute">
                        <span className="text-ink font-medium">{before}</span> before,{' '}
                        <span className="text-ink font-medium">{after}</span> after
                      </span>
                      <span className="tabular-nums text-mute shrink-0">{count}x ({pct}%)</span>
                    </div>
                  );
                })
              )}
            </div>
            <div className="mt-6 border-l-4 border-tide pl-4 text-sm text-mute">
              {laps.length > 0 ? (
                <>
                  <span className="font-semibold text-ink">{negPct}% of your slips</span> left you
                  regretful, foggy or still bored.
                </>
              ) : (
                <>
                  <span className="font-semibold text-ink">Remember:</span> scrolling promises relief
                  and mostly delivers guilt or fatigue.
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="rule-top pt-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="title !text-[1.8rem]">Last 30 days</h2>
            <p className="lede mt-2">Each square is a day. Brighter means more hours free of social media.</p>
          </div>
          <div className="flex items-center gap-2 text-sm text-mute">
            <span className="inline-block w-4 h-4 rounded bg-line" /> 0h
            <span className="inline-block w-4 h-4 rounded bg-lamp/30 ml-1" /> &lt;8h
            <span className="inline-block w-4 h-4 rounded bg-lamp/65 ml-1" /> &lt;16h
            <span className="inline-block w-4 h-4 rounded bg-lamp ml-1" /> 16h+
          </div>
        </div>
        <div className="mt-6 overflow-x-auto pb-1">
          <div className="grid grid-cols-5 sm:grid-cols-10 md:grid-cols-[repeat(15,minmax(0,1fr))] gap-2 min-w-[300px]">
            {daySlots.map((slot) => {
              const bgStyle =
                slot.hours >= 16
                  ? 'bg-lamp text-lamp-ink'
                  : slot.hours >= 8
                    ? 'bg-lamp/65 text-ink'
                    : slot.hours > 0
                      ? 'bg-lamp/30 text-ink'
                      : 'bg-line text-faint';
              return (
                <div
                  key={slot.key}
                  className={`py-2 rounded-xl flex flex-col items-center justify-center text-center select-none ${bgStyle} ${
                    slot.isToday ? 'ring-2 ring-tide-text ring-offset-2 ring-offset-ground' : ''
                  }`}
                  title={`${slot.dateStr}: ${slot.hours.toFixed(1)} hrs clean`}
                >
                  <span className="text-[10px] opacity-80">{slot.dayName}</span>
                  <span className="text-sm font-semibold tabular-nums leading-tight">{slot.dayNum}</span>
                  <span className="text-[10px] tabular-nums">{slot.hours > 0 ? `${slot.hours.toFixed(0)}h` : '-'}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
