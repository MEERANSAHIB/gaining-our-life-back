import React from 'react';
import {
  openAccessibilitySettings,
  openAppInfoSettings,
} from '../lib/native/focusGuard';

interface FocusGuardOnboardingProps {
  onRefresh: () => void;
}

export function FocusGuardOnboarding({
  onRefresh,
}: FocusGuardOnboardingProps): React.ReactElement {
  return (
    <div className="rounded-2xl border border-line bg-ground/60 p-4 space-y-3">
      <div className="text-sm font-semibold text-ink">Enable Focus Guard permission</div>
      <p className="text-xs text-mute">
        LifeBack watches <strong>only the name of the app being opened</strong> during a running
        lap. It never reads screen content, messages, or passwords.
      </p>
      <ol className="text-xs text-mute list-decimal list-inside space-y-1">
        <li>
          On Android 13+, sideloaded APKs need: <strong>App info → ⋮ → Allow restricted settings</strong>.
        </li>
        <li>
          Open <strong>Accessibility → Installed apps → LifeBack Focus Guard</strong> and toggle it on.
        </li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void openAppInfoSettings()}
          className="btn btn-quiet btn-sm"
        >
          1. App info
        </button>
        <button
          type="button"
          onClick={() => void openAccessibilitySettings()}
          className="btn btn-lamp btn-sm"
        >
          2. Accessibility settings
        </button>
        <button type="button" onClick={onRefresh} className="btn btn-quiet btn-sm">
          Recheck
        </button>
      </div>
    </div>
  );
}
