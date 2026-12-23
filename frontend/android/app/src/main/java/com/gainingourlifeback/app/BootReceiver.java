package com.gainingourlifeback.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Re-enqueues background screen-time checks and refreshes native UI after device reboot (F1, F9).
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        ScreenTimeWorker.schedule(context);
        LifebackWidgetProvider.refreshAll(context);
        LapNotificationHelper.refresh(context);
    }
}
