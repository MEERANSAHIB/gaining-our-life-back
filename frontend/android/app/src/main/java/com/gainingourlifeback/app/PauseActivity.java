package com.gainingourlifeback.app;

import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.CountDownTimer;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import java.util.UUID;
import org.json.JSONObject;

/**
 * Full-screen native pause overlay shown before blocked apps open during a running lap (F2).
 *
 * Uses pure Android XML/Canvas (no WebView) so it renders in <100ms.
 */
public class PauseActivity extends AppCompatActivity {

    public static final String EXTRA_BLOCKED_PKG = "blocked_pkg";
    private static final long DAY_MS = 24L * 60L * 60L * 1000L;
    private static final long HOUR_MS = 60L * 60L * 1000L;

    private String blockedPkg = "";
    private CountDownTimer countDownTimer;
    private BreathingRingView ringView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_pause);

        blockedPkg = getIntent().getStringExtra(EXTRA_BLOCKED_PKG);
        if (blockedPkg == null) blockedPkg = "";

        TextView appNameView = findViewById(R.id.pause_app_name);
        TextView headlineView = findViewById(R.id.pause_headline);
        TextView cueView = findViewById(R.id.pause_cue);
        TextView planView = findViewById(R.id.pause_plan);
        Button homeBtn = findViewById(R.id.pause_home_btn);
        Button openAnywayBtn = findViewById(R.id.pause_open_anyway_btn);
        ringView = findViewById(R.id.pause_breathing_ring);

        String label = blockedPkg.isEmpty()
            ? "Paused"
            : ScreenTimeHelper.resolveAppLabel(this, blockedPkg);
        appNameView.setText(label);

        SharedPreferences p = NativeStore.prefs(this);
        long lapStart = p.getLong(NativeStore.KEY_LAP_START, -1L);
        long accumulated = p.getLong(NativeStore.KEY_ACCUMULATED, 0L);
        long elapsed = accumulated + (lapStart > 0L ? Math.max(0L, System.currentTimeMillis() - lapStart) : 0L);
        long days = elapsed / DAY_MS;
        long hours = (elapsed % DAY_MS) / HOUR_MS;
        headlineView.setText("You're " + days + "d " + hours + "h in. Breathe.");

        String lastPlan = NativeStore.getLastPlan(this);
        if (!lastPlan.isEmpty()) {
            planView.setText("Last time you said: \"" + lastPlan + "\"");
            planView.setVisibility(View.VISIBLE);
        }

        ringView.setPhaseListener(cueView::setText);
        ringView.startBreathing();

        homeBtn.setOnClickListener(v -> handleGoHome());
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // Back must never reveal the blocked app underneath.
                handleGoHome();
            }
        });

        boolean strict = FocusGuardService.isInStrictHours(this);
        if (strict) {
            openAnywayBtn.setVisibility(View.GONE);
        } else {
            int pauseSec = FocusGuardService.getPauseSeconds(this);
            openAnywayBtn.setEnabled(false);
            openAnywayBtn.setText("Open anyway (" + pauseSec + "s)");
            countDownTimer = new CountDownTimer(pauseSec * 1000L, 1000L) {
                @Override
                public void onTick(long millisUntilFinished) {
                    long sec = Math.max(1L, (millisUntilFinished + 999L) / 1000L);
                    openAnywayBtn.setText("Open anyway (" + sec + "s)");
                }

                @Override
                public void onFinish() {
                    openAnywayBtn.setEnabled(true);
                    openAnywayBtn.setText("Open anyway");
                }
            }.start();

            openAnywayBtn.setOnClickListener(v -> handleOpenAnyway());
        }
    }

    private void handleGoHome() {
        recordOutboxEvent("defeated");
        if (!FocusGuardService.goHome()) {
            Intent home = new Intent(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_HOME)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(home);
        }
        finish();
        overridePendingTransition(0, 0);
    }

    private void handleOpenAnyway() {
        recordOutboxEvent("gave_in");
        int unlockMin = FocusGuardService.getUnlockMinutes(this);
        NativeStore.setUnlockUntil(this, blockedPkg, System.currentTimeMillis() + unlockMin * 60_000L);
        finish();
        overridePendingTransition(0, 0);
    }

    private void recordOutboxEvent(String outcome) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("kind", "urge");
            ev.put("at_ms", System.currentTimeMillis());
            ev.put("source", "blocker");
            ev.put("outcome", outcome);
            ev.put("package", blockedPkg);
            ev.put("client_event_id", UUID.randomUUID().toString());
            NativeStore.enqueueEvent(this, ev.toString());
        } catch (Exception ignored) {
            // Never trap the user on the pause screen.
        }
    }

    @Override
    protected void onDestroy() {
        if (countDownTimer != null) countDownTimer.cancel();
        if (ringView != null) ringView.stopBreathing();
        super.onDestroy();
    }
}
