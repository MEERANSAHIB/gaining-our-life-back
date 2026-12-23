import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface RiskWindow {
  bin: number;
  label: string;
  score: number;
}

interface RiskProfileData {
  model_version: string;
  heatmap: number[];
  top_windows: RiskWindow[];
  metrics: { cold_start?: boolean; n_laps?: number; min_laps_required?: number };
}

interface RiskHeatmapProps {
  isAuthenticated: boolean;
}

function colorForIntensity(ratio: number): string {
  // Colour-blind-safe sequential night -> gold scale.
  if (ratio <= 0.05) return 'rgb(var(--c-surface))';
  if (ratio < 0.35) return 'rgba(242, 190, 74, 0.25)';
  if (ratio < 0.65) return 'rgba(242, 190, 74, 0.55)';
  return 'rgba(242, 190, 74, 0.92)';
}

export function RiskHeatmap({ isAuthenticated }: RiskHeatmapProps): React.ReactElement | null {
  const [data, setData] = useState<RiskProfileData | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setData(null);
      return;
    }
    let active = true;
    void api
      .getRiskProfile()
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (!isAuthenticated || !data) return null;

  const coldStart = Boolean(data.metrics?.cold_start);
  const maxVal = Math.max(0.0001, ...data.heatmap);

  return (
    <section className="rule-top pt-8">
      <h2 className="title !text-[1.8rem]">Relapse risk map</h2>
      <p className="lede mt-2">
        Exposure-adjusted hazard across all 168 hours of the week (in your local timezone).
      </p>

      <div className="mt-6 well p-5 sm:p-6 space-y-5">
        {coldStart ? (
          <p className="text-sm text-mute">
            Need a few more laps to learn your weekly patterns ({data.metrics.n_laps ?? 0}/
            {data.metrics.min_laps_required ?? 5} laps logged).
          </p>
        ) : (
          <>
            {data.top_windows.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {data.top_windows.map((w) => (
                  <span
                    key={w.bin}
                    className="text-xs font-semibold px-3 py-1 rounded-full border border-lamp text-lamp-text"
                  >
                    {w.label}
                  </span>
                ))}
              </div>
            )}

            <div className="overflow-x-auto">
              <svg
                viewBox="0 0 320 120"
                className="w-full min-w-[280px] h-auto"
                role="img"
                aria-label="7 by 24 weekly relapse risk heatmap"
              >
                {DAYS.map((day, dIdx) => (
                  <g key={day}>
                    <text
                      x={2}
                      y={dIdx * 15 + 11}
                      fill="rgb(var(--c-mute))"
                      fontSize="8"
                    >
                      {day}
                    </text>
                    {Array.from({ length: 24 }, (_, h) => {
                      const val = data.heatmap[dIdx * 24 + h] ?? 0;
                      const ratio = val / maxVal;
                      return (
                        <rect
                          key={h}
                          x={26 + h * 12}
                          y={dIdx * 15 + 2}
                          width={10}
                          height={11}
                          rx={2}
                          fill={colorForIntensity(ratio)}
                        >
                          <title>{`${day} ${String(h).padStart(2, '0')}:00 — risk ${val.toFixed(3)}`}</title>
                        </rect>
                      );
                    })}
                  </g>
                ))}
              </svg>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
