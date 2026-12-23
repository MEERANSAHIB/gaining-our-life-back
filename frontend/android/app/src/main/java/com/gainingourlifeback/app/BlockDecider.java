package com.gainingourlifeback.app;

import java.util.Map;
import java.util.Set;

/**
 * Pure Java decision function for Focus Guard app blocking (F2).
 *
 * Zero Android imports so it can be unit-tested directly with JUnit.
 */
public final class BlockDecider {

    public static final long DEBOUNCE_MS = 500L;

    private BlockDecider() {}

    public static boolean shouldBlock(
        String pkg,
        boolean blockerEnabled,
        boolean lapRunning,
        Set<String> blockedPackages,
        Map<String, Long> unlockUntilByPkg,
        long nowMs,
        long lastTriggeredMs,
        String selfPackage
    ) {
        if (!blockerEnabled || !lapRunning) return false;
        if (pkg == null || pkg.isEmpty()) return false;
        if (selfPackage != null && selfPackage.equals(pkg)) return false;
        if (blockedPackages == null || !blockedPackages.contains(pkg)) return false;
        if (lastTriggeredMs > 0L && (nowMs - lastTriggeredMs) < DEBOUNCE_MS) return false;

        if (unlockUntilByPkg != null) {
            Long until = unlockUntilByPkg.get(pkg);
            if (until != null && nowMs < until) return false;
        }
        return true;
    }

    /** Returns true when localHour (0..23) falls inside [startHour, endHour) with midnight wrap. */
    public static boolean isStrictHour(int localHour, int startHour, int endHour) {
        if (startHour == endHour) return false;
        int h = Math.floorMod(localHour, 24);
        int s = Math.floorMod(startHour, 24);
        int e = Math.floorMod(endHour, 24);
        if (s < e) return h >= s && h < e;
        return h >= s || h < e;
    }
}
