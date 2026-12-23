package com.gainingourlifeback.app;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.util.concurrent.TimeUnit;

/**
 * Periodic WorkManager job checking tracked app usage every 15 minutes (F1).
 */
public class ScreenTimeWorker extends Worker {

    public static final String UNIQUE_WORK_NAME = "lifeback_screen_time_eval";

    public ScreenTimeWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        ScreenTimeHelper.evaluateAndNotify(getApplicationContext());
        return Result.success();
    }

    public static void schedule(Context context) {
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
            ScreenTimeWorker.class,
            15L,
            TimeUnit.MINUTES
        ).build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            UNIQUE_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            request
        );
    }
}
