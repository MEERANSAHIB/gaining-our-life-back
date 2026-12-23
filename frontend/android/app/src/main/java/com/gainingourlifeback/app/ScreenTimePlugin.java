package com.gainingourlifeback.app;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Capacitor plugin exposing UsageStats screen-time totals, app picker, and permission settings (F1).
 */
@CapacitorPlugin(name = "ScreenTime")
public class ScreenTimePlugin extends Plugin {

    @Override
    public void load() {
        ScreenTimeWorker.schedule(getContext());
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", ScreenTimeHelper.hasUsageAccess(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
        } catch (Exception ignored) {
            Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
            fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(fallback);
        }
        call.resolve();
    }

    @PluginMethod
    public void getDailyTotals(PluginCall call) {
        if (!ScreenTimeHelper.hasUsageAccess(getContext())) {
            call.reject("Usage access not granted.");
            return;
        }
        String fromRaw = call.getString("fromDay");
        String toRaw = call.getString("toDay");
        LocalDate toDay = (toRaw != null && !toRaw.isEmpty()) ? LocalDate.parse(toRaw) : LocalDate.now();
        LocalDate fromDay = (fromRaw != null && !fromRaw.isEmpty())
            ? LocalDate.parse(fromRaw)
            : toDay.minusDays(6);

        List<UsageSessionizer.DailyTotal> totals =
            ScreenTimeHelper.getDailyTotals(getContext(), fromDay, toDay);
        JSArray arr = new JSArray();
        for (UsageSessionizer.DailyTotal dt : totals) {
            JSObject item = new JSObject();
            item.put("day", dt.day);
            item.put("package", dt.pkg);
            item.put("foreground_ms", dt.foregroundMs);
            item.put("opens", dt.opens);
            arr.put(item);
        }
        JSObject res = new JSObject();
        res.put("days", arr);
        call.resolve(res);
    }

    @PluginMethod
    public void getInstalledApps(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> resolved = pm.queryIntentActivities(launcher, 0);
        String selfPkg = getContext().getPackageName();
        Set<String> seen = new HashSet<>();
        JSArray apps = new JSArray();

        for (ResolveInfo ri : resolved) {
            if (ri.activityInfo == null) continue;
            String pkg = ri.activityInfo.packageName;
            if (pkg == null || pkg.equals(selfPkg) || seen.contains(pkg)) continue;
            seen.add(pkg);
            try {
                ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
                String label = pm.getApplicationLabel(info).toString();
                JSObject item = new JSObject();
                item.put("package", pkg);
                item.put("label", label);
                item.put("iconBase64", encodeIconBase64(pm.getApplicationIcon(info)));
                apps.put(item);
            } catch (Exception ignored) {
                // Skip unreadable package entry.
            }
        }
        JSObject res = new JSObject();
        res.put("apps", apps);
        call.resolve(res);
    }

    @PluginMethod
    public void evaluateNow(PluginCall call) {
        RelapseDetector.Detection hit = ScreenTimeHelper.evaluateAndNotify(getContext());
        JSObject res = new JSObject();
        if (hit != null) {
            res.put("detected", true);
            res.put("package", hit.pkg);
            res.put("label", ScreenTimeHelper.resolveAppLabel(getContext(), hit.pkg));
            res.put("relapsedAtMs", hit.candidateRelapsedAtMs);
            res.put("totalUsageMs", hit.totalUsageMs);
        } else {
            res.put("detected", false);
        }
        call.resolve(res);
    }

    private static String encodeIconBase64(Drawable drawable) {
        try {
            int size = 48;
            Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(bitmap);
            drawable.setBounds(0, 0, size, size);
            drawable.draw(canvas);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.PNG, 85, out);
            bitmap.recycle();
            return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } catch (Exception ignored) {
            return "";
        }
    }
}
