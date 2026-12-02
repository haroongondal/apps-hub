import { formatMb } from '@apps-hub/media-core';
import { Button, Group, Header, Notice, Row, Screen } from '@apps-hub/ui';
import * as FileSystem from 'expo-file-system/legacy';
import { router, useLocalSearchParams } from 'expo-router';

import { isDesignCopy } from '../src/editor/design-intake.ts';

// "Open this design?": a design file another app shared or opened with Design Editor. The copy stays in the app's own
// folder; it opens in the editor only when the owner taps Open, and Don't open deletes it.
export default function OpenSharedDesign() {
  const { uri, title, bytes, pages, note } = useLocalSearchParams<{ uri?: string; title?: string; bytes?: string; pages?: string; note?: string; at?: string }>();
  const copy = uri && isDesignCopy(uri, FileSystem.documentDirectory ?? '') ? uri : null;
  const name = title || 'Shared design';
  const count = Number(pages) || 1;

  function open() {
    if (!copy) return;
    router.dismissTo({ pathname: '/editor', params: { name, shared: copy } });
  }

  async function skip() {
    if (copy) await FileSystem.deleteAsync(copy, { idempotent: true }).catch(() => undefined);
    router.dismissTo('/');
  }

  return (
    <Screen scroll>
      <Header title="Open this design?" subtitle="Another app sent this design to Design Editor. Nothing changes until you open it." />
      {note || !copy ? (
        <>
          <Notice tone="warn" title="This file can't be opened">{note || "Couldn't find that design. Share it again."}</Notice>
          <Button label="Back to Design Editor" variant="secondary" block onPress={() => router.dismissTo('/')} />
        </>
      ) : (
        <>
          <Group footer="If you have changes that aren't saved yet, the editor asks before it replaces them.">
            <Row title={name} subtitle={`${count} ${count === 1 ? 'page' : 'pages'} · ${formatMb(Number(bytes) || 0)}`} />
          </Group>
          <Group>
            <Button label="Open" block onPress={open} accessibilityHint="Opens this design in the editor" />
            <Button label="Don't open" variant="ghost" block onPress={skip} accessibilityHint="Deletes the copy Design Editor made" />
          </Group>
        </>
      )}
    </Screen>
  );
}
