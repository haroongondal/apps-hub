import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Notice, Row, Segmented, Text, confirmAction, space } from '@apps-hub/ui';
import { apps, removeApp, setAppEnabled, type AppInfo } from 'ai-hub-core';
import { useRefreshOnForeground } from './useRefreshOnForeground.ts';
import { acceptResult, nextRequestId } from './read-order.ts';
import { BLOCKED_TEXT, GONE_TEXT, PENDING_TEXT, STRONGROOM, appLine, plainError } from './format.ts';
import { PENDING_SHOWN, morePendingText, pendingApps, pendingText } from './guide.ts';

export interface AppsState {
  list: AppInfo[];
  error: string | null;
  toggle: (app: AppInfo, enabled: boolean) => Promise<void>;
  remove: (app: AppInfo) => void;
}

/** The apps list, read once here so the notices at the top (AI2) and the Apps group below show the same state. */
export function useApps(onRemoved: () => void): AppsState {
  const [list, setList] = useState<AppInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reads = useRef(0);
  // Only the newest read lands: one started on coming back must not undo a toggle made after it.
  const refresh = () => {
    const id = nextRequestId(reads);
    return apps().then(
      (next) => acceptResult(reads.current, id) && setList(next),
      (e) => acceptResult(reads.current, id) && setError(plainError(e)),
    );
  };
  useEffect(() => {
    refresh();
  }, []);
  useRefreshOnForeground(refresh);

  const run = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
      await refresh();
    } catch (e) {
      setError(plainError(e));
    }
  };

  const toggle = (app: AppInfo, enabled: boolean) => run(() => setAppEnabled(app.packageName, enabled));

  const remove = (app: AppInfo) =>
    confirmAction({
      title: `Remove ${app.label}?`,
      message: 'Its counts and recent requests are removed. If you install it again, it has to ask to use AI again.',
      confirmLabel: 'Remove',
      onConfirm: () => void run(() => removeApp(app.packageName).then(onRemoved)),
    });

  return { list, error, toggle, remove };
}

/** AI2: "<App> wants to use AI" with Allow, at the top of the hub, where "Allow <app> in AI hub" in the other app lands. */
export function PendingNotices({ apps: state }: { apps: AppsState }) {
  const asking = pendingApps(state.list);
  if (asking.length === 0) return null;
  return (
    <View style={{ gap: space.sm }}>
      {asking.slice(0, PENDING_SHOWN).map((app) => (
        <Notice
          key={app.packageName}
          action={<Button label="Allow" size="sm" onPress={() => state.toggle(app, true)} accessibilityLabel={`Allow ${app.label} to use AI`} />}
        >
          {pendingText(app)}
        </Notice>
      ))}
      {asking.length > PENDING_SHOWN && <Text tone="muted">{morePendingText(asking.length - PENDING_SHOWN)}</Text>}
    </View>
  );
}

export function AppsGroup({ apps: { list, error, toggle, remove } }: { apps: AppsState }) {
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
              subtitle={app.installed ? (app.pending ? PENDING_TEXT : appLine(app, Date.now())) : GONE_TEXT}
              trailing={app.installed ? undefined : <Button label="Remove" variant="secondary" size="sm" onPress={() => remove(app)} accessibilityLabel={`Remove ${app.label}`} />}
            >
              {app.installed ? (
                <Segmented
                  accessibilityLabel={`AI for ${app.label}`}
                  options={[
                    { key: 'on', label: 'On' },
                    { key: 'off', label: 'Off' },
                  ]}
                  value={app.enabled ? 'on' : 'off'}
                  onChange={(key) => toggle(app, key === 'on')}
                />
              ) : null}
            </Row>
          ),
        )}
      </Group>
      {list.length === 0 && <Text tone="muted">No app has asked to use AI yet.</Text>}
      {error && <Notice tone="danger">{error}</Notice>}
    </View>
  );
}
