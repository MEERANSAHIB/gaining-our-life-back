package com.gainingourlifeback.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;

/**
 * Optional persistent lock-screen lap timer notification (F9).
 *
 * Uses a native NotificationCompat chronometer so Android ticks seconds with zero CPU wake-ups
 * and no foreground service. Day count sits in the title and refreshes on state sync / day rollover.
 */
public final class LapNotificationHelper {

    public static final String CHANNEL_ID = "lap_timer";
    public static final int NOTIFICATION_ID = 9001;
    private static final long DAY_MS = 24L * 60L * 60L * 1000L;
    private static final int RC_OPEN = 200;
    private static final int RC_URGE = 201;

    private LapNotificationHelper() {}

    public static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "Lock-screen lap timer",
            NotificationManager.IMPORTANCE_LOW
        );
        ch.setDescription("Optional silent timer showing your current detox lap on the lock screen.");
        ch.setShowBadge(false);
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    public static boolean isEnabledInPrefs(Context context) {
        try {
            JSONObject obj = new JSONObject(NativeStore.getPrefsJson(context));
            return obj.optBoolean("lock_screen_timer", false);
        } catch (Exception ignored) {
            return false;
        }
    }

    public static void refresh(Context context) {
        if (!isEnabledInPrefs(context)) {
            hide(context);
            return;
        }
        SharedPreferences p = NativeStore.prefs(context);
        boolean running = p.getBoolean(NativeStore.KEY_RUNNING, false);
        long accumulated = p.getLong(NativeStore.KEY_ACCUMULATED, 0L);
        long lapStart = p.getLong(NativeStore.KEY_LAP_START, -1L);
        if (!running && accumulated <= 0L) {
            hide(context);
            return;
        }
        show(context, running, lapStart, accumulated);
    }

    public static void show(Context context, boolean running, long lapStartMs, long accumulatedMs) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        ensureChannel(context);
        NotificationManager nm =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        long now = System.currentTimeMillis();
        long elapsed = accumulatedMs;
        if (running && lapStartMs > 0L) {
            elapsed = Math.max(0L, accumulatedMs + (now - lapStartMs));
        }
        long days = elapsed / DAY_MS;
        long withinDay = elapsed % DAY_MS;

        String title = running
            ? (days > 0 ? "Day " + (days + 1) + " · Lap running" : "Lap in progress")
            : "Lap paused";

        Intent openIntent = new Intent(context, MainActivity.class)
            .setAction("com.gainingourlifeback.app.NOTIF_OPEN")
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPending = PendingIntent.getActivity(
            context, RC_OPEN, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent urgeIntent = new Intent(context, MainActivity.class)
            .setAction("com.gainingourlifeback.app.NOTIF_URGE")
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(LifebackWidgetProvider.EXTRA_ACTION, "urge");
        PendingIntent urgePending = PendingIntent.getActivity(
            context, RC_URGE, urgeIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(days > 0 ? days + "d completed so far" : "Stay steady — you've got this")
            .setContentIntent(openPending)
            .setOngoing(running)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(0, "Ride the wave", urgePending)
            .addAction(0, "Open", openPending);

        if (running) {
            builder.setUsesChronometer(true).setWhen(now - withinDay).setShowWhen(true);
        } else {
            builder.setUsesChronometer(false).setShowWhen(false);
        }

        nm.notify(NOTIFICATION_ID, builder.build());
    }

    public static void hide(Context context) {
        NotificationManager nm =
            (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NOTIFICATION_ID);
    }
}
