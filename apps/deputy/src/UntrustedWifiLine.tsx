import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Text } from '@apps-hub/ui';
import DeputyAgent from 'deputy-agent';
import { UNTRUSTED_WIFI_LINE, shieldReader } from './wifiTrust';

const readShield = shieldReader(() => DeputyAgent.untrustedWifi());

// Mounted only on the OK card of a payment step, so TunnelWall is read only while that card is shown: once when it appears
// and again when Deputy comes back to the front. Screen only: it never reaches the gate, the run or the model.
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
