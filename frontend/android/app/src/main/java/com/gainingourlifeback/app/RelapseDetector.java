package com.gainingourlifeback.app;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Pure Java rolling 30-minute relapse detector (F1).
 *
 * Fires at most once per lap (keyed by lapStartMs) when tracked-app foreground usage
 * exceeds graceMinutes inside any rolling 30-minute window since the lap started.
 */
public final class RelapseDetector {

    public static final long ROLLING_WINDOW_MS = 30L * 60L * 1000L;

    public static final class Detection {
        public final String pkg;
        public final long candidateRelapsedAtMs;
        public final long totalUsageMs;

        public Detection(String pkg, long candidateRelapsedAtMs, long totalUsageMs) {
            this.pkg = pkg;
            this.candidateRelapsedAtMs = candidateRelapsedAtMs;
            this.totalUsageMs = totalUsageMs;
        }
    }

    private RelapseDetector() {}

    public static Detection evaluate(
        List<UsageSessionizer.Session> sessions,
        boolean lapRunning,
        long lapStartMs,
        long lastAlertedLapStartMs,
        int graceMinutes,
        String autoRelapseMode
    ) {
        if (!lapRunning || lapStartMs <= 0L) return null;
        if ("off".equals(autoRelapseMode)) return null;
        if (lastAlertedLapStartMs == lapStartMs) return null;

        long thresholdMs = Math.max(0L, graceMinutes) * 60L * 1000L;
        List<UsageSessionizer.Session> clipped = new ArrayList<>();
        for (UsageSessionizer.Session s : sessions) {
            if (s.endMs <= lapStartMs) continue;
            long start = Math.max(s.startMs, lapStartMs);
            if (s.endMs > start) {
                clipped.add(new UsageSessionizer.Session(s.pkg, start, s.endMs));
            }
        }
        if (clipped.isEmpty()) return null;
        clipped.sort(Comparator.comparingLong(s -> s.startMs));

        for (UsageSessionizer.Session anchor : clipped) {
            long winEnd = anchor.startMs + ROLLING_WINDOW_MS;
            long sum = 0L;
            Map<String, Long> perPkg = new HashMap<>();
            for (UsageSessionizer.Session s : clipped) {
                if (s.startMs >= winEnd) break;
                if (s.endMs <= anchor.startMs) continue;
                long oStart = Math.max(anchor.startMs, s.startMs);
                long oEnd = Math.min(winEnd, s.endMs);
                long delta = Math.max(0L, oEnd - oStart);
                if (delta > 0L) {
                    sum += delta;
                    perPkg.put(s.pkg, perPkg.getOrDefault(s.pkg, 0L) + delta);
                }
            }
            if (sum > thresholdMs) {
                String topPkg = perPkg.entrySet().stream()
                    .max(Map.Entry.comparingByValue())
                    .map(Map.Entry::getKey)
                    .orElse(anchor.pkg);
                long candidateAt = Math.max(lapStartMs, anchor.startMs);
                return new Detection(topPkg, candidateAt, sum);
            }
        }
        return null;
    }
}
