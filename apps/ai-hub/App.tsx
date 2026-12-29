import React from 'react';
import { Header, Screen, ThemeProvider } from '@apps-hub/ui';
import { BRAND } from './src/brand';
import { AdvancedGroup } from './src/AdvancedGroup';
import { AppsGroup, PendingNotices, useApps } from './src/AppsGroup';
import { JarvisGroup } from './src/jarvis/JarvisGroup';
import { KeysGroup } from './src/KeysGroup';
import { NewestFailure, RecentGroup, useCalls } from './src/RecentGroup';

export default function App() {
  const calls = useCalls();
  const apps = useApps(calls.refresh);
  return (
    <ThemeProvider brand={BRAND}>
      <Screen scroll>
        <Header title="AI hub" />
        <PendingNotices apps={apps} />
        <NewestFailure calls={calls} />
        <KeysGroup />
        <JarvisGroup />
        <AppsGroup apps={apps} />
        <RecentGroup calls={calls} />
        <AdvancedGroup apps={apps} />
      </Screen>
    </ThemeProvider>
  );
}
