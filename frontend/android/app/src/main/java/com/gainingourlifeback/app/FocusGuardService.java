package com.gainingourlifeback.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.accessibility.AccessibilityEvent;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * AccessibilityService watching foreground package transitions to launch PauseActivity (F2).
 *
 * Never reads screen content (canRetrieveWindowContent=false). Does nothing while no lap runs
 * or when Focus Guard is switched off.
 */
public class FocusGuardService extends AccessibilityService {

    private static volatile FocusGuardService instance;
    private long lastTriggeredMs = 0L;

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        applyRuntimePackageFilter();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            return;
        }
        CharSequence pkgSeq = event.getPackageName();
        if (pkgSeq == null) return;
        String pkg = pkgSeq.toString();

        SharedPreferences p = NativeStore.prefs(this);
        boolean running = p.getBoolean(NativeStore.KEY_RUNNING, false);
        boolean enabled = isBlockerEnabled(this);
        Set<String> blocked = getBlockedPackages(this);
        Map<String, Long> unlocks = NativeStore.getUnlockMap(this);
        long now = System.currentTimeMillis();

        if (!BlockDecider.shouldBlock(
            pkg, enabled, running, blocked, unlocks, now, lastTriggeredMs, getPackageName()
        )) {
            return;
        }

        lastTriggeredMs = now;
        Intent pause = new Intent(this, PauseActivity.class);
        pause.putExtra(PauseActivity.EXTRA_BLOCKED_PKG, pkg);
        pause.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION);
        startActivity(pause);
    }

    @Override
    public void onInterrupt() {
        // Nothing to release.
    }

    @Override
    public boolean onUnbind(Intent intent) {
        instance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    private void applyRuntimePackageFilter() {
        try {
            AccessibilityServiceInfo info = getServiceInfo();
            if (info == null) return;
            Set<String> blocked = getBlockedPackages(this);
            if (!blocked.isEmpty()) {
                info.packageNames = blocked.toArray(new String[0]);
            } else {
                info.packageNames = null;
            }
            setServiceInfo(info);
        } catch (Exception ignored) {
            // Keep static config if runtime update fails on OEM skin.
        }
    }

    public static void refreshConfigIfRunning(Context context) {
        FocusGuardService svc = instance;
        if (svc == null) return;
        if (!isBlockerEnabled(context) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            svc.disableSelf();
            return;
        }
        svc.applyRuntimePackageFilter();
    }

    public static boolean goHome() {
        FocusGuardService svc = instance;
        if (svc == null) return false;
        return svc.performGlobalAction(GLOBAL_ACTION_HOME);
    }

    public static boolean isBlockerEnabled(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            return obj.optBoolean("blocker_enabled", false);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static Set<String> getBlockedPackages(Context context) {
        Set<String> out = new HashSet<>();
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            JSONArray arr = obj.optJSONArray("blocked_packages");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    String pkg = arr.optString(i, "").trim();
                    if (!pkg.isEmpty()) out.add(pkg);
                }
            }
        } catch (Exception ignored) {
            // Empty set fallback.
        }
        return out;
    }

    public static int getPauseSeconds(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            return Math.max(10, Math.min(300, obj.optInt("blocker_pause_seconds", 60)));
        } catch (Exception ignored) {
            return 60;
        }
    }

    public static int getUnlockMinutes(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            return Math.max(1, Math.min(60, obj.optInt("blocker_unlock_minutes", 10)));
        } catch (Exception ignored) {
            return 10;
        }
    }

    public static boolean isInStrictHours(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            JSONArray pair = obj.optJSONArray("strict_hours");
            if (pair == null || pair.length() != 2) return false;
            int start = pair.optInt(0, 0);
            int end = pair.optInt(1, 0);
            int localHour = java.time.LocalTime.now().getHour();
            return BlockDecider.isStrictHour(localHour, start, end);
        } catch (Exception ignored) {
            return false;
        }
    }
}
