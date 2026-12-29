import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Group, Row, space } from '@apps-hub/ui';
import { CATEGORIES } from './inflow.ts';
import { stepMonth, type MoneyAsk } from './private.ts';

/** Under a total: the month before or after, or another category. It reads Inflow again and asks no AI. */
export function MoneyChange({ ask, onChange }: { ask: MoneyAsk; onChange: (next: MoneyAsk) => void }) {
  const [picking, setPicking] = useState(false);
  const before = stepMonth(ask, -1, Date.now());
  const after = stepMonth(ask, 1, Date.now());
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label="Month before" size="sm" variant="secondary" disabled={!before} onPress={() => before && onChange(before)} />
        <Button label="Month after" size="sm" variant="secondary" disabled={!after} onPress={() => after && onChange(after)} />
        <Button label={picking ? 'Keep category' : 'Change category'} size="sm" variant="secondary" onPress={() => setPicking((p) => !p)} />
      </View>
      {picking && (
        <Group title="Category">
          {[null, ...CATEGORIES[ask.direction]].map((category) => (
            <Row key={category ?? ''} title={category ?? 'All categories'} accessibilityState={{ selected: category === ask.category }} onPress={() => onChange({ ...ask, category })} />
          ))}
        </Group>
      )}
    </View>
  );
}
