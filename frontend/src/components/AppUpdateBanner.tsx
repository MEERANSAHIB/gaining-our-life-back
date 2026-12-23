import React from 'react';
import type { VersionCheckStatus } from '../lib/native/appVersion';
import type { AppVersionInfo } from '../types/detox';

interface AppUpdateBannerProps {
  status: VersionCheckStatus;
}

export function AppUpdateBanner({ status }: AppUpdateBannerProps): React.ReactElement | null {
  if (status.state === 'ok') return null;

  const info: AppVersionInfo = status.info;
  if (status.state === 'blocked') {
    return (
      <div
        className="fixed inset-0 z-50 bg-ground flex items-center justify-center p-6"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="updateRequiredTitle"
      >
        <div className="well max-w-md w-full p-6 space-y-4 text-center">
          <h2 id="updateRequiredTitle" className="title !text-[1.7rem]">
            Update required
          </h2>
          <p className="text-mute text-sm">
            This version of the app (build {status.currentVersionCode}) is no longer supported.
            Install build {info.latest_version_code} or newer to keep syncing safely.
          </p>
          <a
            href={info.download_url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-lamp w-full inline-flex items-center justify-center"
          >
            Download update
          </a>
        </div>
      </div>
    );
  }

  return (
    <div
      className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-l-4 border-lamp bg-surface rounded-r-2xl p-4"
      role="status"
    >
      <div className="text-sm text-mute">
        <strong className="text-ink">New app version available</strong> (build{' '}
        {info.latest_version_code}). Tap to update when ready.
      </div>
      <a
        href={info.download_url}
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-lamp btn-sm shrink-0 inline-flex items-center justify-center"
      >
        Update
      </a>
    </div>
  );
}
