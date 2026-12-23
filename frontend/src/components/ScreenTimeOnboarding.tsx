import React from 'react';
import { openBatterySettings, openUsageAccessSettings } from '../lib/native/screenTime';

interface ScreenTimeOnboardingProps {
  onRefresh: () => void;
}

export function ScreenTimeOnboarding({ onRefresh }: ScreenTimeOnboardingProps): React.ReactElement {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <h3 className="text-base font-semibold text-ink">Allow Usage Access on Android</h3>
        <p className="text-sm text-mute">
          LifeBack reads daily foreground minutes <strong>only</strong> for the social apps you
          choose to track. Raw usage events and unrelated apps stay on your phone and are never
          uploaded.
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => void openUsageAccessSettings()}
          className="btn btn-lamp btn-sm"
        >
          Open Usage Access
        </button>
        <button
          type="button"
          onClick={() => void openBatterySettings()}
          className="btn btn-quiet btn-sm"
        >
          Battery: Unrestricted
        </button>
        <button type="button" onClick={onRefresh} className="btn btn-quiet btn-sm">
          I granted it
        </button>
      </div>
      <p className="text-xs text-faint">
        Note: social sites opened inside Chrome count as Chrome unless you choose to track Chrome
        itself.
      </p>
    </div>
  );
}
