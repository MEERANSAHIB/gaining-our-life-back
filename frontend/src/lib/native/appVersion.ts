import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { api } from '../../api/client';
import type { AppVersionInfo } from '../../types/detox';

export type VersionCheckStatus =
  | { state: 'ok'; currentVersionCode?: number; currentVersionName?: string }
  | { state: 'update'; info: AppVersionInfo; currentVersionCode: number }
  | { state: 'blocked'; info: AppVersionInfo; currentVersionCode: number };

/** Compare installed Android APK versionCode against the backend's version endpoint (P0 §2.4). */
export async function checkAppVersion(): Promise<VersionCheckStatus> {
  if (Capacitor.getPlatform() !== 'android') {
    return { state: 'ok' };
  }
  try {
    const [appInfo, remote] = await Promise.all([App.getInfo(), api.getAppVersion()]);
    const currentCode = Number.parseInt(appInfo.build, 10);
    if (!Number.isFinite(currentCode)) return { state: 'ok' };

    if (currentCode < remote.min_supported_version_code) {
      return { state: 'blocked', info: remote, currentVersionCode: currentCode };
    }
    if (currentCode < remote.latest_version_code) {
      return { state: 'update', info: remote, currentVersionCode: currentCode };
    }
    return {
      state: 'ok',
      currentVersionCode: currentCode,
      currentVersionName: appInfo.version,
    };
  } catch {
    return { state: 'ok' };
  }
}
