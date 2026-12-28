import React from 'react';
import { Group, Notice, Row, Sheet, Text } from '@apps-hub/ui';
import InflowCore from 'inflow-core';
import { LOAD_ERROR } from './messages.ts';

// Every money-out category, the same list a payment's own sheet has. One tap picks and the caller closes it.
export function CategorySheet({ visible, title, selected, onPick, onClose }: { visible: boolean; title: string; selected?: string | null; onPick: (category: string) => void; onClose: () => void }) {
  let names: string[] | null = [];
  try {
    if (visible) names = InflowCore.categories().out;
  } catch {
    names = null;
  }
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {names === null ? (
        <Notice tone="danger">{LOAD_ERROR}</Notice>
      ) : (
        <Group title="Choose a category">
          {names.map((name) => (
            <Row key={name} title={name} onPress={() => onPick(name)} trailing={selected === name ? <Text variant="meta" tone="accent">Selected</Text> : undefined} />
          ))}
        </Group>
      )}
    </Sheet>
  );
}
