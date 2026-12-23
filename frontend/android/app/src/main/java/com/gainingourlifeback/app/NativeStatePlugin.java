package com.gainingourlifeback.app;

import android.content.Intent;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Unified bridge syncing lap state + user prefs to NativeStore and draining background events (P0 §2.3).
 */
@CapacitorPlugin(name = "NativeState")
public class NativeStatePlugin extends Plugin {

    @Override
    public void load() {
        handleActionIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        handleActionIntent(intent);
    }

    @PluginMethod
    public void sync(PluginCall call) {
        JSObject lap = call.getObject("lap");
        if (lap != null) {
            boolean isRunning = Boolean.TRUE.equals(lap.getBoolean("isRunning", false));
            long lapStartMs = readLong(lap, "lapStartMs", -1L);
            long accumulatedMs = readLong(lap, "accumulatedMs", 0L);
            long bestLapMs = readLong(lap, "bestLapMs", 0L);
            long urgesDefeated = readLong(lap, "urgesDefeated", 0L);
            NativeStore.saveLap(
                getContext(),
                isRunning,
                lapStartMs,
                accumulatedMs,
                bestLapMs,
                (int) Math.max(0L, urgesDefeated)
            );
        }

        JSObject prefsObj = call.getObject("prefs");
        if (prefsObj != null) {
            NativeStore.savePrefsJson(getContext(), prefsObj.toString());
        }

        String lastPlan = call.getString("lastNextTimePlan");
        if (lastPlan != null) {
            NativeStore.saveLastPlan(getContext(), lastPlan);
        }

        LifebackWidgetProvider.refreshAll(getContext());
        LapNotificationHelper.refresh(getContext());
        FocusGuardService.refreshConfigIfRunning(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        NativeStore.clearLap(getContext());
        LifebackWidgetProvider.refreshAll(getContext());
        LapNotificationHelper.hide(getContext());
        call.resolve();
    }

    @PluginMethod
    public void drainOutbox(PluginCall call) {
        List<String> rawEvents = NativeStore.drainOutbox(getContext());
        JSArray events = new JSArray();
        for (String line : rawEvents) {
            try {
                events.put(new JSONObject(line));
            } catch (JSONException ignored) {
                // Skip malformed entry rather than blocking the rest of the queue.
            }
        }
        JSObject result = new JSObject();
        result.put("events", events);
        call.resolve(result);
    }

    private void handleActionIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(LifebackWidgetProvider.EXTRA_ACTION);
        if (action == null || action.isEmpty()) return;
        intent.removeExtra(LifebackWidgetProvider.EXTRA_ACTION);

        JSObject data = new JSObject();
        data.put("action", action);
        String pkg = intent.getStringExtra(ScreenTimeHelper.EXTRA_RELAPSE_PKG);
        if (pkg != null && !pkg.isEmpty()) {
            data.put("package", pkg);
            intent.removeExtra(ScreenTimeHelper.EXTRA_RELAPSE_PKG);
        }
        if (intent.hasExtra(ScreenTimeHelper.EXTRA_RELAPSE_AT_MS)) {
            data.put("relapsedAtMs", intent.getLongExtra(ScreenTimeHelper.EXTRA_RELAPSE_AT_MS, 0L));
            intent.removeExtra(ScreenTimeHelper.EXTRA_RELAPSE_AT_MS);
        }
        notifyListeners("action", data, true);
    }

    private static long readLong(JSObject obj, String name, long fallback) {
        Object value = obj.opt(name);
        if (value instanceof Number) return ((Number) value).longValue();
        return fallback;
    }
}
