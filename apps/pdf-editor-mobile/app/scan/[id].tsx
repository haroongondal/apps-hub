import type { Item } from '@apps-hub/library-core';
import type { ScanPage } from '@apps-hub/scan-core';
import { Button, Header, Notice, Screen, radius, space, Text, useTheme } from '@apps-hub/ui';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { IconButton } from '../../src/library/icon-button';
import { openLibrary } from '../../src/library/open-library';
import { itemFile } from '../../src/library/paths';
import { errorMessage } from '../../src/library/use-library';
import { ai, hubState } from '../../src/nexus/ai';
import { SCAN_SEARCHABLE } from '../../src/nexus/consent-copy';
import { HubNotice, WaitingNotice } from '../../src/nexus/hub-notice';
import type { HubState } from '../../src/nexus/hub-state';
import { expiresLine } from '../../src/nexus/doc-expiry';
import { KEPT_OUT_LINE } from '../../src/nexus/receipt-read';
import {
  isCardScan,
  makeScanSearchable,
  needsConsent,
  pagesToRead,
  SCAN_CARD_LINE,
  SCAN_KEPT_OUT_LINE,
  SCAN_TEXT_PROMPT,
  scanTextLine,
} from '../../src/nexus/scan-text';
import { enqueue, openKnowledge } from '../../src/nexus/worker';
import { openInEditor, saveImages, savedMessage, shareImages, sharePdf } from '../../src/scan/export';
import { scanSearchText } from '../../src/scan/phone-reader';
import { getScanService } from '../../src/scan/service';
import { discardSession, loadSession, saveSession } from '../../src/scan/session';
import { newSession } from '../../src/scan/session-data';

const COLUMNS = 3;

export default function ScanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const [item, setItem] = useState<Item | null>(null);
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [keptOut, setKeptOut] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hub, setHub] = useState<HubState | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [expiry, setExpiry] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        try {
          const found = await (await openLibrary()).getItem(id);
          const list = await (await getScanService()).pages(id);
          const out = await (await openKnowledge()).isExcluded(id);
          const expires = await (await openLibrary()).getExpiry(id);
          if (!alive) return;
          if (!found) throw new Error('This scan is no longer in the library. Go back and pick another.');
          setItem(found);
          setPages(list);
          setKeptOut(out);
          setExpiry(expires);
        } catch (e) {
          if (alive) setError(`The scan couldn't be opened. ${errorMessage(e)}`);
        }
      })();
      return () => {
        alive = false;
      };
    }, [id]),
  );

  const run = (name: string, work: () => Promise<string | void>, failure: string) => {
    if (busy) return;
    setBusy(name);
    setMessage(null);
    setError(null);
    work()
      .then((done) => done && setMessage(done))
      .catch((e: unknown) => setError(`${failure} ${errorMessage(e)}`))
      .finally(() => setBusy(null));
  };

  const startAppend = () => {
    const begin = () => {
      discardSession();
      saveSession({ ...newSession(item?.folderId ?? null, Date.now()), appendTo: id });
      router.push('/scan/capture');
    };
    const unsaved = loadSession()?.pages.length ?? 0;
    if (unsaved === 0) return begin();
    Alert.alert('Discard the unsaved scan?', `${unsaved} scanned ${unsaved === 1 ? 'page is' : 'pages are'} waiting to be saved. Adding pages here discards them.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard and continue', style: 'destructive', onPress: begin },
    ]);
  };

  // Only on the owner's tap: each page picture not read yet goes to Gemini through AI hub, one at a time.
  const readPages = () =>
    run(
      'text',
      async () => {
        setHub(null);
        setWaiting(false);
        const service = await getScanService();
        const lib = await openLibrary();
        const result = await makeScanSearchable({
          keptOut: async () => (await openKnowledge()).isExcluded(id),
          hubState,
          pages: () => service.pages(id),
          file: (pageId) => {
            const file = itemFile(id, `pages/${pageId}.jpg`);
            return file.exists ? file : null;
          },
          read: (file) => ai.readImage(file, SCAN_TEXT_PROMPT),
          savePage: async (pageId, text) => void (await service.setPageText(id, pageId, text)),
          texts: () => service.pageTexts(id),
          setBody: async () => lib.setBody(id, await scanSearchText(id)), // with what the phone read on the other pages
          enqueue: () => enqueue(id),
        });
        const now = await service.pages(id);
        setPages(now);
        if (result.kind === 'kept-out') {
          setKeptOut(true);
          return SCAN_KEPT_OUT_LINE;
        }
        if (result.kind === 'card') return SCAN_CARD_LINE;
        if (result.kind === 'no-pages') return 'This scan has no pages to read.';
        if (result.kind === 'hub') return void setHub(result.state);
        if (result.kind === 'waiting') return void setWaiting(true);
        if (result.kind === 'failed') throw new Error(scanTextLine(result, now.length));
        return scanTextLine(result, now.length);
      },
      "Ask can't read this scan yet.",
    );

  const readForAsk = () => {
    if (!needsConsent(pages)) return readPages();
    Alert.alert('Let Ask read this scan?', SCAN_SEARCHABLE, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Read for Ask', onPress: readPages },
    ]);
  };

  const cards = isCardScan(pages);
  const unread = pagesToRead(pages).length;

  const count = `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`;

  return (
    <Screen scroll>
      <Header title={item?.title ?? 'Scan'} subtitle={count} trailing={<IconButton icon="arrow-back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />} />
      {expiry ? <Text>{expiresLine(expiry)}</Text> : null}
      {message ? <Notice tone="ok" action={<Button label="Dismiss" size="sm" variant="secondary" onPress={() => setMessage(null)} />}>{message}</Notice> : null}
      <HubNotice state={hub} />
      {waiting ? <WaitingNotice /> : null}
      {error ? <Notice tone="danger" title="Something went wrong" action={<Button label="Dismiss" size="sm" variant="secondary" onPress={() => setError(null)} />}>{error}</Notice> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {pages.map((p, i) => (
          <Pressable
            key={p.pageId}
            onPress={() => router.push({ pathname: '/scan/page', params: { id, pageId: p.pageId } })}
            accessibilityRole="button"
            accessibilityLabel={`Page ${i + 1} of ${pages.length}`}
            style={{ width: `${100 / COLUMNS - 2}%`, aspectRatio: 0.72, borderRadius: radius.control, overflow: 'hidden', borderWidth: 1, borderColor: c.line, backgroundColor: c.raised }}
          >
            <Image key={`${p.pageId}-${p.rotation}-${p.filter}-${p.width}x${p.height}-${p.quad.join(',')}`} source={{ uri: itemFile(id, `pages/${p.pageId}.jpg`).uri }} style={{ flex: 1 }} contentFit="cover" cachePolicy="none" />
          </Pressable>
        ))}
      </View>

      <View style={{ gap: space.sm }}>
        <Button label="Share PDF" block busy={busy === 'pdf'} disabled={!!busy || pages.length === 0} onPress={() => run('pdf', () => sharePdf(id), "The PDF couldn't be shared.")} />
        <Button label="Open in editor" block variant="secondary" busy={busy === 'editor'} disabled={!!busy || pages.length === 0} onPress={() => run('editor', () => openInEditor(id), "The PDF couldn't be opened.")} />
        <Button
          label="Save images"
          block
          variant="secondary"
          busy={busy === 'save'}
          disabled={!!busy || pages.length === 0}
          onPress={() => run('save', async () => savedMessage(await saveImages(id)), "The images weren't saved. Check that the phone has free space, then try again.")}
        />
        <Button label="Share images" block variant="secondary" busy={busy === 'images'} disabled={!!busy || pages.length === 0} onPress={() => run('images', () => shareImages(id), "The images couldn't be shared.")} />
        {/* Nothing goes to an AI for this, so it stays on for a scan kept out of Nexus. */}
        <Button
          label="Remind me before it expires"
          block
          variant="secondary"
          disabled={!!busy || !item}
          onPress={() => router.push({ pathname: '/scan/expiry', params: { id } })}
          accessibilityHint="Pick or type the date it expires, then add a to-do in Inflow"
        />
        <Button label="Read as receipt" block variant="secondary" disabled={!!busy || pages.length === 0 || keptOut} onPress={() => router.push({ pathname: '/scan/receipt', params: { id } })} />
        {keptOut ? <Text tone="muted">{KEPT_OUT_LINE}</Text> : null}
        {!keptOut && !cards && unread > 0 ? (
          <Button label="Read for Ask" block variant="secondary" busy={busy === 'text'} disabled={!!busy} onPress={readForAsk} accessibilityHint="Library search already finds this scan. This lets Ask Nexus read it too." />
        ) : null}
        <Button label="Add pages" block variant="secondary" disabled={!!busy || !item} onPress={startAppend} />
      </View>
    </Screen>
  );
}
