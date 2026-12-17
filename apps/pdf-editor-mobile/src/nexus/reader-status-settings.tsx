import { Group, Text, space } from '@apps-hub/ui';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { readerLine, readReaderStatus } from './reader-status';
import { openKnowledge } from './worker';

const REFRESH_MS = 3000;

export function ReaderStatusSettings() {
  const [line, setLine] = useState('Checking the PDF reader.');

  useEffect(() => {
    let alive = true;
    const load = () =>
      openKnowledge()
        .then((kn) => readReaderStatus(kn.lib.db))
        .then((s) => alive && setLine(readerLine(s, Date.now())))
        .catch((err) => console.warn('Could not read the PDF reader status', err));
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <Group title="PDF reader" footer="Nexus reads the text of PDFs you added by sharing while the app is open. This is the last thing it did.">
      <View style={{ padding: space.lg }}>
        <Text>{line}</Text>
      </View>
    </Group>
  );
}
