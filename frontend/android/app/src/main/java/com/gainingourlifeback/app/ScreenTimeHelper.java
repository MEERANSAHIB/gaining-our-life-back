package com.gainingourlifeback.app;

import android.Manifest;
import android.app.AppOpsManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Process;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Wraps Android UsageStatsManager queries, permission checks, and relapse prompt notifications (F1).
 */
public final class ScreenTimeHelper {

    public static final String CHANNEL_RELAPSE_CHECK = "relapse_check";
    public static final String KEY_LAST_ALERTED_LAP = "last_alerted_lap_start_ms";
    public static final String EXTRA_RELAPSE_PKG = "lifeback_relapse_pkg";
    public static final String EXTRA_RELAPSE_AT_MS = "lifeback_relapse_at_ms";
    private static final int NOTIFICATION_ID_RELAPSE = 9002;
    private static final int RC_RELAPSE_LOG = 300;
    private static final int RC_RELAPSE_DISMISS = 301;

    private static final List<String> DEFAULT_PACKAGES = Arrays.asList(
        "com.instagram.android",
        "com.google.android.youtube",
        "com.facebook.katana",
        "com.twitter.android",
        "com.snapchat.android",
        "com.reddit.frontpage",
        "in.mohalla.sharechat",
        "in.mohalla.video",
        "com.instagram.barcelona"
    );

    private ScreenTimeHelper() {}

    public static boolean hasUsageAccess(Context context) {
        AppOpsManager appOps = (AppOpsManager) context.getSystemService(Context.APP_OPS_SERVICE);
        if (appOps == null) return false;
        int mode;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            mode = appOps.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.getPackageName()
            );
        } else {
            mode = appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.getPackageName()
            );
        }
        return mode == AppOpsManager.MODE_ALLOWED;
    }

    public static Set<String> getTrackedPackages(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            JSONArray arr = obj.optJSONArray("tracked_packages");
            if (arr != null && arr.length() > 0) {
                Set<String> set = new HashSet<>();
                for (int i = 0; i < arr.length(); i++) {
                    String pkg = arr.optString(i, "").trim();
                    if (!pkg.isEmpty()) set.add(pkg);
                }
                if (!set.isEmpty()) return set;
            }
        } catch (Exception ignored) {
            // Fall back to defaults below.
        }
        return new HashSet<>(DEFAULT_PACKAGES);
    }

    public static String getAutoRelapseMode(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            return obj.optString("auto_relapse", "ask");
        } catch (Exception ignored) {
            return "ask";
        }
    }

    public static int getGraceMinutes(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            return Math.max(0, Math.min(30, obj.optInt("relapse_grace_minutes", 3)));
        } catch (Exception ignored) {
            return 3;
        }
    }

    public static List<UsageSessionizer.Session> querySessions(
        Context context,
        long beginMs,
        long endMs,
        Set<String> trackedPackages
    ) {
        List<UsageSessionizer.RawEvent> raw = new ArrayList<>();
        UsageStatsManager usm =
            (UsageStatsManager) context.getSystemService(Context.USAGE_STATS_SERVICE);
        if (usm == null || endMs <= beginMs) return new ArrayList<>();

        UsageEvents events = usm.queryEvents(beginMs, endMs);
        if (events == null) return new ArrayList<>();

        UsageEvents.Event ev = new UsageEvents.Event();
        while (events.hasNextEvent()) {
            events.getNextEvent(ev);
            String pkg = ev.getPackageName();
            if (pkg == null || (trackedPackages != null && !trackedPackages.contains(pkg))) {
                continue;
            }
            int type = ev.getEventType();
            boolean isResume = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                ? type == UsageEvents.Event.ACTIVITY_RESUMED
                : type == UsageEvents.Event.MOVE_TO_FOREGROUND;
            boolean isPause = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
                ? type == UsageEvents.Event.ACTIVITY_PAUSED
                : type == UsageEvents.Event.MOVE_TO_BACKGROUND;
            if (isResume || isPause) {
                raw.add(new UsageSessionizer.RawEvent(pkg, ev.getTimeStamp(), isResume));
            }
        }
        return UsageSessionizer.buildSessions(raw, trackedPackages, beginMs, endMs);
    }

    public static List<UsageSessionizer.DailyTotal> getDailyTotals(
        Context context,
        LocalDate fromDay,
        LocalDate toDay
    ) {
        ZoneId zone = ZoneId.systemDefault();
        long beginMs = fromDay.atStartOfDay(zone).toInstant().toEpochMilli();
        long endMs = Math.min(
            System.currentTimeMillis(),
            toDay.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        );
        Set<String> tracked = getTrackedPackages(context);
        List<UsageSessionizer.Session> sessions = querySessions(context, beginMs, endMs, tracked);
        return UsageSessionizer.toDailyTotals(sessions, zone);
    }

    /** Evaluate rolling 30m usage since lap start and notify once per lap if threshold crossed. */
    public static RelapseDetector.Detection evaluateAndNotify(Context context) {
        if (!hasUsageAccess(context)) return null;
        SharedPreferences p = NativeStore.prefs(context);
        boolean running = p.getBoolean(NativeStore.KEY_RUNNING, false);
        long lapStartMs = p.getLong(NativeStore.KEY_LAP_START, -1L);
        long lastAlerted = p.getLong(KEY_LAST_ALERTED_LAP, -1L);
        String mode = getAutoRelapseMode(context);
        int grace = getGraceMinutes(context);
        if (!running || lapStartMs <= 0L || "off".equals(mode)) return null;

        long now = System.currentTimeMillis();
        long lookbackStart = Math.max(lapStartMs, now - 6L * 60L * 60L * 1000L);
        List<UsageSessionizer.Session> sessions =
            querySessions(context, lookbackStart, now, getTrackedPackages(context));
        RelapseDetector.Detection hit =
            RelapseDetector.evaluate(sessions, running, lapStartMs, lastAlerted, grace, mode);
        if (hit == null) return null;

        p.edit().putLong(KEY_LAST_ALERTED_LAP, lapStartMs).apply();
        showRelapsePrompt(context, hit);
        return hit;
    }

    private static void showRelapsePrompt(Context context, RelapseDetector.Detection hit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        NotificationManager nm =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && nm.getNotificationChannel(CHANNEL_RELAPSE_CHECK) == null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_RELAPSE_CHECK,
                "Relapse check-ins",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            ch.setDescription("Asks before logging a lap relapse when tracked app usage crosses your grace limit.");
            nm.createNotificationChannel(ch);
        }

        String appLabel = resolveAppLabel(context, hit.pkg);
        long minutes = Math.max(1L, Math.round(hit.totalUsageMs / 60_000.0));

        Intent logIntent = new Intent(context, MainActivity.class)
            .setAction("com.gainingourlifeback.app.RELAPSE_LOG")
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(LifebackWidgetProvider.EXTRA_ACTION, "relapse_check")
            .putExtra(EXTRA_RELAPSE_PKG, appLabel)
            .putExtra(EXTRA_RELAPSE_AT_MS, hit.candidateRelapsedAtMs);
        PendingIntent logPending = PendingIntent.getActivity(
            context, RC_RELAPSE_LOG, logIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent dismissIntent = new Intent(context, MainActivity.class)
            .setAction("com.gainingourlifeback.app.RELAPSE_DISMISS")
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent dismissPending = PendingIntent.getActivity(
            context, RC_RELAPSE_DISMISS, dismissIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_RELAPSE_CHECK)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Looks like you used " + appLabel + " for " + minutes + " min")
            .setContentText("Log this as a relapse?")
            .setContentIntent(logPending)
            .setAutoCancel(true)
            .addAction(0, "Log relapse", logPending)
            .addAction(0, "Not a relapse", dismissPending);

        nm.notify(NOTIFICATION_ID_RELAPSE, builder.build());
    }

    public static String resolveAppLabel(Context context, String pkg) {
        try {
            PackageManager pm = context.getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (Exception ignored) {
            return pkg;
        }
    }
}
