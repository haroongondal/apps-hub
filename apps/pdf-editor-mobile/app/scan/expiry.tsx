import { Button, Field, Group, Header, Notice, Row, Screen, space, Text } from '@apps-hub/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { NexusLinks } from 'nexus-links';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { IconButton } from '../../src/library/icon-button';
import { openLibrary } from '../../src/library/open-library';
import { errorMessage } from '../../src/library/use-library';
import { startLink } from '../../src/links/readers';
import { outcomeText } from '../../src/nexus/action-links';
import { expiresLine, expiryReminder, findExpiryDates, readTypedDay, type ExpiryChoice } from '../../src/nexus/doc-expiry';
import { getScanService } from '../../src/scan/service';

// Runs on the phone only: the dates offered come from text this scan already has, and nothing is sent to an AI.
// Only the to-do's title ("Renew <scan title>") and its date go to Inflow, and only on the owner's tap.
export default function ExpiryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [title, setTitle] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [choices, setChoices] = useState<ExpiryChoice[]>([]);
  const [hasText, setHasText] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<'save' | 'remind' | 'clear' | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const lib = await openLibrary();
      const item = await lib.getItem(id);
      if (!item) throw new Error('This scan is no longer in the library.');
      const day = await lib.getExpiry(id);
      const text = (await (await getScanService()).pageTexts(id)).join('\n');
      if (!alive) return;
      setTitle(item.title);
      setSaved(day);
      setHasText(text.trim() !== '');
      setChoices(findExpiryDates(text));
      if (day) setTyped(`${day.slice(8)}/${day.slice(5, 7)}/${day.slice(0, 4)}`);
    })().catch((e: unknown) => alive && setError(`The scan couldn't be opened. ${errorMessage(e)}`));
    return () => {
      alive = false;
    };
  }, [id]);

  const day = readTypedDay(typed);
  const typedBad = typed.trim() !== '' && day === null;
  const reminder = day && title ? expiryReminder(title, day) : null;

  const pick = (choice: string) => {
    setTyped(`${choice.slice(8)}/${choice.slice(5, 7)}/${choice.slice(0, 4)}`);
    setOutcome(null);
  };

  const save = async (): Promise<boolean> => {
    if (!day) return false;
    await (await openLibrary()).setExpiry(id, day);
    setSaved(day);
    return true;
  };

  const act = (name: 'save' | 'remind' | 'clear', work: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(name);
    setOutcome(null);
    setError(null);
    work()
      .then(setOutcome)
      .catch((e: unknown) => setError(`The date wasn't saved. ${errorMessage(e)}`))
      .finally(() => setBusy(null));
  };

  const remind = () =>
    act('remind', async () => {
      if (!reminder || !(await save())) return null;
      return outcomeText(await startLink(NexusLinks, 'com.haroon.inflow.action.ADD_TODO', reminder.extras), 'Inflow');
    });

  const saveOnly = () => act('save', async () => ((await save()) ? 'Saved.' : null));

  const clear = () =>
    act('clear', async () => {
      await (await openLibrary()).setExpiry(id, null);
      setSaved(null);
      setTyped('');
      return 'The date is removed. A to-do already in Inflow stays there.';
    });

  return (
    <Screen scroll>
      <Header title="Expiry date" subtitle={title ?? undefined} trailing={<IconButton icon="arrow-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />} />
      {error ? <Notice tone="danger" title="Something went wrong">{error}</Notice> : null}
      {saved ? <Text accessibilityLiveRegion="polite">{expiresLine(saved)}</Text> : null}

      {choices.length ? (
        <View style={{ gap: space.sm }}>
          <Text tone="muted">Dates found in this scan's text</Text>
          <Group>
            {choices.map((c) => (
              <Row
                key={c.day}
                title={expiresLine(c.day).replace('Expires ', '')}
                subtitle={c.labelled ? 'Next to an expiry word' : undefined}
                onPress={() => pick(c.day)}
                accessibilityHint="Uses this date"
              />
            ))}
          </Group>
        </View>
      ) : (
        <Text tone="muted">
          {hasText ? 'No dates found in this scan\'s text. Type the date.' : 'Type the date. Once the scan is searchable, Nexus also offers dates it finds in its text.'}
        </Text>
      )}

      <Field
        label="Expires on (DD/MM/YYYY)"
        value={typed}
        onChangeText={(v) => {
          setTyped(v);
          setOutcome(null);
        }}
        placeholder="12/03/2027"
        autoCorrect={false}
        error={typedBad ? 'Type a real date, like 12/03/2027.' : null}
      />

      <View style={{ gap: space.sm }}>
        {reminder ? (
          <Button
            label="Save and remind me"
            block
            disabled={!!busy}
            busy={busy === 'remind'}
            onPress={remind}
            accessibilityHint="Saves the date, then opens Inflow to add a to-do two weeks before it expires"
          />
        ) : null}
        {reminder ? <Text tone="muted">Inflow will show '{reminder.title}' in its to-dos and daily summary.</Text> : null}
        {day && !reminder ? <Text tone="muted">It expires in under two weeks, so there is no time left for a reminder.</Text> : null}
        <Button label="Save date" block variant="secondary" disabled={!day || !!busy} busy={busy === 'save'} onPress={saveOnly} />
        {saved ? <Button label="Remove the date" block variant="secondary" disabled={!!busy} busy={busy === 'clear'} onPress={clear} /> : null}
        {outcome ? <Text tone="muted" accessibilityLiveRegion="polite">{outcome}</Text> : null}
      </View>
    </Screen>
  );
}
