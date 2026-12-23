package com.gainingourlifeback.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Pure Java session builder turning UsageStats events into merged sessions and daily totals (F1).
 *
 * Zero Android imports so it can be unit-tested directly with JUnit.
 */
public final class UsageSessionizer {

    public static final long MERGE_GAP_MS = 5_000L;

    public static final class RawEvent {
        public final String pkg;
        public final long timestampMs;
        public final boolean resumed;

        public RawEvent(String pkg, long timestampMs, boolean resumed) {
            this.pkg = pkg;
            this.timestampMs = timestampMs;
            this.resumed = resumed;
        }
    }

    public static final class Session {
        public final String pkg;
        public final long startMs;
        public final long endMs;

        public Session(String pkg, long startMs, long endMs) {
            this.pkg = pkg;
            this.startMs = startMs;
            this.endMs = endMs;
        }

        public long durationMs() {
            return Math.max(0L, endMs - startMs);
        }
    }

    public static final class DailyTotal {
        public final String day;
        public final String pkg;
        public long foregroundMs;
        public int opens;

        public DailyTotal(String day, String pkg, long foregroundMs, int opens) {
            this.day = day;
            this.pkg = pkg;
            this.foregroundMs = foregroundMs;
            this.opens = opens;
        }
    }

    private UsageSessionizer() {}

    /** Pair resumed/paused events per package, clip to window, and merge gaps under 5s. */
    public static List<Session> buildSessions(
        List<RawEvent> rawEvents,
        Set<String> trackedPackages,
        long windowStartMs,
        long windowEndMs
    ) {
        List<RawEvent> filtered = new ArrayList<>();
        for (RawEvent ev : rawEvents) {
            if (ev == null || ev.pkg == null) continue;
            if (trackedPackages != null && !trackedPackages.contains(ev.pkg)) continue;
            if (ev.timestampMs < windowStartMs || ev.timestampMs > windowEndMs) continue;
            filtered.add(ev);
        }
        filtered.sort(Comparator.comparingLong(e -> e.timestampMs));

        Map<String, Long> activeStart = new HashMap<>();
        Map<String, List<Session>> perPkg = new HashMap<>();

        for (RawEvent ev : filtered) {
            if (ev.resumed) {
                activeStart.putIfAbsent(ev.pkg, ev.timestampMs);
            } else {
                Long started = activeStart.remove(ev.pkg);
                if (started != null && ev.timestampMs > started) {
                    perPkg.computeIfAbsent(ev.pkg, k -> new ArrayList<>())
                        .add(new Session(ev.pkg, started, ev.timestampMs));
                }
            }
        }
        // Close any still-open sessions at windowEndMs.
        for (Map.Entry<String, Long> entry : activeStart.entrySet()) {
            long started = entry.getValue();
            if (windowEndMs > started) {
                perPkg.computeIfAbsent(entry.getKey(), k -> new ArrayList<>())
                    .add(new Session(entry.getKey(), started, windowEndMs));
            }
        }

        List<Session> merged = new ArrayList<>();
        for (List<Session> list : perPkg.values()) {
            list.sort(Comparator.comparingLong(s -> s.startMs));
            Session cur = null;
            for (Session s : list) {
                if (cur == null) {
                    cur = s;
                } else if (s.startMs - cur.endMs < MERGE_GAP_MS) {
                    cur = new Session(cur.pkg, cur.startMs, Math.max(cur.endMs, s.endMs));
                } else {
                    merged.add(cur);
                    cur = s;
                }
            }
            if (cur != null) merged.add(cur);
        }
        merged.sort(Comparator.comparingLong(s -> s.startMs));
        return merged;
    }

    /** Split sessions across local midnight and aggregate foreground ms + open counts per day/app. */
    public static List<DailyTotal> toDailyTotals(List<Session> sessions, ZoneId zone) {
        Map<String, DailyTotal> totals = new HashMap<>();
        for (Session s : sessions) {
            if (s.endMs <= s.startMs) continue;
            long cursor = s.startMs;
            boolean firstSlice = true;
            while (cursor < s.endMs) {
                LocalDate localDate = Instant.ofEpochMilli(cursor).atZone(zone).toLocalDate();
                long nextMidnightMs =
                    localDate.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli();
                long sliceEnd = Math.min(s.endMs, nextMidnightMs);
                long delta = Math.max(0L, sliceEnd - cursor);
                String dayStr = localDate.toString();
                String key = dayStr + "|" + s.pkg;
                DailyTotal dt = totals.get(key);
                if (dt == null) {
                    dt = new DailyTotal(dayStr, s.pkg, 0L, 0);
                    totals.put(key, dt);
                }
                dt.foregroundMs += delta;
                if (firstSlice) {
                    dt.opens += 1;
                    firstSlice = false;
                }
                cursor = Math.max(sliceEnd, cursor + 1L);
            }
        }
        List<DailyTotal> out = new ArrayList<>(totals.values());
        out.sort(Comparator.comparing((DailyTotal d) -> d.day).thenComparing(d -> d.pkg));
        return out;
    }
}
