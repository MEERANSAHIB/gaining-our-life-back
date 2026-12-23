import { Capacitor, registerPlugin } from '@capacitor/core';

export interface FocusGuardStatus {
  enabled: boolean;
  serviceActive: boolean;
}

interface FocusGuardPlugin {
  getStatus(): Promise<FocusGuardStatus>;
  openAppInfoSettings(): Promise<void>;
  openAccessibilitySettings(): Promise<void>;
  setConfig(): Promise<void>;
}

const FocusGuard = registerPlugin<FocusGuardPlugin>('FocusGuard');

export function focusGuardAvailable(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('FocusGuard');
}

export async function getFocusGuardStatus(): Promise<FocusGuardStatus> {
  if (!focusGuardAvailable()) return { enabled: false, serviceActive: false };
  try {
    return await FocusGuard.getStatus();
  } catch {
    return { enabled: false, serviceActive: false };
  }
}

export async function openAppInfoSettings(): Promise<void> {
  if (!focusGuardAvailable()) return;
  await FocusGuard.openAppInfoSettings().catch(() => undefined);
}

export async function openAccessibilitySettings(): Promise<void> {
  if (!focusGuardAvailable()) return;
  await FocusGuard.openAccessibilitySettings().catch(() => undefined);
}

export async function refreshFocusGuardConfig(): Promise<void> {
  if (!focusGuardAvailable()) return;
  await FocusGuard.setConfig().catch(() => undefined);
}
