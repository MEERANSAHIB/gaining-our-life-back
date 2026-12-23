import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../api/client';
import {
  MILESTONES,
  formatDateTimeReadable,
  formatDurationCompact,
} from '../lib/constants';
import { decryptNote } from '../lib/e2ee';
import type { JournalEntry, JournalInsightsResponse, LapRecord } from '../types/detox';

const MOOD_EMOJIS: Record<number, string> = {
  1: '😞',
  2: '😕',
  3: '😐',
  4: '🙂',
  5: '😄',
};

interface JournalViewProps {
  laps: LapRecord[];
  longestOverallMs: number;
  isAuthenticated: boolean;
  userId: string | null;
  e2eeConfigured: boolean;
  e2eeDek: CryptoKey | null;
  journalRefreshTick: number;
  onDeleteLap: (lapId: string) => Promise<void>;
  onOpenCheckIn: (entry?: JournalEntry | null, decryptedNote?: string | null) => void;
  onOpenAuth: () => void;
  onOpenE2ee: () => void;
  onToast: (msg: string) => void;
}

export function JournalView({
  laps,
  longestOverallMs,
  isAuthenticated,
  userId,
  e2eeConfigured,
  e2eeDek,
  journalRefreshTick,
  onDeleteLap,
  onOpenCheckIn,
  onOpenAuth,
  onOpenE2ee,
  onToast,
}: JournalViewProps): React.ReactElement {
  const [section, setSection] = useState<'laps' | 'checkins'>('laps');
  const [searchQuery, setSearchQuery] = useState('');
  const [bucketFilter, setBucketFilter] = useState('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [insights, setInsights] = useState<JournalInsightsResponse | null>(null);
  const [decryptedNotes, setDecryptedNotes] = useState<Record<string, string>>({});
  const [confirmDeleteDay, setConfirmDeleteDay] = useState<string | null>(null);

  const loadCheckIns = useCallback(async () => {
    if (!isAuthenticated) {
      setEntries([]);
      setInsights(null);
      setDecryptedNotes({});
      return;
    }
    try {
      const [list, ins] = await Promise.all([
        api.listJournalEntries(),
        api.getJournalInsights().catch(() => null),
      ]);
      setEntries(list);
      setInsights(ins);
    } catch {
      // keep existing entries on transient error
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (section === 'checkins') void loadCheckIns();
  }, [section, journalRefreshTick, loadCheckIns]);

  useEffect(() => {
    if (!e2eeDek || !userId || entries.length === 0) {
      setDecryptedNotes({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (!entry.note_ciphertext) continue;
        try {
          next[entry.day] = await decryptNote(e2eeDek, userId, entry.day, entry.note_ciphertext);
        } catch {
          // leave unreadable entry locked
        }
      }
      if (!cancelled) setDecryptedNotes(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [e2eeDek, userId, entries]);

  const handleDeleteCheckIn = async (day: string): Promise<void> => {
    if (confirmDeleteDay !== day) {
      setConfirmDeleteDay(day);
      window.setTimeout(() => setConfirmDeleteDay((cur) => (cur === day ? null : cur)), 3500);
      return;
    }
    setConfirmDeleteDay(null);
    try {
      await api.deleteJournalEntry(day);
      setEntries((prev) => prev.filter((e) => e.day !== day));
      onToast('Check-in deleted.');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not delete check-in.');
    }
  };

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
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="tablist" aria-label="Journal sections">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'laps'}
            onClick={() => setSection('laps')}
            className={`px-4 py-2 rounded-full text-sm font-medium border transition ${
              section === 'laps'
                ? 'border-lamp bg-surface text-ink'
                : 'border-line text-mute hover:border-faint'
            }`}
          >
            Laps ({laps.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'checkins'}
            onClick={() => setSection('checkins')}
            className={`px-4 py-2 rounded-full text-sm font-medium border transition ${
              section === 'checkins'
                ? 'border-lamp bg-surface text-ink'
                : 'border-line text-mute hover:border-faint'
            }`}
          >
            Check-ins
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAuthenticated && (
            <button
              type="button"
              onClick={onOpenE2ee}
              className="btn btn-quiet btn-sm !text-xs"
            >
              {e2eeDek ? '🔓 Encrypted' : e2eeConfigured ? '🔒 Unlock notes' : 'Encrypt notes'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenCheckIn(null, null)}
            className="btn btn-lamp btn-sm"
          >
            Daily check-in
          </button>
        </div>
      </div>

      {section === 'checkins' ? (
        <div className="space-y-8">
          {!isAuthenticated ? (
            <div className="well p-6 space-y-4 max-w-xl">
              <h2 className="title !text-[1.6rem]">Daily check-ins</h2>
              <p className="text-sm text-mute">
                Sign in to save daily mood, energy, sleep, and private notes (with optional
                end-to-end encryption).
              </p>
              <button type="button" onClick={onOpenAuth} className="btn btn-lamp btn-sm">
                Sign in
              </button>
            </div>
          ) : (
            <>
              <section className="well p-5 sm:p-6 space-y-3">
                <h2 className="text-lg font-semibold text-ink">What predicts your good laps</h2>
                {insights && insights.insights.length > 0 ? (
                  <ul className="space-y-2 text-sm text-ink">
                    {insights.insights.map((ins) => (
                      <li key={ins.factor} className="flex items-start gap-2">
                        <span className="dot bg-lamp mt-2 shrink-0" />
                        <span>
                          {ins.summary}{' '}
                          <span className="text-faint text-xs tabular-nums">(ρ={ins.rho})</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-mute">
                    {insights && insights.total_entries > 0
                      ? `${insights.total_entries} check-in${insights.total_entries === 1 ? '' : 's'} logged so far. Patterns appear after 14+ overlapping days with a strong correlation.`
                      : 'Log your first daily check-in to start tracking mood, energy, and sleep against your laps.'}
                  </p>
                )}
              </section>

              <section className="space-y-4">
                {entries.length === 0 ? (
                  <div className="py-4 max-w-[48ch]">
                    <p className="font-semibold text-ink">No check-ins yet</p>
                    <p className="text-mute text-sm mt-1">
                      Tap &ldquo;Daily check-in&rdquo; above for a quick 20-second reflection.
                    </p>
                  </div>
                ) : (
                  entries.map((entry) => {
                    const decrypted = decryptedNotes[entry.day];
                    const hasCipher = Boolean(entry.note_ciphertext);
                    const confirming = confirmDeleteDay === entry.day;
                    return (
                      <article key={entry.id} className="well p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-3">
                            <span className="text-2xl" aria-hidden="true">
                              {MOOD_EMOJIS[entry.mood] ?? '😐'}
                            </span>
                            <div>
                              <h3 className="font-semibold text-ink">{entry.day}</h3>
                              <p className="text-xs text-mute tabular-nums">
                                Mood {entry.mood}/5
                                {entry.energy !== null ? ` · Energy ${entry.energy}/5` : ''}
                                {entry.sleep_hours !== null ? ` · ${entry.sleep_hours}h sleep` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => onOpenCheckIn(entry, decrypted ?? null)}
                              className="link-btn text-xs"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCheckIn(entry.day)}
                              className={`${confirming ? 'text-ember-text font-semibold underline text-xs' : 'link-btn text-xs'}`}
                            >
                              {confirming ? 'Tap again to delete' : 'Delete'}
                            </button>
                          </div>
                        </div>

                        {entry.tags && entry.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {entry.tags.map((t) => (
                              <span key={t} className="tag">
                                {t}
                              </span>
                            ))}
                          </div>
                        )}

                        {hasCipher ? (
                          decrypted ? (
                            <p className="text-sm text-ink border-l-2 border-lamp pl-3 whitespace-pre-wrap">
                              {decrypted}
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={onOpenE2ee}
                              className="text-xs text-tide-text underline"
                            >
                              🔒 Encrypted note — unlock journal to read
                            </button>
                          )
                        ) : entry.note ? (
                          <p className="text-sm text-mute border-l-2 border-line pl-3 whitespace-pre-wrap">
                            {entry.note}
                          </p>
                        ) : null}

                        {entry.sentiment !== null && (
                          <p className="text-xs text-faint">
                            Sentiment: {entry.sentiment > 0.2 ? 'Positive' : entry.sentiment < -0.2 ? 'Heavy' : 'Mixed'}
                            {entry.emotions && entry.emotions.length > 0
                              ? ` · ${entry.emotions.join(', ')}`
                              : ''}
                          </p>
                        )}
                      </article>
                    );
                  })
                )}
              </section>
            </>
          )}
        </div>
      ) : (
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
      )}
    </div>
  );
}
