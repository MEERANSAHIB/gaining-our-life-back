package com.gainingourlifeback.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/**
 * Single SharedPreferences backing store for all native LifeBack components (P0 §2.3).
 *
 * Holds:
 *  - Active lap state (shared by the widget, focus guard, and lock-screen notification)
 *  - Mirrored server preferences JSON
 *  - JSON-lines outbox for events captured while the WebView is closed (no auth tokens stored here)
 */
public final class NativeStore {

    public static final String PREFS_NAME = "lifeback_native";
    private static final String LEGACY_WIDGET_PREFS = "lifeback_widget";

    public static final String KEY_HAS_DATA = "has_data";
    public static final String KEY_RUNNING = "is_running";
    public static final String KEY_LAP_START = "lap_start_ms";
    public static final String KEY_ACCUMULATED = "accumulated_ms";
    public static final String KEY_BEST = "best_lap_ms";
    public static final String KEY_URGES = "urges_defeated";
    public static final String KEY_PREFS_JSON = "prefs_json";
    public static final String KEY_OUTBOX_JSONL = "outbox_jsonl";
    public static final String KEY_LAST_PLAN = "last_next_time_plan";
    public static final String KEY_UNLOCK_MAP_JSON = "unlock_map_json";

    private static final Object OUTBOX_LOCK = new Object();

    private NativeStore() {}

    public static SharedPreferences prefs(Context context) {
        SharedPreferences current = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        migrateLegacyWidgetIfNeeded(context, current);
        return current;
    }

    private static void migrateLegacyWidgetIfNeeded(Context context, SharedPreferences current) {
        if (current.getBoolean(KEY_HAS_DATA, false)) return;
        SharedPreferences legacy = context.getSharedPreferences(LEGACY_WIDGET_PREFS, Context.MODE_PRIVATE);
        if (!legacy.getBoolean(KEY_HAS_DATA, false)) return;
        current
            .edit()
            .putBoolean(KEY_HAS_DATA, true)
            .putBoolean(KEY_RUNNING, legacy.getBoolean(KEY_RUNNING, false))
            .putLong(KEY_LAP_START, legacy.getLong(KEY_LAP_START, -1L))
            .putLong(KEY_ACCUMULATED, legacy.getLong(KEY_ACCUMULATED, 0L))
            .putLong(KEY_BEST, legacy.getLong(KEY_BEST, 0L))
            .putInt(KEY_URGES, legacy.getInt(KEY_URGES, 0))
            .apply();
    }

    public static void saveLap(
        Context context,
        boolean isRunning,
        long lapStartMs,
        long accumulatedMs,
        long bestLapMs,
        int urgesDefeated
    ) {
        prefs(context)
            .edit()
            .putBoolean(KEY_HAS_DATA, true)
            .putBoolean(KEY_RUNNING, isRunning)
            .putLong(KEY_LAP_START, lapStartMs)
            .putLong(KEY_ACCUMULATED, Math.max(0L, accumulatedMs))
            .putLong(KEY_BEST, Math.max(0L, bestLapMs))
            .putInt(KEY_URGES, Math.max(0, urgesDefeated))
            .apply();
    }

    public static void savePrefsJson(Context context, String prefsJson) {
        prefs(context)
            .edit()
            .putString(KEY_PREFS_JSON, prefsJson == null ? "{}" : prefsJson)
            .apply();
    }

    public static String getPrefsJson(Context context) {
        return prefs(context).getString(KEY_PREFS_JSON, "{}");
    }

    public static void saveLastPlan(Context context, String plan) {
        prefs(context).edit().putString(KEY_LAST_PLAN, plan == null ? "" : plan.trim()).apply();
    }

    public static String getLastPlan(Context context) {
        return prefs(context).getString(KEY_LAST_PLAN, "");
    }

    public static Map<String, Long> getUnlockMap(Context context) {
        Map<String, Long> out = new HashMap<>();
        try {
            JSONObject obj = new JSONObject(prefs(context).getString(KEY_UNLOCK_MAP_JSON, "{}"));
            Iterator<String> keys = obj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                long v = obj.optLong(k, 0L);
                if (v > 0L) out.put(k, v);
            }
        } catch (Exception ignored) {
            // Empty map fallback.
        }
        return out;
    }

    public static void setUnlockUntil(Context context, String pkg, long untilMs) {
        if (pkg == null || pkg.isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(prefs(context).getString(KEY_UNLOCK_MAP_JSON, "{}"));
            obj.put(pkg, untilMs);
            prefs(context).edit().putString(KEY_UNLOCK_MAP_JSON, obj.toString()).apply();
        } catch (Exception ignored) {
            // Ignore write errors.
        }
    }

    public static void clearLap(Context context) {
        prefs(context)
            .edit()
            .remove(KEY_HAS_DATA)
            .remove(KEY_RUNNING)
            .remove(KEY_LAP_START)
            .remove(KEY_ACCUMULATED)
            .remove(KEY_BEST)
            .remove(KEY_URGES)
            .apply();
    }

    public static void enqueueEvent(Context context, String eventJson) {
        synchronized (OUTBOX_LOCK) {
            SharedPreferences p = prefs(context);
            String existing = p.getString(KEY_OUTBOX_JSONL, "");
            String updated = OutboxCodec.appendLine(existing, eventJson);
            p.edit().putString(KEY_OUTBOX_JSONL, updated).apply();
        }
    }

    public static List<String> drainOutbox(Context context) {
        synchronized (OUTBOX_LOCK) {
            SharedPreferences p = prefs(context);
            String existing = p.getString(KEY_OUTBOX_JSONL, "");
            List<String> lines = OutboxCodec.splitLines(existing);
            if (!existing.isEmpty()) {
                p.edit().remove(KEY_OUTBOX_JSONL).apply();
            }
            return lines;
        }
    }
}
