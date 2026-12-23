package com.gainingourlifeback.app;

import static org.junit.Assert.assertEquals;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Test;

public class UsageSessionizerTest {

    @Test
    public void mergesShortGapsAndIgnoresUntracked() {
        Set<String> tracked = new HashSet<>(Collections.singletonList("com.instagram.android"));
        List<UsageSessionizer.RawEvent> events = Arrays.asList(
            new UsageSessionizer.RawEvent("com.instagram.android", 10_000L, true),
            new UsageSessionizer.RawEvent("com.other.app", 12_000L, true),
            new UsageSessionizer.RawEvent("com.instagram.android", 20_000L, false),
            // 3s gap -> merged into previous session
            new UsageSessionizer.RawEvent("com.instagram.android", 23_000L, true),
            new UsageSessionizer.RawEvent("com.instagram.android", 40_000L, false),
            // 10s gap -> separate session
            new UsageSessionizer.RawEvent("com.instagram.android", 50_000L, true)
            // Missing pause -> clipped at windowEndMs (70_000L)
        );

        List<UsageSessionizer.Session> sessions =
            UsageSessionizer.buildSessions(events, tracked, 0L, 70_000L);
        assertEquals(2, sessions.size());
        assertEquals(30_000L, sessions.get(0).durationMs());
        assertEquals(20_000L, sessions.get(1).durationMs());
    }

    @Test
    public void splitsSessionsAcrossLocalMidnight() {
        ZoneId ist = ZoneId.of("Asia/Kolkata");
        long midnight = LocalDate.of(2026, 6, 16).atStartOfDay(ist).toInstant().toEpochMilli();
        UsageSessionizer.Session crossMidnight = new UsageSessionizer.Session(
            "com.instagram.android",
            midnight - 60_000L,
            midnight + 120_000L
        );

        List<UsageSessionizer.DailyTotal> totals =
            UsageSessionizer.toDailyTotals(Collections.singletonList(crossMidnight), ist);
        assertEquals(2, totals.size());
        assertEquals("2026-06-15", totals.get(0).day);
        assertEquals(60_000L, totals.get(0).foregroundMs);
        assertEquals(1, totals.get(0).opens);
        assertEquals("2026-06-16", totals.get(1).day);
        assertEquals(120_000L, totals.get(1).foregroundMs);
        assertEquals(0, totals.get(1).opens);
    }
}
