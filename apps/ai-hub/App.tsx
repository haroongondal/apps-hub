import React from 'react';
import { Header, Screen, ThemeProvider } from '@apps-hub/ui';
import { BRAND } from './src/brand';
import { AppsGroup, PendingNotices, useApps } from './src/AppsGroup';
import { KeysGroup } from './src/KeysGroup';
import { ModelsGroup } from './src/ModelsGroup';
import { RecentGroup } from './src/RecentGroup';

export default function App() {
  const apps = useApps();
  return (
    <ThemeProvider brand={BRAND}>
      <Screen scroll>
        <Header title="AI hub" />
        <PendingNotices apps={apps} />
        <KeysGroup />
        <ModelsGroup />
        <AppsGroup apps={apps} />
        <RecentGroup />
      </Screen>
    </ThemeProvider>
  );
}
