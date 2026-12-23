import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { UrgeEvent } from '../types/detox';

interface BlockedAttemptsCardProps {
  isAuthenticated: boolean;
}

function shortPkg(pkg: string | null): string {
  if (!pkg) return 'Unknown app';
  return pkg.split('.').pop() || pkg;
}

export function BlockedAttemptsCard({
  isAuthenticated,
}: BlockedAttemptsCardProps): React.ReactElement | null {
  const [events, setEvents] = useState<UrgeEvent[]>([]);

  useEffect(() => {
    if (!isAuthenticated) {
      setEvents([]);
      return;
    }
    let active = true;
    void api
      .listUrges()
      .then((all) => {
        if (active) setEvents(all.filter((e) => e.source === 'blocker'));
      })
      .catch(() => {
        if (active) setEvents([]);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (!isAuthenticated || events.length === 0) return null;

  const defeated = events.filter((e) => e.outcome === 'defeated').length;
  const gaveIn = events.filter((e) => e.outcome === 'gave_in').length;
  const rate = Math.round((defeated / events.length) * 100);

  const byPkg = new Map<string, { defeated: number; gaveIn: number }>();
  for (const ev of events) {
    const key = shortPkg(ev.package);
    const cur = byPkg.get(key) || { defeated: 0, gaveIn: 0 };
    if (ev.outcome === 'defeated') cur.defeated += 1;
    else if (ev.outcome === 'gave_in') cur.gaveIn += 1;
    byPkg.set(key, cur);
  }
  const rows = Array.from(byPkg.entries())
    .sort((a, b) => b[1].defeated + b[1].gaveIn - (a[1].defeated + a[1].gaveIn))
    .slice(0, 5);

  return (
    <section className="rule-top pt-8">
      <h2 className="title !text-[1.8rem]">Blocked attempts</h2>
      <p className="lede mt-2">
        Times Focus Guard caught an app launch during a lap and gave you a pause.
      </p>

      <div className="mt-6 well p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-3 gap-4">
          <div>
            <div className="stat-num !text-tide-text">{defeated}</div>
            <div className="text-xs text-mute mt-1">Walked away</div>
          </div>
          <div>
            <div className="stat-num !text-ember-text">{gaveIn}</div>
            <div className="text-xs text-mute mt-1">Opened anyway</div>
          </div>
          <div>
            <div className="stat-num !text-lamp-text">{rate}%</div>
            <div className="text-xs text-mute mt-1">Hold rate</div>
          </div>
        </div>

        <div className="space-y-2.5">
          {rows.map(([label, counts]) => {
            const total = counts.defeated + counts.gaveIn;
            const pct = total > 0 ? Math.round((counts.defeated / total) * 100) : 0;
            return (
              <div key={label} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink font-medium capitalize">{label}</span>
                  <span className="text-xs text-mute tabular-nums">
                    {counts.defeated} held / {counts.gaveIn} opened
                  </span>
                </div>
                <div className="meter" role="presentation">
                  <div style={{ width: `${Math.max(4, pct)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
