package com.gainingourlifeback.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.junit.Test;

public class BlockDeciderTest {

    @Test
    public void respectsEnabledLapBlockedUnlockDebounceAndSelf() {
        Set<String> blocked = new HashSet<>(Collections.singletonList("com.instagram.android"));
        Map<String, Long> unlocks = new HashMap<>();
        String self = "com.gainingourlifeback.app";

        assertTrue(BlockDecider.shouldBlock(
            "com.instagram.android", true, true, blocked, unlocks, 10_000L, 0L, self));

        // Disabled or lap stopped
        assertFalse(BlockDecider.shouldBlock(
            "com.instagram.android", false, true, blocked, unlocks, 10_000L, 0L, self));
        assertFalse(BlockDecider.shouldBlock(
            "com.instagram.android", true, false, blocked, unlocks, 10_000L, 0L, self));

        // Self or not blocked
        assertFalse(BlockDecider.shouldBlock(self, true, true, blocked, unlocks, 10_000L, 0L, self));
        assertFalse(BlockDecider.shouldBlock(
            "com.whatsapp", true, true, blocked, unlocks, 10_000L, 0L, self));

        // Debounce within 500ms
        assertFalse(BlockDecider.shouldBlock(
            "com.instagram.android", true, true, blocked, unlocks, 10_300L, 10_000L, self));
        assertTrue(BlockDecider.shouldBlock(
            "com.instagram.android", true, true, blocked, unlocks, 10_600L, 10_000L, self));

        // Temporary unlock active vs expired
        unlocks.put("com.instagram.android", 20_000L);
        assertFalse(BlockDecider.shouldBlock(
            "com.instagram.android", true, true, blocked, unlocks, 15_000L, 0L, self));
        assertTrue(BlockDecider.shouldBlock(
            "com.instagram.android", true, true, blocked, unlocks, 20_000L, 0L, self));
    }

    @Test
    public void handlesStrictHoursWithMidnightWrap() {
        // Overnight 22:00 - 07:00
        assertTrue(BlockDecider.isStrictHour(22, 22, 7));
        assertTrue(BlockDecider.isStrictHour(23, 22, 7));
        assertTrue(BlockDecider.isStrictHour(0, 22, 7));
        assertTrue(BlockDecider.isStrictHour(6, 22, 7));
        assertFalse(BlockDecider.isStrictHour(7, 22, 7));
        assertFalse(BlockDecider.isStrictHour(14, 22, 7));

        // Daytime 09:00 - 17:00
        assertTrue(BlockDecider.isStrictHour(9, 9, 17));
        assertTrue(BlockDecider.isStrictHour(16, 9, 17));
        assertFalse(BlockDecider.isStrictHour(17, 9, 17));
        assertFalse(BlockDecider.isStrictHour(8, 9, 17));

        // Equal start/end means disabled
        assertFalse(BlockDecider.isStrictHour(10, 10, 10));
    }
}
