package com.gainingourlifeback.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor plugin exposing show/hide controls for the optional lock-screen lap timer (F9).
 */
@CapacitorPlugin(name = "LapNotification")
public class LapNotificationPlugin extends Plugin {

    @PluginMethod
    public void show(PluginCall call) {
        LapNotificationHelper.refresh(getContext());
        call.resolve();
    }

    @PluginMethod
    public void hide(PluginCall call) {
        LapNotificationHelper.hide(getContext());
        call.resolve();
    }
}
