import { Capacitor, registerPlugin } from '@capacitor/core';
import type { ScreenTimeDayItem } from '../../types/detox';

export interface InstalledAppInfo {
  package: string;
  label: string;
  iconBase64: string;
}

export interface RelapseEvalResult {
  detected: boolean;
  package?: string;
  label?: string;
  relapsedAtMs?: number;
  totalUsageMs?: number;
}

interface ScreenTimePlugin {
  getPermissionStatus(): Promise<{ granted: boolean }>;
  openPermissionSettings(): Promise<void>;
  openBatterySettings(): Promise<void>;
  getDailyTotals(opts?: { fromDay?: string; toDay?: string }): Promise<{ days: ScreenTimeDayItem[] }>;
  getInstalledApps(): Promise<{ apps: InstalledAppInfo[] }>;
  evaluateNow(): Promise<RelapseEvalResult>;
}

const ScreenTime = registerPlugin<ScreenTimePlugin>('ScreenTime');

export function screenTimeAvailable(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('ScreenTime');
}

export async function getScreenTimePermission(): Promise<boolean> {
  if (!screenTimeAvailable()) return false;
  try {
    const res = await ScreenTime.getPermissionStatus();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openUsageAccessSettings(): Promise<void> {
  if (!screenTimeAvailable()) return;
  await ScreenTime.openPermissionSettings().catch(() => undefined);
}

export async function openBatterySettings(): Promise<void> {
  if (!screenTimeAvailable()) return;
  await ScreenTime.openBatterySettings().catch(() => undefined);
}

export async function fetchNativeDailyTotals(
  fromDay?: string,
  toDay?: string,
): Promise<ScreenTimeDayItem[]> {
  if (!screenTimeAvailable()) return [];
  try {
    const res = await ScreenTime.getDailyTotals({ fromDay, toDay });
    return Array.isArray(res.days) ? res.days : [];
  } catch {
    return [];
  }
}

export async function fetchInstalledApps(): Promise<InstalledAppInfo[]> {
  if (!screenTimeAvailable()) return [];
  try {
    const res = await ScreenTime.getInstalledApps();
    return Array.isArray(res.apps) ? res.apps : [];
  } catch {
    return [];
  }
}

export async function evaluateRelapseNow(): Promise<RelapseEvalResult> {
  if (!screenTimeAvailable()) return { detected: false };
  try {
    return await ScreenTime.evaluateNow();
  } catch {
    return { detected: false };
  }
}
