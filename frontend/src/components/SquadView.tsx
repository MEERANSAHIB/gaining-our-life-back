import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '../api/client';
import { formatDurationCompact } from '../lib/constants';
import type {
  CheerPreset,
  ShareLevel,
  SquadEventItem,
  SquadStatus,
  SquadSummary,
} from '../types/detox';

const CHEER_PRESETS: CheerPreset[] = [
  'Proud of you',
  'Keep going',
  "You've got this",
  'One more hour',
];

const SHARE_LABELS: { value: ShareLevel; label: string }[] = [
  { value: 'time', label: 'Lap time only' },
  { value: 'relapses', label: '+ relapses today' },
  { value: 'urges', label: '+ urge count' },
];

interface SquadViewProps {
  isAuthenticated: boolean;
  currentUserId: string | null;
  nowMs: number;
  onOpenAuth: () => void;
  onToast: (msg: string) => void;
}

export function SquadView({
  isAuthenticated,
  currentUserId,
  nowMs,
  onOpenAuth,
  onToast,
}: SquadViewProps): React.ReactElement {
  const [squads, setSquads] = useState<SquadSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusData, setStatusData] = useState<SquadStatus | null>(null);
  const [feed, setFeed] = useState<SquadEventItem[]>([]);
  const [newName, setNewName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSquads = useCallback(async () => {
    if (!isAuthenticated) {
      setSquads([]);
      setSelectedId(null);
      setStatusData(null);
      return;
    }
    try {
      const list = await api.listSquads();
      setSquads(list);
      setSelectedId((prev) => prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null);
    } catch {
      // Keep current list on transient error.
    }
  }, [isAuthenticated]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const [st, fd] = await Promise.all([api.getSquadStatus(id), api.getSquadFeed(id)]);
      setStatusData(st);
      setFeed(fd);
    } catch {
      // Non-fatal during polling.
    }
  }, []);

  useEffect(() => {
    void loadSquads();
  }, [loadSquads]);

  useEffect(() => {
    if (!selectedId || !isAuthenticated) return;
    void loadDetail(selectedId);
    const id = window.setInterval(() => void loadDetail(selectedId), 20_000);
    return () => window.clearInterval(id);
  }, [selectedId, isAuthenticated, loadDetail]);

  const handleCreate = async (): Promise<void> => {
    if (newName.trim().length < 2) {
      onToast('Pick a squad name (at least 2 characters).');
      return;
    }
    setBusy(true);
    try {
      const created = await api.createSquad(newName.trim());
      setNewName('');
      await loadSquads();
      setSelectedId(created.id);
      onToast(`Created "${created.name}". Code: ${created.invite_code}`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not create squad.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (): Promise<void> => {
    if (joinCode.trim().length !== 6) {
      onToast('Enter the 6-character invite code.');
      return;
    }
    setBusy(true);
    try {
      const joined = await api.joinSquad(joinCode.trim().toUpperCase());
      setJoinCode('');
      await loadSquads();
      setSelectedId(joined.id);
      onToast(`Joined "${joined.name}".`);
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Could not join squad.');
    } finally {
      setBusy(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="space-y-6 max-w-2xl">
        <h2 className="title">Squad</h2>
        <div className="well p-6 space-y-4">
          <p className="text-sm text-mute">
            Sign in to create or join a small accountability pod (2–8 people). Journals, triggers,
            and notes are never shared.
          </p>
          <button type="button" onClick={onOpenAuth} className="btn btn-lamp btn-sm">
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10 max-w-4xl">
      <div>
        <h2 className="title">Squad</h2>
        <p className="lede mt-2">
          Quiet accountability with 2–8 friends. No free-text feed — only lap times, cheers, and
          gentle nudges.
        </p>
      </div>

      <section className="grid sm:grid-cols-2 gap-4">
        <div className="well p-5 space-y-3">
          <h3 className="text-sm font-semibold text-ink">Create a squad</h3>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={40}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Morning Crew"
              className="field flex-1"
            />
            <button type="button" disabled={busy} onClick={handleCreate} className="btn btn-lamp btn-sm">
              Create
            </button>
          </div>
        </div>
        <div className="well p-5 space-y-3">
          <h3 className="text-sm font-semibold text-ink">Join with invite code</h3>
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="AB12CD"
              className="field flex-1 uppercase tracking-widest"
            />
            <button type="button" disabled={busy} onClick={handleJoin} className="btn btn-quiet btn-sm">
              Join
            </button>
          </div>
        </div>
      </section>

      {squads.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {squads.map((sq) => (
            <button
              key={sq.id}
              type="button"
              onClick={() => setSelectedId(sq.id)}
              className={`px-4 py-2 rounded-full text-sm font-medium border transition ${
                selectedId === sq.id
                  ? 'border-lamp bg-surface text-ink'
                  : 'border-line text-mute hover:border-faint'
              }`}
            >
              {sq.name} ({sq.member_count})
            </button>
          ))}
        </div>
      )}

      {statusData && (
        <section className="well p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-xl font-bold text-ink">{statusData.name}</h3>
              <p className="text-xs text-mute mt-1">
                Invite code:{' '}
                <strong className="text-ink tracking-widest">{statusData.invite_code}</strong>
                {' · '}Squad streak:{' '}
                <strong className="text-lamp-text">{statusData.streak_days}d</strong>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(statusData.invite_url);
                  onToast('Invite link copied.');
                }}
                className="btn btn-quiet btn-sm"
              >
                Copy invite link
              </button>
              <button
                type="button"
                onClick={() => {
                  void api.leaveSquad(statusData.id).then(() => {
                    onToast('Left squad.');
                    void loadSquads();
                  });
                }}
                className="btn btn-quiet btn-sm text-ember-text"
              >
                Leave
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {statusData.members.map((m) => {
              const elapsed =
                m.accumulated_ms +
                (m.is_running && m.current_lap_start_ms
                  ? Math.max(0, nowMs - m.current_lap_start_ms)
                  : 0);
              const isMe = m.user_id === currentUserId;
              return (
                <div
                  key={m.user_id}
                  className="rounded-2xl border border-line p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-ink">{m.display_name}</span>
                      {m.role === 'owner' && (
                        <span className="text-[10px] uppercase tracking-wider text-lamp-text">
                          Owner
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-mute tabular-nums mt-0.5">
                      {m.is_running ? formatDurationCompact(elapsed) : 'Idle'}
                      {m.relapses_today !== null && m.relapses_today !== undefined
                        ? ` · ${m.relapses_today} slips today`
                        : ''}
                      {m.urges_defeated !== null && m.urges_defeated !== undefined
                        ? ` · ${m.urges_defeated} urges surfed`
                        : ''}
                    </p>
                  </div>

                  {isMe ? (
                    <select
                      aria-label="Privacy share level"
                      value={m.share_level}
                      onChange={(e) => {
                        const lvl = e.target.value as ShareLevel;
                        void api.updateMySquadPrefs(statusData.id, lvl).then(() => {
                          onToast('Share level updated.');
                          void loadDetail(statusData.id);
                        });
                      }}
                      className="field text-xs py-1.5"
                    >
                      {SHARE_LABELS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void api
                            .cheerSquadMember(statusData.id, m.user_id, CHEER_PRESETS[0])
                            .then(() => {
                              onToast(`Cheered ${m.display_name}!`);
                              void loadDetail(statusData.id);
                            });
                        }}
                        className="btn btn-quiet btn-sm !text-xs"
                      >
                        Cheer
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void api
                            .nudgeSquadMember(statusData.id, m.user_id)
                            .then(() => {
                              onToast(`Sent nudge to ${m.display_name}.`);
                              void loadDetail(statusData.id);
                            })
                            .catch((err) => {
                              onToast(err instanceof ApiError ? err.message : 'Already nudged today.');
                            });
                        }}
                        className="btn btn-quiet btn-sm !text-xs"
                      >
                        Nudge
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {feed.length > 0 && (
            <div className="pt-2 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-faint">
                Recent activity
              </h4>
              <ul className="space-y-1.5 text-sm text-mute">
                {feed.slice(0, 10).map((ev) => (
                  <li key={ev.id}>
                    <strong className="text-ink">{ev.actor_name}</strong>{' '}
                    {ev.kind === 'cheer'
                      ? `cheered ${ev.target_name || 'squad'}: "${String(ev.payload.preset || '')}"`
                      : ev.kind === 'nudge'
                        ? `nudged ${ev.target_name || 'squad'}`
                        : ev.kind === 'joined'
                          ? 'joined the squad'
                          : 'created the squad'}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
