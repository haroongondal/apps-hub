import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { Text } from '@apps-hub/ui';
import { UNTRUSTED_WIFI_LINE, shieldReader } from './wifiTrust.ts';

const Wifi = requireOptionalNativeModule<{ untrustedWifi(): Promise<boolean> }>('InflowWifi');
const readShield = shieldReader(Wifi === null ? null : () => Wifi.untrustedWifi());

// Mounted only beside a waiting bill's Pay with Deputy button, so TunnelWall is read only while that screen is shown:
// once when it appears and again when Inflow comes back to the front. It changes nothing the button does.
export function UntrustedWifiLine() {
  const [untrusted, setUntrusted] = useState(false);
  useEffect(() => {
    let live = true;
    const check = () => {
      void readShield().then((u) => {
        if (live) setUntrusted(u);
      });
    };
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  if (!untrusted) return null;
  return (
    <Text variant="caption" tone="warn">
      {UNTRUSTED_WIFI_LINE}
    </Text>
  );
}
