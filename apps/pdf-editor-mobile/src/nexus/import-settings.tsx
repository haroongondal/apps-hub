import { Button, Group, space, Text } from '@apps-hub/ui';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { openLibrary } from '../library/open-library';
import { itemFile } from '../library/paths';
import { errorMessage } from '../library/use-library';

import { addNote } from './capture';
import { importLine, newNotes, parseNotesFile } from './import-notes';

const PAGE = 100;

async function existingNotes(): Promise<string[]> {
  const lib = await openLibrary();
  const texts: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const items = await lib.list({ everywhere: true, kind: 'note', ownOnly: true, offset, limit: PAGE });
    for (const item of items) {
      const file = itemFile(item.id, 'note.md');
      if (file.exists) texts.push(await file.text());
    }
    if (items.length < PAGE) return texts;
  }
}

async function importNotes(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain'], copyToCacheDirectory: true });
  const asset = res.assets?.[0];
  if (res.canceled || !asset) return null;
  const picked = new File(asset.uri);
  try {
    const parsed = parseNotesFile(await picked.text());
    if (!parsed.ok) return parsed.reason;
    const { add, skipped } = newNotes(parsed.texts, await existingNotes());
    for (const text of add) await addNote(text, parsed.written?.get(text) ?? null);
    return importLine(add.length, skipped, parsed.dropped);
  } finally {
    picked.delete();
  }
}

export function ImportNotes() {
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);

  const run = () => {
    if (busy) return;
    setBusy(true);
    setLine(null);
    importNotes()
      .then((said) => setLine(said ?? "You didn't pick a file."))
      .catch((e: unknown) => setLine(`The notes weren't imported. ${errorMessage(e)}`))
      .finally(() => setBusy(false));
  };

  const start = () =>
    Alert.alert('Import notes?', 'Each note is added to Nexus like a note you typed, and Nexus then sends its text to AI hub to make it searchable. Notes already here are skipped.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Choose a file', onPress: run },
    ]);

  return (
    <Group
      title="Import notes"
      footer="Adds the notes from a file you pick, for example your Google Keep notes saved as keep-notes.json. Nothing is deleted, and importing the same file twice adds nothing new."
    >
      <View style={{ padding: space.lg, gap: space.md }}>
        <Button label="Import notes" variant="secondary" busy={busy} disabled={busy} onPress={start} />
        {line ? (
          <Text tone="muted" accessibilityLiveRegion="polite">
            {line}
          </Text>
        ) : null}
      </View>
    </Group>
  );
}
