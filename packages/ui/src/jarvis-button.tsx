import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { Button } from './components.tsx';

/** How an app reaches the assistant. Neither call rejects. */
export interface JarvisOpener {
  /** Whether it can be opened right now. Asked after the screen is drawn, so it holds nothing up. */
  ready(): Promise<boolean>;
  /** Opens it over the app; false when it could not be opened. */
  open(): Promise<boolean>;
}

/**
 * The Jarvis button, for `trailing` of the first screen's `Header`. It is there only while Jarvis can be opened, and looks again each time the app
 * comes back, so it appears without a restart.
 */
export function JarvisButton({ jarvis }: { jarvis: JarvisOpener }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const look = () => void jarvis.ready().then(setShown);
    look();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') look();
    });
    return () => sub.remove();
  }, [jarvis]);
  if (!shown) return null;
  return <Button label="Jarvis" variant="secondary" size="sm" accessibilityHint="Opens Jarvis over this app and starts to listen" onPress={() => void jarvis.open().then(setShown)} />;
}
