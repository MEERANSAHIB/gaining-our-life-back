package com.gainingourlifeback.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridge between the web app and the home-screen widget.
 *
 * JS calls {@code update(...)} whenever the detox timer changes; the state is stored in
 * SharedPreferences and every placed widget is redrawn. Taps on widget buttons that carry an
 * action (e.g. "urge") are forwarded to JS as an "action" event, retained until a listener
 * consumes it so cold starts don't lose the tap.
 */
@CapacitorPlugin(name = "LifebackWidget")
public class LifebackWidgetPlugin extends Plugin {

    @Override
    public void load() {
        // Cold start from a widget button: the launch intent carries the action.
        handleWidgetIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        // Warm start: app already running, widget button brings it to front.
        handleWidgetIntent(intent);
    }

    @PluginMethod
    public void update(PluginCall call) {
        boolean isRunning = Boolean.TRUE.equals(call.getBoolean("isRunning", false));
        long lapStartMs = readLong(call, "lapStartMs", -1L);
        long accumulatedMs = readLong(call, "accumulatedMs", 0L);
        long bestLapMs = readLong(call, "bestLapMs", 0L);
        long urgesDefeated = readLong(call, "urgesDefeated", 0L);

        prefs(getContext())
            .edit()
            .putBoolean(LifebackWidgetProvider.KEY_HAS_DATA, true)
            .putBoolean(LifebackWidgetProvider.KEY_RUNNING, isRunning)
            .putLong(LifebackWidgetProvider.KEY_LAP_START, lapStartMs)
            .putLong(LifebackWidgetProvider.KEY_ACCUMULATED, Math.max(0L, accumulatedMs))
            .putLong(LifebackWidgetProvider.KEY_BEST, Math.max(0L, bestLapMs))
            .putInt(LifebackWidgetProvider.KEY_URGES, (int) Math.max(0L, urgesDefeated))
            .apply();

        LifebackWidgetProvider.refreshAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        prefs(getContext()).edit().clear().apply();
        LifebackWidgetProvider.refreshAll(getContext());
        call.resolve();
    }

    private void handleWidgetIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(LifebackWidgetProvider.EXTRA_ACTION);
        if (action == null || action.isEmpty()) return;
        // Consume it so an activity recreation (rotation, theme change) doesn't replay the tap.
        intent.removeExtra(LifebackWidgetProvider.EXTRA_ACTION);

        JSObject data = new JSObject();
        data.put("action", action);
        notifyListeners("action", data, true);
    }

    /** JS numbers arrive as Integer, Long or Double depending on size; accept any of them. */
    private static long readLong(PluginCall call, String name, long fallback) {
        Object value = call.getData().opt(name);
        if (value instanceof Number) return ((Number) value).longValue();
        return fallback;
    }

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(LifebackWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE);
    }
}
