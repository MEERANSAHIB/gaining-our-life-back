import { Capacitor, registerPlugin } from '@capacitor/core';

interface LapNotificationPlugin {
  show(): Promise<void>;
  hide(): Promise<void>;
}

const LapNotification = registerPlugin<LapNotificationPlugin>('LapNotification');

function available(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('LapNotification');
}

export async function refreshLapNotification(enabled: boolean): Promise<void> {
  if (!available()) return;
  try {
    if (enabled) await LapNotification.show();
    else await LapNotification.hide();
  } catch {
    // Non-fatal on older APKs or when notification permission is denied.
  }
}
