import { Button, Field, Group, Row, Text, space } from '@apps-hub/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { errorMessage } from '../library/use-library';

import { readName, saveName } from './about-you';
import { openKnowledge } from './worker';

export function AboutYouSettings() {
  const [name, setName] = useState('');
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    void openKnowledge()
      .then((kn) => readName(kn.lib.db))
      .then(setName)
      .catch((err) => setLine(errorMessage(err)));
  }, []);

  const save = async () => {
    try {
      await saveName((await openKnowledge()).lib.db, name);
      setLine('Saved.');
    } catch (err) {
      setLine(errorMessage(err));
    }
  };

  return (
    <Group title="About you" footer="Your name stays on this phone. Nexus sends it to the AI only with a question about you, so answers can tell your documents from other people's.">
      <View style={{ padding: space.lg, gap: space.md }}>
        <Field label="Your name" value={name} onChangeText={setName} placeholder="As it is on your documents" />
        <Button label="Save" variant="secondary" onPress={() => void save()} />
        {line ? <Text tone="muted">{line}</Text> : null}
      </View>
      <Row title="What Nexus knows" subtitle="See, add, change and delete what it remembers about you" onPress={() => router.push('/memory')} accessibilityHint="Opens the list" />
    </Group>
  );
}
