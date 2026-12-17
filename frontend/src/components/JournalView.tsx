import React, { useState } from 'react';
import {
  MILESTONES,
  formatDateTimeReadable,
  formatDurationCompact,
} from '../lib/constants';
import type { LapRecord } from '../types/detox';

interface JournalViewProps {
  laps: LapRecord[];
  longestOverallMs: number;
  onDeleteLap: (lapId: string) => Promise<void>;
}

export function JournalView({
  laps,
  longestOverallMs,
  onDeleteLap,
}: JournalViewProps): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [bucketFilter, setBucketFilter] = useState('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const longestHours = longestOverallMs / 3600000;
  const query = searchQuery.trim().toLowerCase();

  const numberedLaps = laps.map((lap, idx) => ({
    ...lap,
    lapNumber: laps.length - idx,
  }));

  const filtered = numberedLaps.filter((lap) => {
    if (bucketFilter !== 'ALL' && lap.time_of_day_bucket !== bucketFilter) return false;
    if (!query) return true;
    const haystack = [
      lap.platform,
      ...(lap.triggers || []),
      lap.what_happened_before,
      lap.feeling_before,
      lap.feeling_before_note,
      lap.feeling_after,
      lap.feeling_after_note,
      lap.time_of_day_bucket,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  const handleDeleteTap = async (lapId: string): Promise<void> => {
    if (confirmDeleteId !== lapId) {
      setConfirmDeleteId(lapId);
      window.setTimeout(() => setConfirmDeleteId((cur) => (cur === lapId ? null : cur)), 3500);
      return;
    }
    setConfirmDeleteId(null);
    await onDeleteLap(lapId);
  };

  return (
    <div className="space-y-14">
      <section>
        <h2 className="title">Milestones</h2>
        <p className="lede mt-2">Unlocked by your longest single lap.</p>
        <div className="mt-7 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-6 gap-y-8">
          {MILESTONES.map((m) => {
            const isUnlocked = longestHours >= m.targetHours;
            const pct = Math.min(100, Math.round((longestHours / m.targetHours) * 100));
            const days = m.targetHours >= 48 ? Math.round(m.targetHours / 24) : null;
            const big = days ? `${days}d` : `${m.targetHours}h`;
            return (
              <div key={m.id} className={isUnlocked ? '' : 'opacity-80'}>
                <div className={`numeral text-[3rem] ${isUnlocked ? 'text-lamp-text' : 'text-faint'}`}>
                  {big}
                </div>
                <div className="text-ink font-semibold mt-2">{m.title}</div>
                <div className="text-mute text-sm">{m.desc}</div>
                {isUnlocked ? (
                  <div className="status status-live mt-2">
                    <span className="dot" />
                    Unlocked
                  </div>
                ) : (
                  <>
                    <div className="meter mt-3">
                      <div style={{ width: `${pct}%` }} />
                    </div>
                    <div className="text-mute text-sm mt-1.5 tabular-nums">
                      {(m.targetHours - longestHours).toFixed(1)}h to go
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="rule-top pt-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div>
            <h2 className="title !text-[1.8rem]">Lap history</h2>
            <p className="lede mt-2">Every finished lap, with the reflection you wrote after it.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="sr-only" htmlFor="searchLapsInput">
              Search laps
            </label>
            <input
              id="searchLapsInput"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search triggers, feelings, notes"
              className="field w-full sm:w-64"
            />
            <label className="sr-only" htmlFor="filterTimeBucketSelect">
              Filter by time of day
            </label>
            <select
              id="filterTimeBucketSelect"
              value={bucketFilter}
              onChange={(e) => setBucketFilter(e.target.value)}
              className="field w-full sm:w-auto"
            >
              <option value="ALL">Any time of day</option>
              <option value="Morning">Morning (6am to 12pm)</option>
              <option value="Afternoon">Afternoon (12pm to 5pm)</option>
              <option value="Evening">Evening (5pm to 10pm)</option>
              <option value="Late Night">Late night (10pm to 6am)</option>
            </select>
          </div>
        </div>

        <div className="mt-8 rail space-y-9">
          {filtered.length === 0 ? (
            <div className="py-6 max-w-[48ch]">
              <p className="font-semibold text-ink">
                {laps.length === 0 ? 'No laps in your journal yet' : 'No laps match this search'}
              </p>
              <p className="text-mute text-sm mt-1">
                {laps.length === 0
                  ? 'When you slip, save a reflection and it will appear here. Or open Patterns and fill in sample data.'
                  : 'Try a different word, or set the time of day back to any.'}
              </p>
            </div>
          ) : (
            filtered.map((lap) => {
              const confirming = confirmDeleteId === lap.id;
              return (
                <article key={lap.id} className="rail-item">
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <h4 className="numeral text-ink text-[2rem]">Lap {lap.lapNumber}</h4>
                    <span className="text-lamp-text font-semibold tabular-nums">
                      {formatDurationCompact(lap.duration_ms)} clean{' '}
                      <span className="text-mute font-normal">({Number(lap.hours_avoided || 0).toFixed(2)} hrs)</span>
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mute">
                    <span>{formatDateTimeReadable(lap.relapsed_at_ms)}</span>
                    <span className="tag">{lap.time_of_day_bucket || 'Day'}</span>
                    <span className="tag">{lap.platform || 'Social media'}</span>
                    {lap.relapse_duration && (
                      <span className="tag tag-ember">Scrolled {lap.relapse_duration}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteTap(lap.id)}
                      className={`${confirming ? 'text-ember-text font-semibold underline' : 'link-btn'} ml-auto`}
                    >
                      {confirming ? 'Tap again to delete' : 'Delete'}
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4 text-[0.95rem]">
                    <div className="space-y-2.5">
                      <div className="text-ink font-semibold">What set it off</div>
                      {lap.triggers && lap.triggers.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {lap.triggers.map((t) => (
                            <span key={t} className="tag tag-ember">
                              {t}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-mute">No trigger chosen</p>
                      )}
                      {lap.what_happened_before && (
                        <p className="text-mute border-l-2 border-line pl-3">
                          {lap.what_happened_before}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-ink font-semibold">How it felt</div>
                      <p className="text-mute">
                        <span className="text-ink">{lap.feeling_before || 'Not noted'}</span> before,{' '}
                        <span className="text-ink">{lap.feeling_after || 'not noted'}</span> after
                      </p>
                      {(lap.feeling_before_note || lap.feeling_after_note || lap.next_time_plan) && (
                        <div className="text-mute space-y-1">
                          {lap.feeling_before_note && (
                            <p>
                              <span className="text-ink font-semibold">Before:</span> {lap.feeling_before_note}
                            </p>
                          )}
                          {lap.feeling_after_note && (
                            <p>
                              <span className="text-ink font-semibold">After:</span> {lap.feeling_after_note}
                            </p>
                          )}
                          {lap.next_time_plan && (
                            <p>
                              <span className="text-lamp-text font-semibold">Next time:</span> {lap.next_time_plan}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
