package com.gainingourlifeback.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

public class RelapseDetectorTest {

    @Test
    public void detectsOnceWhenThresholdExceededAndRespectsOffMode() {
        long lapStart = 1_000_000L;
        List<UsageSessionizer.Session> sessions = Arrays.asList(
            new UsageSessionizer.Session("com.instagram.android", lapStart + 60_000L, lapStart + 180_000L),
            new UsageSessionizer.Session("com.instagram.android", lapStart + 300_000L, lapStart + 420_000L)
        );
        // 4 min total > 3 min grace -> detected
        RelapseDetector.Detection hit =
            RelapseDetector.evaluate(sessions, true, lapStart, -1L, 3, "ask");
        assertNotNull(hit);
        assertEquals("com.instagram.android", hit.pkg);
        assertEquals(240_000L, hit.totalUsageMs);

        // Fire-once guard for the same lapStartMs
        assertNull(RelapseDetector.evaluate(sessions, true, lapStart, lapStart, 3, "ask"));
        // Disabled in "off" mode
        assertNull(RelapseDetector.evaluate(sessions, true, lapStart, -1L, 3, "off"));
        // Under grace limit (5 min)
        assertNull(RelapseDetector.evaluate(sessions, true, lapStart, -1L, 5, "ask"));
        // Lap not running
        assertNull(RelapseDetector.evaluate(sessions, false, lapStart, -1L, 3, "ask"));
        // Fresh lap restart resets fire-once check
        assertNotNull(RelapseDetector.evaluate(
            Collections.singletonList(
                new UsageSessionizer.Session("com.reddit.frontpage", lapStart + 10_000L, lapStart + 300_000L)
            ),
            true,
            lapStart + 1L,
            lapStart,
            3,
            "ask"
        ));
    }
}
