import { requireNativeModule } from 'expo';

interface NotchIslandModule {
  isRunning(): boolean;
  isServiceEnabled(): boolean;
  openAccessibilitySettings(): void;
  /** The Notch was on, is off now, and the person has not chosen to keep it off. */
  wentOff(): boolean;
  keepOff(): void;
  getSettings(): string;
  setSettings(json: string): void;
  isListenerAllowed(): boolean;
  openNotificationAccessSettings(): void;
}

export default requireNativeModule<NotchIslandModule>('NotchIsland');
