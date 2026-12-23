"""Deterministic timer event fold reducer matching frontend/src/lib/timerReducer.ts (F8)."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class FoldedTimerState:
    is_running: bool
    current_lap_start_ms: int | None
    accumulated_ms: int
    streak_initial_start_ms: int | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_running": self.is_running,
            "current_lap_start_ms": self.current_lap_start_ms,
            "accumulated_ms": self.accumulated_ms,
            "streak_initial_start_ms": self.streak_initial_start_ms,
        }


def fold_timer_events(events: Iterable[dict[str, Any]]) -> FoldedTimerState:
    """Fold start/reset/backdate/pause events deterministically sorted by (at_ms, id)."""
    ordered = sorted(events, key=lambda e: (int(e["at_ms"]), str(e["id"])))
    is_running = False
    current_lap_start_ms: int | None = None
    accumulated_ms = 0
    streak_initial_start_ms: int | None = None

    for ev in ordered:
        kind = str(ev["kind"])
        at_ms = int(ev["at_ms"])
        payload = ev.get("payload") or {}

        if kind == "start":
            if not is_running:
                if streak_initial_start_ms is None:
                    streak_initial_start_ms = at_ms
                current_lap_start_ms = at_ms
                is_running = True
        elif kind == "pause":
            if is_running and current_lap_start_ms is not None:
                accumulated_ms += max(0, at_ms - current_lap_start_ms)
                current_lap_start_ms = None
                is_running = False
        elif kind == "reset":
            is_running = True
            current_lap_start_ms = at_ms
            accumulated_ms = 0
            streak_initial_start_ms = at_ms
        elif kind == "backdate":
            raw_start = payload.get("start_time_ms") if isinstance(payload, dict) else None
            chosen = int(raw_start) if raw_start is not None else at_ms
            is_running = True
            current_lap_start_ms = chosen
            accumulated_ms = 0
            streak_initial_start_ms = chosen

    return FoldedTimerState(
        is_running=is_running,
        current_lap_start_ms=current_lap_start_ms,
        accumulated_ms=accumulated_ms,
        streak_initial_start_ms=streak_initial_start_ms,
    )
