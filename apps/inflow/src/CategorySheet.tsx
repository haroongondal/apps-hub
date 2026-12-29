import React from 'react';
import { Group, Notice, Row, Sheet } from '@apps-hub/ui';
import InflowCore from 'inflow-core';
import { LOAD_ERROR } from './messages.ts';

// Every money-out category, the same list a payment's own sheet has. One tap picks and the caller closes it.
export function CategorySheet({ visible, title, onPick, onClose }: { visible: boolean; title: string; onPick: (category: string) => void; onClose: () => void }) {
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
            <Row key={name} title={name} onPress={() => onPick(name)} />
          ))}
        </Group>
      )}
    </Sheet>
  );
}
