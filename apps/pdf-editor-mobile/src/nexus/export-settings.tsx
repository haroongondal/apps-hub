import { Button, Group, Row, Segmented, space, Text } from '@apps-hub/ui';
import { Directory } from 'expo-file-system';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { openLibrary } from '../library/open-library';
import { itemFile } from '../library/paths';
import { errorMessage } from '../library/use-library';

import { buildExport, EXPORT_MIME, EXPORT_WARNING, exportFileName, libraryPort } from './export-notes';
import { openKnowledge } from './worker';

const OPTIONS = [
  { key: 'on', label: 'On' },
  { key: 'off', label: 'Off' },
] as const;

const cancelled = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'ERR_PICKER_CANCELLED' || /cancel/i.test(errorMessage(e));
};

/**
 * Only on the owner's tap, after the plain-text warning: they pick a folder in the system picker and one Markdown file is
 * written there. Nothing is saved anywhere else and nothing is sent. The picker grants access to that folder only, so no
 * storage permission is needed.
 */
async function exportNotes(documentText: boolean): Promise<string | null> {
  let dir: Awaited<ReturnType<typeof Directory.pickDirectoryAsync>>;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (cancelled(e)) return null;
    throw e;
  }
  const lib = await openLibrary();
  const kn = await openKnowledge();
  const now = Date.now();
  const text = await buildExport(
    libraryPort(lib, kn, async (id) => {
      const file = itemFile(id, 'note.md');
      return file.exists ? file.text() : null;
    }),
    { documentText, now },
  );
  // shortcut: the file API writes a picked (SAF) file in one go, so the export is joined in memory first; a 12 MB test library built in under a second.
  const name = exportFileName(now);
  dir.createFile(name, EXPORT_MIME).write(text);
  return name;
}

export function ExportNotes() {
  const [documentText, setDocumentText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);

  const run = () => {
    if (busy) return;
    setBusy(true);
    setLine(null);
    exportNotes(documentText)
      .then((name) => setLine(name ? `Saved ${name}.` : "You didn't save it."))
      .catch((e: unknown) => setLine(`The file wasn't saved. ${errorMessage(e)}`))
      .finally(() => setBusy(false));
  };

  const start = () =>
    Alert.alert('Export your notes?', EXPORT_WARNING, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Choose where to save', onPress: run },
    ]);

  return (
    <Group
      title="Export my notes"
      footer="One Markdown file with your notes, minutes and transcripts, newest first, saved where you pick. Messages, clips and runs read from your other apps, and items kept out of Nexus, are left out."
    >
      <Row
        title="Include text read from documents"
        subtitle="Text from your PDFs, scans and photos"
        trailing={
          <Segmented
            options={OPTIONS}
            value={documentText ? 'on' : 'off'}
            onChange={(key) => setDocumentText(key === 'on')}
            accessibilityLabel="Include text read from documents"
          />
        }
      />
      <View style={{ padding: space.lg, gap: space.md }}>
        <Text tone="muted">{EXPORT_WARNING}</Text>
        <Button label="Export my notes" variant="secondary" busy={busy} disabled={busy} onPress={start} />
        {line ? (
          <Text tone="muted" accessibilityLiveRegion="polite">
            {line}
          </Text>
        ) : null}
      </View>
    </Group>
  );
}
