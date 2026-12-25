// Keeps the screen on while a song is open.
import { KeepAwake } from '@capacitor-community/keep-awake';

export async function keepScreenOn(on: boolean): Promise<void> {
  try {
    await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
  } catch {
    // Not supported (some desktop browsers): the screen just follows the system setting.
  }
}
