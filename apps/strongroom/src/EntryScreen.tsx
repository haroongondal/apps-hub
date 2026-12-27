import React, { useEffect, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import { Button, Group, Header, Notice, Readout, Row, Screen, Sheet, Text, space } from '@apps-hub/ui';
import Vault, { type EntryView, type TotpCode } from 'strongroom-vault';
import { isLocked, messageOf } from './call.ts';
import { fixSteps } from './fix-steps.ts';
import { PassView } from './PassView.tsx';
import { groupCode, parseWifi, plural } from './forms.ts';
import { BackButton, HIDE_FROM_ACCESSIBILITY } from './parts.tsx';
import { forgetSessionCheck } from './vault-hints.ts';

type Secret = 'password' | 'number' | 'cvc' | 'code';
// A pass code is shown, never copied: the barcode is how it's used.
type Copyable = Exclude<Secret, 'code'> | 'username' | 'totp';

const MASK = '••••••••••••';
const LABEL: Record<Copyable | 'code', string> = { username: 'Username', password: 'Password', number: 'Card number', cvc: 'Security code', code: 'Code', totp: 'Authenticator code' };

interface Props {
  id: string;
  // Shown on arrival, such as the reminder to delete the screenshot a code was read from.
  notice?: string | null;
  onBack: () => void;
  onEdit: () => void;
  // Opens the steps left when this login has a new password its site hasn't taken yet.
  onFinish: () => void;
  onLocked: () => void;
}

export function EntryScreen({ id, notice = null, onBack, onEdit, onFinish, onLocked }: Props) {
  const [entry, setEntry] = useState<EntryView | null>(null);
  const [revealed, setRevealed] = useState<Partial<Record<Secret, string>>>({});
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'danger'; text: string } | null>(notice ? { tone: 'warn', text: notice } : null);
  const [deleting, setDeleting] = useState(false);
  const [code, setCode] = useState<TotpCode | null>(null);
  const [removingCode, setRemovingCode] = useState(false);

  const fail = (e: unknown) => (isLocked(e) ? onLocked() : setMessage({ tone: 'danger', text: messageOf(e) }));

  useEffect(() => {
    try {
      const found = Vault.entry(id);
      if (found) setEntry(found);
      else setMessage({ tone: 'danger', text: 'That entry is gone. Go back to the list and pick another.' });
    } catch (e) {
      fail(e);
    }
  }, [id]);

  // A shown secret doesn't outlive the app being in front.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && setRevealed({}));
    return () => sub.remove();
  }, []);

  // §15.5: the code refreshes on its own; one tick a second keeps the countdown honest and picks up the next code.
  const hasCode = entry?.type === 'login' && entry.totp !== undefined;
  useEffect(() => {
    if (!hasCode) {
      setCode(null);
      return;
    }
    const tick = () => {
      try {
        setCode(Vault.totpCode(id));
      } catch (e) {
        fail(e);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [id, hasCode]);

  const show = (field: Secret) => {
    try {
      setRevealed((r) => ({ ...r, [field]: Vault.reveal(id, field) }));
    } catch (e) {
      fail(e);
    }
  };

  const copy = (field: Copyable) => {
    try {
      Vault.copy(id, field);
      setMessage({ tone: 'ok', text: `${LABEL[field]} copied. The clipboard clears in 30 seconds.` });
    } catch (e) {
      fail(e);
    }
  };

  const remove = () => {
    setDeleting(false);
    try {
      Vault.remove(id);
      forgetSessionCheck();
      onBack();
    } catch (e) {
      fail(e);
    }
  };

  // Only the code goes; the password and the rest of the login stay as they are.
  const removeCode = () => {
    setRemovingCode(false);
    try {
      Vault.removeTotp(id);
      setEntry(Vault.entry(id));
      setMessage({ tone: 'ok', text: 'Authenticator code removed. The password is unchanged.' });
    } catch (e) {
      fail(e);
    }
  };

  const value = (text: string, secret = false) => (
    <Text variant="data" {...(secret ? HIDE_FROM_ACCESSIBILITY : {})}>
      {text}
    </Text>
  );

  // as: what a revealed value shows, when that is a part of it (a Wi-Fi pass reveals its whole code but shows only the password).
  const secretRow = (field: Secret, empty?: string, title = LABEL[field], as: (raw: string) => string = (raw) => raw) => (
    <Row
      key={field}
      title={title}
      subtitle={value(revealed[field] === undefined ? (empty ?? MASK) : as(revealed[field]), revealed[field] !== undefined)}
      trailing={
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          {revealed[field] === undefined ? (
            <Button label="Show" size="sm" variant="ghost" onPress={() => show(field)} accessibilityHint={`Shows the ${LABEL[field].toLowerCase()} on screen`} />
          ) : (
            <Button label="Hide" size="sm" variant="ghost" onPress={() => setRevealed((r) => ({ ...r, [field]: undefined }))} />
          )}
          {field !== 'code' && <Button label="Copy" size="sm" variant="ghost" onPress={() => copy(field)} />}
        </View>
      }
    />
  );

  const codeRow =
    entry?.type === 'login' && entry.totp ? (
      <Row
        key="totp"
        title="Authenticator code"
        subtitle={code ? <Readout value={groupCode(code.code)} label={`${plural(code.secondsLeft, 'second', 'seconds')} left`} /> : undefined}
        trailing={
          <Button
            label="Copy"
            size="sm"
            variant="ghost"
            onPress={() => copy('totp')}
            accessibilityHint="Copies the current code; the clipboard clears in 30 seconds"
          />
        }
      />
    ) : null;

  const steps = entry && fixSteps(entry);
  const fields: ReactNode[] = [];
  if (entry?.type === 'login') {
    if (codeRow) fields.push(codeRow);
    fields.push(
      <Row key="username" title="Username" subtitle={value(entry.username ?? '')} trailing={<Button label="Copy" size="sm" variant="ghost" onPress={() => copy('username')} />} />,
      secretRow('password'),
    );
    const places = [...(entry.sites ?? []), ...(entry.apps ?? [])];
    if (places.length) fields.push(<Row key="places" title="Websites and apps" subtitle={value(places.join('\n'))} />);
  } else if (entry?.type === 'card') {
    fields.push(
      <Row key="holder" title="Name on card" subtitle={value(entry.holder ?? '')} />,
      secretRow('number', `•••• ${entry.last4 ?? ''}`),
      <Row key="expiry" title="Expires" subtitle={value(expiry(entry))} />,
      secretRow('cvc'),
    );
  } else if (entry?.type === 'note') {
    fields.push(<Row key="text" title="Note" subtitle={value(entry.text ?? '')} />);
  } else if (entry?.type === 'pass') {
    if (entry.wifi) fields.push(secretRow('code', undefined, 'Wi-Fi password', (raw) => {
      const w = parseWifi(raw);
      return w ? w.password || 'None (open network)' : raw;
    }));
    else fields.push(<Row key="format" title="Format" subtitle={value(entry.format === 'code128' ? 'Code 128' : entry.format === 'ean13' ? 'EAN-13' : 'QR')} />, secretRow('code'));
    if (entry.expiresOn) fields.push(<Row key="expiresOn" title="Expires" subtitle={value(entry.expiresOn)} />);
  }
  if (entry && entry.type !== 'note' && entry.note) fields.push(<Row key="note" title="Note" subtitle={value(entry.note)} />);

  return (
    <Screen scroll>
      <BackButton onPress={onBack} />
      <Header title={entry?.name ?? 'Entry'} />
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {steps && (
        <Notice tone="warn" title={steps.title} action={<Button label="Finish" size="sm" onPress={onFinish} accessibilityLabel="Finish changing this password" />}>
          {steps.body}
        </Notice>
      )}
      {entry && (
        <>
          {entry.type === 'pass' && <PassView id={id} onLocked={onLocked} presentable={entry.presentable !== false} />}
          <Group>{fields}</Group>
          {entry.type === 'login' && entry.totp && (
            <Button label="Remove code" variant="secondary" onPress={() => setRemovingCode(true)} block />
          )}
          <Button label="Edit" variant="secondary" onPress={onEdit} block />
          <Button label="Delete" variant="danger" onPress={() => setDeleting(true)} block />
        </>
      )}
      <Sheet visible={deleting} onClose={() => setDeleting(false)} title="Delete this entry?" doneLabel="Cancel">
        <Text>{`${entry?.name ?? 'This entry'} will be removed from your vault. This can't be undone.`}</Text>
        <Button label="Delete" variant="danger" onPress={remove} block />
      </Sheet>
      <Sheet visible={removingCode} onClose={() => setRemovingCode(false)} title="Remove this code?" doneLabel="Cancel">
        <Text>The password stays. The authenticator code is removed from this login; you can add it again by scanning its QR.</Text>
        <Button label="Remove code" variant="danger" onPress={removeCode} block />
      </Sheet>
    </Screen>
  );
}

function expiry(e: EntryView): string {
  if (!e.expMonth && !e.expYear) return 'Not set';
  return `${e.expMonth ? String(e.expMonth).padStart(2, '0') : '--'}/${e.expYear ?? '----'}`;
}
