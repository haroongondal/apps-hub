import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Group, Notice, Row, Segmented, Text, space } from '@apps-hub/ui';
import { apps, setAppEnabled, type AppInfo } from 'ai-hub-core';
import { useRefreshOnForeground } from './useRefreshOnForeground.ts';
import { BLOCKED_TEXT, PENDING_TEXT, STRONGROOM, lastUsedText, periodText, plainError, usageText } from './format.ts';

export function AppsGroup() {
  const [list, setList] = useState<AppInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => apps().then(setList).catch((e) => setError(plainError(e)));
  useEffect(() => {
    refresh();
  }, []);
  useRefreshOnForeground(refresh);

  const toggle = async (app: AppInfo, enabled: boolean) => {
    setError(null);
    try {
      await setAppEnabled(app.packageName, enabled);
      await refresh();
    } catch (e) {
      setError(plainError(e));
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <Group title="Apps">
        {list.map((app) =>
          app.packageName === STRONGROOM ? (
            <Row key={app.packageName} title={app.label} subtitle={BLOCKED_TEXT} />
          ) : (
            <Row
              key={app.packageName}
              title={app.label}
              subtitle={
                app.pending
                  ? PENDING_TEXT
                  : `${usageText(app)}. ${lastUsedText(app.lastUsed, Date.now())}.\nToday: ${periodText(app.today)}.\nLast 30 days: ${periodText(app.last30)}.`
              }
            >
              <Segmented
                accessibilityLabel={`AI for ${app.label}`}
                options={[
                  { key: 'on', label: 'On' },
                  { key: 'off', label: 'Off' },
                ]}
                value={app.enabled ? 'on' : 'off'}
                onChange={(key) => toggle(app, key === 'on')}
              />
            </Row>
          ),
        )}
      </Group>
      {list.length === 0 && <Text tone="muted">No app has asked to use AI yet.</Text>}
      {error && <Notice tone="danger">{error}</Notice>}
    </View>
  );
}
