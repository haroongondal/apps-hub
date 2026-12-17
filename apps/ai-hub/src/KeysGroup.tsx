import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { Button, Field, Group, Notice, Row, confirmAction, space } from '@apps-hub/ui';
import { addKey, clearKeys, keys, removeKey, testKey, type KeyInfo } from 'ai-hub-core';
import { keyHealthText, keysUnreadable, plainError } from './format.ts';
import { acceptResult, nextRequestId } from './read-order.ts';
import { useRefreshOnForeground } from './useRefreshOnForeground.ts';
import { GEMINI_FREE_WARNING, KEY_PAGES } from './guide.ts';

export function KeysGroup() {
  const [list, setList] = useState<KeyInfo[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reads = useRef(0);
  // Only the newest read lands, so a read from coming back cannot put a removed key back.
  const refresh = useCallback(() => {
    const id = nextRequestId(reads);
    return keys().then(
      (next) => acceptResult(reads.current, id) && setList(next),
      (e) => acceptResult(reads.current, id) && setError(plainError(e)),
    );
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  // Other apps' requests mark a key limited or refused while the hub is in the back.
  useRefreshOnForeground(refresh);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refresh();
    } catch (e) {
      setError(plainError(e));
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      await addKey(draft);
      setDraft('');
    });

  const confirmClear = () =>
    confirmAction({
      title: 'Remove all keys?',
      message: 'You will need to add your Gemini and Groq keys again.',
      confirmLabel: 'Remove all keys',
      onConfirm: () => run(clearKeys),
    });

  const confirmRemove = (key: KeyInfo) =>
    confirmAction({
      title: `Remove ${key.label}?`,
      confirmLabel: 'Remove',
      onConfirm: () => run(() => removeKey(key.index)),
    });

  return (
    <View style={{ gap: space.md }}>
      <Group title="Keys">
        {list.map((key) => (
          <Row
            key={key.index}
            title={key.label}
            subtitle={keyHealthText(key.health, Date.now())}
            trailing={
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button label="Test" variant="secondary" size="sm" disabled={busy} onPress={() => run(async () => void (await testKey(key.index)))} accessibilityLabel={`Test ${key.label}`} />
                <Button label="Remove" variant="secondary" size="sm" disabled={busy} onPress={() => confirmRemove(key)} accessibilityLabel={`Remove ${key.label}`} />
              </View>
            }
          />
        ))}
        <Row title="Add a key">
          <Field
            label="Gemini or Groq key"
            hint="Starts with AIza or AQ. for Gemini, or gsk_ for Groq."
            value={draft}
            onChangeText={setDraft}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            mono
          />
          <Button label="Add key" onPress={add} busy={busy} disabled={draft.trim().length === 0} />
        </Row>
        {KEY_PAGES.map((page) => (
          <Row
            key={page.service}
            title={page.label}
            subtitle={page.service === 'gemini' ? `Opens Google AI Studio in your browser. ${GEMINI_FREE_WARNING}` : 'Opens the Groq console in your browser.'}
            accessibilityHint="Opens in your browser"
            onPress={() => void Linking.openURL(page.url).catch(() => setError('No browser could open the page. Install or turn on a browser, then try again.'))}
          />
        ))}
      </Group>
      {list.length === 0 && !error && <Notice>Add a Gemini or Groq key to start.</Notice>}
      {error && (
        <Notice tone="danger" action={keysUnreadable(error) ? <Button label="Remove all keys" variant="secondary" tone="danger" onPress={confirmClear} /> : undefined}>
          {error}
        </Notice>
      )}
    </View>
  );
}
