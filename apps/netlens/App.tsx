import React, { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { TabBar, ThemeProvider } from '@apps-hub/ui';

import { ScanProvider } from './src/scan/ScanProvider';
import DiagnosticsScreen from './src/screens/DiagnosticsScreen';
import HomeScreen from './src/screens/HomeScreen';
import RouterScreen from './src/screens/RouterScreen';
import ScannerScreen, { type FilterKey } from './src/screens/ScannerScreen';

/**
 * Bottom navigation: Devices, Home, Router and Checks. Tabs unmount when hidden, but
 * the device scan lives in ScanProvider above them, so it survives tab changes. No external navigation dependency —
 * F-Droid footprint stays minimal with RN primitives only.
 */
type TabKey = 'scanner' | 'home' | 'router' | 'diagnostics';

const TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
  { key: 'scanner', label: 'Devices' },
  { key: 'home', label: 'Home' },
  { key: 'router', label: 'Router' },
  { key: 'diagnostics', label: 'Checks' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('scanner');
  // Where a button on another tab sends the owner: Devices filtered to phones (Home's "Tag a phone"), or the Router
  // tab's Deputy card (Checks' "Restart the router"). A tab tap clears both.
  // seq changes on every request, so asking for 'all' again resets a screen the owner had moved to Phones (W25 review nit).
  const [devicesFilter, setDevicesFilterState] = useState<{ filter: FilterKey; seq: number }>({ filter: 'all', seq: 0 });
  const setDevicesFilter = (filter: FilterKey): void => setDevicesFilterState((s) => ({ filter, seq: s.seq + 1 }));
  const [routerAt, setRouterAt] = useState<'deputy' | null>(null);
  const goTo = (tab: TabKey): void => {
    setDevicesFilter('all');
    setRouterAt(null);
    setActiveTab(tab);
  };

  // The new-device notification opens netlens://devices, a connection problem opens netlens://checks.
  useEffect(() => {
    const open = (url: string): void => {
      if (url.startsWith('netlens://devices')) {
        setDevicesFilter('all');
        setActiveTab('scanner');
      } else if (url.startsWith('netlens://checks')) {
        setActiveTab('diagnostics');
      }
    };
    // A tap that starts HomeNet sends no 'url' event.
    void Linking.getInitialURL().then((url) => {
      if (url !== null) open(url);
    });
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => sub.remove();
  }, []);

  return (
    <ThemeProvider brand="netlens">
      <ScanProvider>
        <View style={{ flex: 1 }}>
          {activeTab === 'scanner' ? (
            <ScannerScreen startFilter={devicesFilter.filter} filterSeq={devicesFilter.seq} />
          ) : activeTab === 'home' ? (
            <HomeScreen onTagPhone={() => { goTo('scanner'); setDevicesFilter('phones'); }} />
          ) : activeTab === 'router' ? (
            <RouterScreen at={routerAt} onAt={() => setRouterAt(null)} />
          ) : (
            <DiagnosticsScreen onRestartRouter={() => { goTo('router'); setRouterAt('deputy'); }} />
          )}
        </View>
        <TabBar tabs={TABS} value={activeTab} onChange={goTo} />
      </ScanProvider>
    </ThemeProvider>
  );
}
