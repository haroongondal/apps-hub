import { requireNativeModule } from 'expo';

interface NotchIslandModule {
  isRunning(): boolean;
  isServiceEnabled(): boolean;
  openAccessibilitySettings(): void;
  getSettings(): string;
  setSettings(json: string): void;
  isListenerAllowed(): boolean;
  openNotificationAccessSettings(): void;
}

export default requireNativeModule<NotchIslandModule>('NotchIsland');
