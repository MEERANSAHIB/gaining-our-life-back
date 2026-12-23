package com.gainingourlifeback.app;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.view.accessibility.AccessibilityManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

/**
 * Capacitor plugin exposing Focus Guard status, permission deep links, and runtime config (F2).
 */
@CapacitorPlugin(name = "FocusGuard")
public class FocusGuardPlugin extends Plugin {

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("enabled", FocusGuardService.isBlockerEnabled(getContext()));
        res.put("serviceActive", isAccessibilityServiceEnabled(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void openAppInfoSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void setConfig(PluginCall call) {
        FocusGuardService.refreshConfigIfRunning(getContext());
        call.resolve();
    }

    private static boolean isAccessibilityServiceEnabled(Context context) {
        AccessibilityManager am =
            (AccessibilityManager) context.getSystemService(Context.ACCESSIBILITY_SERVICE);
        if (am == null) return false;
        List<AccessibilityServiceInfo> list =
            am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK);
        String target = context.getPackageName() + "/" + FocusGuardService.class.getName();
        String shortTarget = context.getPackageName() + "/.FocusGuardService";
        for (AccessibilityServiceInfo info : list) {
            String id = info.getId();
            if (target.equals(id) || shortTarget.equals(id)) return true;
        }
        return false;
    }
}
