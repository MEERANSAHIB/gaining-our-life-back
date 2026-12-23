package com.gainingourlifeback.app;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;

/**
 * Lightweight animated breathing ring (4s inhale, 4s hold, 6s exhale) for PauseActivity (F2).
 */
public class BreathingRingView extends View {

    public interface PhaseListener {
        void onPhaseChanged(String cue);
    }

    private static final long CYCLE_MS = 14_000L;
    private final Paint outerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private float progress = 0f;
    private ValueAnimator animator;
    private PhaseListener phaseListener;
    private String lastCue = "";

    public BreathingRingView(Context context) {
        super(context);
        init();
    }

    public BreathingRingView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    private void init() {
        outerPaint.setStyle(Paint.Style.FILL);
        outerPaint.setColor(Color.parseColor("#226BA3FF"));

        ringPaint.setStyle(Paint.Style.STROKE);
        ringPaint.setStrokeWidth(10f);
        ringPaint.setColor(Color.parseColor("#6BA3FF"));
    }

    public void setPhaseListener(PhaseListener listener) {
        this.phaseListener = listener;
    }

    public void startBreathing() {
        stopBreathing();
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(CYCLE_MS);
        animator.setRepeatCount(ValueAnimator.INFINITE);
        animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(anim -> {
            float t = (float) anim.getAnimatedValue();
            float elapsedSec = t * 14f;
            String cue;
            if (elapsedSec < 4f) {
                float p = elapsedSec / 4f;
                progress = 0.55f + 0.45f * easeInOut(p);
                cue = "Breathe in";
            } else if (elapsedSec < 8f) {
                progress = 1.0f;
                cue = "Hold gently";
            } else {
                float p = (elapsedSec - 8f) / 6f;
                progress = 1.0f - 0.45f * easeInOut(p);
                cue = "Breathe out";
            }
            if (!cue.equals(lastCue)) {
                lastCue = cue;
                if (phaseListener != null) phaseListener.onPhaseChanged(cue);
            }
            invalidate();
        });
        animator.start();
    }

    public void stopBreathing() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
    }

    private static float easeInOut(float x) {
        return (float) (0.5 - 0.5 * Math.cos(Math.PI * x));
    }

    @Override
    protected void onDetachedFromWindow() {
        stopBreathing();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float cx = getWidth() / 2f;
        float cy = getHeight() / 2f;
        float maxRadius = Math.min(cx, cy) - 16f;
        float radius = maxRadius * progress;
        canvas.drawCircle(cx, cy, radius, outerPaint);
        canvas.drawCircle(cx, cy, radius, ringPaint);
    }
}
