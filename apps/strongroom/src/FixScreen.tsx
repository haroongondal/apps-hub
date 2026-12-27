import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Button, Group, Header, Notice, Row, Screen, Segmented, Text, confirmAction } from '@apps-hub/ui';
import Vault, { type EntryView } from 'strongroom-vault';
import { isLocked, messageOf } from './call.ts';
import { fixSteps, type FixSteps } from './fix-steps.ts';
import { GENERATE, generated } from './forms.ts';
import { BackButton } from './parts.tsx';
import { forgetSessionCheck } from './vault-hints.ts';

interface Props {
  id: string;
  // Why it is on today's list; absent when it was opened to be finished.
  why?: string;
  onBack: () => void;
  onLocked: () => void;
}

// One login of "Fix 5 today". Everything that matters is in the vault after each tap, so leaving at any point loses nothing.
export function FixScreen({ id, why, onBack, onLocked }: Props) {
  const [entry, setEntry] = useState<EntryView | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [kind, setKind] = useState('20s');

  const attempt = (act: () => void) => {
    try {
      act();
    } catch (e) {
      if (isLocked(e)) onLocked();
      else setMessage({ tone: 'danger', text: messageOf(e) });
    }
  };
  const read = () => {
    const found = Vault.entry(id);
    setEntry(found);
    if (!found) setMessage({ tone: 'danger', text: 'That login is gone. Go back and pick another.' });
  };
  useEffect(() => attempt(read), [id]);
  // Back from the site: a sync may have changed the login meanwhile.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && attempt(read));
    return () => sub.remove();
  }, [id]);

  const run = (act: () => void, then: () => void) =>
    attempt(() => {
      setMessage(null);
      try {
        act();
      } catch (e) {
        read(); // refused because it changed: show it as it is now
        throw e;
      }
      forgetSessionCheck();
      then();
    });

  const make = () => run(() => Vault.replacePassword(id, ...generated(kind)), read);
  const copy = (c: FixSteps['copies'][number]) =>
    attempt(() => {
      Vault.copy(c.id, c.field);
      setMessage({ tone: 'ok', text: `${c.title} copied. The clipboard clears in 30 seconds.` });
    });
  const skip = () =>
    attempt(() => {
      Vault.skipFix(id);
      onBack();
    });
  const accepted = (shown: 'new' | 'other') =>
    confirmAction({
      ...(entry?.fix?.accepted
        ? { title: 'Keep the password this login has now?', message: "The new one you made before is deleted from this phone and can't be brought back.", confirmLabel: 'Keep it' }
        : shown === 'new'
          ? {
              title: 'Delete the old password?',
              message: "Do this only after you signed in to the site with the new password. The old one can't be brought back. This phone keeps a copy of the new one for 30 days, in case another device changes it back.",
              confirmLabel: 'Delete old password',
            }
          : {
              title: 'Keep only the password this login has now?',
              message: "Do this only after you signed in to the site with the password this login has now. The others can't be brought back.",
              confirmLabel: 'Delete the others',
            }),
      onConfirm: () => run(() => Vault.acceptNewPassword(id, shown), onBack),
    });
  const putBack = (how: 'now' | 'ask') => {
    const put = () => run(() => Vault.putNewPasswordBack(id), read);
    if (how === 'now') return put();
    confirmAction({
      title: 'Put the new password back?',
      message: "It replaces the password this login has now, which can't be brought back.",
      confirmLabel: 'Put it back',
      onConfirm: put,
    });
  };
  const goBack = () =>
    confirmAction({
      title: 'Go back to the old password?',
      message: "Do this only if the site still takes the old password. The new one is deleted and can't be brought back.",
      confirmLabel: 'Delete new password',
      onConfirm: () => run(() => Vault.restoreOldPassword(id), read),
    });

  const steps = entry && fixSteps(entry);
  const openSite = entry?.sites?.length ? (
    <Button label="Open site" variant="secondary" onPress={() => attempt(() => Vault.openSite(id))} accessibilityHint="Opens the saved website in your browser" block />
  ) : (
    <Text tone="muted">No website is saved for this login, so open its app or site yourself.</Text>
  );

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title={entry?.name || 'Change a password'} subtitle={entry?.username} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {entry && !steps && (
        <>
          {why && <Text tone="muted">{why}</Text>}
          <Text>Sign in to the site first and find where it changes the password. Then make the new one here.</Text>
          {openSite}
          <Segmented options={GENERATE} value={kind} onChange={setKind} accessibilityLabel="New password style" />
          <Button label="Make and save a new password" onPress={make} accessibilityHint="Your old password is kept until you say the site took the new one" block />
          {why && <Button label="Skip for today" variant="ghost" onPress={skip} />}
        </>
      )}
      {steps && (
        <>
          <Notice tone="warn" title={steps.title}>
            {steps.body}
          </Notice>
          <Group>
            {steps.copies.map((c) => (
              <Row key={c.title} title={c.title} subtitle={c.subtitle} trailing={<Button label="Copy" size="sm" variant="ghost" onPress={() => copy(c)} accessibilityLabel={`Copy: ${c.title}`} />} />
            ))}
          </Group>
          {openSite}
          {steps.putBack && <Button label="Put the new password back" onPress={() => steps.putBack && putBack(steps.putBack)} block />}
          {steps.accept && <Button label={steps.acceptLabel} variant={steps.putBack ? 'secondary' : 'primary'} onPress={() => steps.accept && accepted(steps.accept)} block />}
          {steps.goBack && <Button label="Go back to the old password" variant="ghost" onPress={goBack} />}
        </>
      )}
    </Screen>
  );
}
