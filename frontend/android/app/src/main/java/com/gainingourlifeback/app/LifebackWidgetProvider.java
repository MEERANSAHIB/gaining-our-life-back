package com.gainingourlifeback.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.widget.RemoteViews;
import java.util.Locale;

/**
 * Home-screen widget showing the current detox lap.
 *
 * The seconds tick live via a Chronometer driven by the launcher (no wake-ups, no battery cost).
 * The day counter and progress label are recomputed on each refresh: when the app pushes new
 * state, every 30 minutes (updatePeriodMillis), and at each day boundary of a running lap.
 */
public class LifebackWidgetProvider extends AppWidgetProvider {

    static final String PREFS_NAME = "lifeback_widget";
    static final String KEY_HAS_DATA = "has_data";
    static final String KEY_RUNNING = "is_running";
    static final String KEY_LAP_START = "lap_start_ms";
    static final String KEY_ACCUMULATED = "accumulated_ms";
    static final String KEY_BEST = "best_lap_ms";
    static final String KEY_URGES = "urges_defeated";

    public static final String EXTRA_ACTION = "lifeback_action";
    static final String ACTION_URGE = "urge";

    private static final String ACTION_REFRESH = "com.gainingourlifeback.app.WIDGET_REFRESH";
    private static final String ACTION_OPEN = "com.gainingourlifeback.app.WIDGET_OPEN";
    private static final String ACTION_OPEN_URGE = "com.gainingourlifeback.app.WIDGET_OPEN_URGE";

    private static final long DAY_MS = 24L * 60L * 60L * 1000L;
    private static final int RC_OPEN = 100;
    private static final int RC_URGE = 101;
    private static final int RC_ROLLOVER = 102;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        for (int id : appWidgetIds) render(context, manager, id);
        scheduleDayRollover(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) refreshAll(context);
    }

    @Override
    public void onDisabled(Context context) {
        // Last widget removed: stop the day-boundary alarm.
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(rolloverIntent(context));
    }

    /** Redraw every placed widget. Safe to call when none are placed. */
    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, LifebackWidgetProvider.class));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) render(context, manager, id);
        scheduleDayRollover(context);
        LapNotificationHelper.refresh(context);
    }

    private static void render(Context context, AppWidgetManager manager, int appWidgetId) {
        SharedPreferences p = LifebackWidgetPlugin.prefs(context);
        boolean hasData = p.getBoolean(KEY_HAS_DATA, false);
        boolean running = p.getBoolean(KEY_RUNNING, false);
        long elapsed = elapsedMs(p, System.currentTimeMillis());
        long best = p.getLong(KEY_BEST, 0L);
        int urges = p.getInt(KEY_URGES, 0);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_lifeback);

        // Days as text, the rest of the current day ticking live in the Chronometer.
        long days = elapsed / DAY_MS;
        long withinDay = elapsed % DAY_MS;
        views.setTextViewText(R.id.widget_days, days + "d");
        views.setChronometer(R.id.widget_clock, SystemClock.elapsedRealtime() - withinDay, null, running);

        String status;
        if (!hasData) status = "Open the app to sync";
        else if (running) status = "Lap in progress";
        else if (elapsed > 0) status = "Paused";
        else status = "Ready to start";
        views.setTextViewText(R.id.widget_status, status);

        int pct;
        String progressLabel;
        if (best <= 0) {
            pct = (int) Math.min(100, (elapsed * 100) / DAY_MS);
            progressLabel = pct + "% of the 24-hour milestone";
        } else if (elapsed >= best) {
            pct = 100;
            progressLabel = "New personal best";
        } else {
            pct = (int) Math.min(100, (elapsed * 100) / best);
            progressLabel = pct + "% of your best (" + formatCompact(best) + ")";
        }
        views.setProgressBar(R.id.widget_progress, 100, pct, false);
        views.setTextViewText(R.id.widget_progress_label, progressLabel);

        views.setTextViewText(
            R.id.widget_urges,
            urges == 1 ? "1 urge surfed" : String.format(Locale.US, "%d urges surfed", urges)
        );

        views.setOnClickPendingIntent(R.id.widget_root, openAppIntent(context, null));
        views.setOnClickPendingIntent(R.id.widget_wave_button, openAppIntent(context, ACTION_URGE));

        manager.updateAppWidget(appWidgetId, views);
    }

    private static long elapsedMs(SharedPreferences p, long nowMs) {
        long accumulated = p.getLong(KEY_ACCUMULATED, 0L);
        long lapStart = p.getLong(KEY_LAP_START, -1L);
        if (p.getBoolean(KEY_RUNNING, false) && lapStart > 0) {
            return Math.max(0L, accumulated + (nowMs - lapStart));
        }
        return Math.max(0L, accumulated);
    }

    /** Mirrors formatDurationCompact() in frontend/src/lib/constants.ts. */
    private static String formatCompact(long ms) {
        long totalSeconds = Math.max(0L, ms) / 1000L;
        long d = totalSeconds / 86400L;
        long h = (totalSeconds % 86400L) / 3600L;
        long m = (totalSeconds % 3600L) / 60L;
        long s = totalSeconds % 60L;
        if (d > 0) return d + "d " + h + "h " + m + "m";
        if (h > 0) return String.format(Locale.US, "%dh %02dm", h, m);
        if (m > 0) return String.format(Locale.US, "%dm %02ds", m, s);
        return s + "s";
    }

    private static PendingIntent openAppIntent(Context context, String action) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(action == null ? ACTION_OPEN : ACTION_OPEN_URGE);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (action != null) intent.putExtra(EXTRA_ACTION, action);
        return PendingIntent.getActivity(
            context,
            action == null ? RC_OPEN : RC_URGE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static PendingIntent rolloverIntent(Context context) {
        Intent intent = new Intent(context, LifebackWidgetProvider.class).setAction(ACTION_REFRESH);
        return PendingIntent.getBroadcast(
            context,
            RC_ROLLOVER,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    /**
     * While a lap runs, wake once at the next day boundary so "3d" becomes "4d" and the clock
     * restarts from 0:00:00. Inexact alarm: no exact-alarm permission needed; a few minutes of
     * delay is fine for a day counter.
     */
    private static void scheduleDayRollover(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        PendingIntent pending = rolloverIntent(context);
        SharedPreferences p = LifebackWidgetPlugin.prefs(context);
        if (!p.getBoolean(KEY_RUNNING, false)) {
            alarms.cancel(pending);
            return;
        }
        long elapsed = elapsedMs(p, System.currentTimeMillis());
        long untilNextDay = DAY_MS - (elapsed % DAY_MS);
        alarms.set(AlarmManager.RTC, System.currentTimeMillis() + untilNextDay + 1000L, pending);
    }
}
