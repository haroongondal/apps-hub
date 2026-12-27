import React, { useState } from 'react';
import { View } from 'react-native';
import { Group, Row, space } from '@apps-hub/ui';
import type { AppsState } from './AppsGroup';
import { ModelsGroup } from './ModelsGroup';
import { tokensText } from './format.ts';

/** Model ids and token counts: rarely needed, so they stay closed until asked for. */
export function AdvancedGroup({ apps: { list } }: { apps: AppsState }) {
  const [open, setOpen] = useState(false);
  const used = list.filter((app) => app.calls > 0);
  return (
    <View style={{ gap: space.md }}>
      <Group>
        <Row
          title="Advanced"
          subtitle="Which model does each job, and what each app has used"
          onPress={() => setOpen((o) => !o)}
          accessibilityState={{ expanded: open }}
          accessibilityHint={open ? 'Hides the models and counts' : 'Shows the models and counts'}
        />
      </Group>
      {open && <ModelsGroup />}
      {open && used.length > 0 && (
        <Group title="Used by each app">
          {used.map((app) => (
            <Row key={app.packageName} title={app.label} subtitle={tokensText(app)} />
          ))}
        </Group>
      )}
    </View>
  );
}
