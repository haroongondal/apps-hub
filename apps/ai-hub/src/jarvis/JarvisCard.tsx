import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Notice, Segmented, Sheet, Text, ThemeProvider, space } from '@apps-hub/ui';
import { jarvis } from 'ai-hub-core';
import { BRAND } from '../brand.ts';
import { plainError } from '../format.ts';
import { mayDo } from './entry.ts';
import { ask, offerLabel, phoneAnswer, readWithDeputy, toDeputy, type Answer, type Port } from './flow.ts';
import { MoneyChange } from './MoneyChange.tsx';
import { MAX_SENTENCE } from './pick.ts';
import { comingAnswer, moneyAnswer, nextDays, thisMonth } from './private.ts';
import { LANGUAGES, heardFrom, languageOf, type LanguageId } from './speech.ts';

const LANGUAGE_OPTIONS = LANGUAGES.map((l) => ({ key: l.id, label: l.label }));

/**
 * The card over the app in front. `own` comes from the screen's class (JarvisActivity or JarvisAssistActivity), not from whoever started it;
 * `card` is its number, which the native side asks for before it acts.
 * It opens listening; closing it, leaving it or opening it again forgets what was asked.
 */
export function JarvisCard({ own, card = 0 }: { own?: boolean; card?: number }) {
  const [current, setCurrent] = useState(card);
  useEffect(() => {
    const sub = jarvis.addListener('onRestart', (e) => {
      if (e.own === (own === true)) setCurrent(e.card);
    });
    return () => sub.remove();
  }, [own]);
  return (
    <ThemeProvider brand={BRAND}>
      <Card key={current} own={own === true} card={current} />
    </ThemeProvider>
  );
}

function Card({ own, card }: { own: boolean; card: number }) {
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState<'listening' | 'working' | null>(null);
  const [language, setLanguage] = useState<LanguageId>(() => languageOf(jarvis.getLanguage()).id);

  const [from] = useState(() => jarvis.openedFrom(card));

  const close = () => jarvis.closeCard(card);
  const may = () => mayDo(own, jarvis.isLocked());

  // A card that was closed or replaced must not act any more: its answer may still be on the way.
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  // The words leave the card before another app opens over it: that app, or Deputy at work, may show this one again.
  const port: Port = {
    from,
    ask: jarvis.ask,
    facts: jarvis.phoneFacts,
    switchedOff: (app) => jarvis.switchedOff(card, app),
    unlock: () => jarvis.unlock(card),
    readInflow: (share, from, to) => jarvis.readInflow(card, share, from, to),
    readBroker: () => jarvis.readBroker(card),
    handOver: async (action, extras) => {
      if (!alive.current) return 'cancelled';
      setText('');
      setAnswer(null);
      return jarvis.handOver(card, action, extras);
    },
  };

  const work = async (job: () => Promise<Answer>) => {
    setBusy('working');
    setAnswer(null);
    try {
      const next = await job();
      if (!alive.current) return;
      if (next.close) close();
      else setAnswer(next);
    } catch (e) {
      setAnswer({ lines: [plainError(e)], tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };

  const send = (sentence: string) => work(() => ask(sentence, port, Date.now()));

  const speak = async () => {
    setBusy('listening');
    setAnswer(null);
    let heard: ReturnType<typeof heardFrom>;
    try {
      heard = heardFrom(await jarvis.listen(card, languageOf(language).tag, 'What can Jarvis do for you?'), language);
    } catch (e) {
      heard = { error: plainError(e) };
    }
    if (!alive.current) return;
    setBusy(null);
    if (heard.error) setAnswer({ lines: [heard.error], tone: 'danger' });
    if (!heard.text) return;
    setText(heard.text);
    if (may().send) await send(heard.text);
  };

  useEffect(() => {
    if (may().listen) void speak();
  }, []);

  const pickLanguage = (id: LanguageId) => {
    jarvis.setLanguage(id);
    setLanguage(id);
  };

  const takeOffer = (offer: NonNullable<Answer['offer']>) => {
    if (offer === 'deputy') void work(() => toDeputy(text, port));
    else if (offer === 'broker') void work(() => readWithDeputy(port));
    else if (offer === from || jarvis.openApp(offer)) close();
    else setAnswer({ lines: ["Inflow isn't installed. Get it from the Store."], tone: 'danger' });
  };

  return (
    <Sheet visible title="Jarvis" doneLabel="Close" onClose={() => close()}>
      <View style={{ gap: space.md }}>
        <Field
          label="Ask, or say what to do"
          hint={own ? undefined : 'Check the words, then tap Ask.'}
          placeholder="When is my next alarm?"
          value={text}
          onChangeText={(next) => {
            setText(next);
            setAnswer(null); // it was about the old words
          }}
          maxLength={MAX_SENTENCE}
          editable={!busy}
          returnKeyType="send"
          onSubmitEditing={() => void send(text)}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button label="Ask" onPress={() => void send(text)} busy={busy === 'working'} disabled={!!busy || !text.trim()} />
          <Button label={busy === 'listening' ? 'Listening' : 'Speak'} variant="secondary" onPress={() => void speak()} disabled={!!busy} accessibilityHint="Opens the phone's speech window" />
        </View>
        {/* These three ask no AI, so they work offline too. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button label="Money this month" size="sm" variant="ghost" onPress={() => void work(() => moneyAnswer({ direction: 'out', category: null, ...thisMonth(Date.now()) }, port, Date.now()))} disabled={!!busy} accessibilityHint="Money out this month, from Inflow, after your fingerprint" />
          <Button label="Coming up" size="sm" variant="ghost" onPress={() => void work(() => comingAnswer(nextDays(Date.now()), port, Date.now()))} disabled={!!busy} accessibilityHint="Bills, meetings and to-dos of the next seven days, from Inflow, after your fingerprint" />
          <Button label="About this phone" size="sm" variant="ghost" onPress={() => setAnswer(phoneAnswer(jarvis.phoneFacts(), Date.now()))} disabled={!!busy} accessibilityHint="Time, next alarm, battery and storage" />
        </View>
      </View>
      {answer && (
        <Notice
          tone={answer.tone ?? 'accent'}
          action={answer.offer && <Button label={offerLabel(answer.offer, from)} size="sm" onPress={() => takeOffer(answer.offer!)} />}
        >
          {answer.understood && (
            <Text variant="meta" tone="muted">
              {answer.understood}
            </Text>
          )}
          {answer.lines.map((line) => (
            <Text key={line}>{line}</Text>
          ))}
        </Notice>
      )}
      {answer?.money && <MoneyChange ask={answer.money} onChange={(next) => void work(() => moneyAnswer(next, port, Date.now()))} />}
      <Segmented options={LANGUAGE_OPTIONS} value={language} onChange={pickLanguage} accessibilityLabel="Language to listen in" />
    </Sheet>
  );
}
