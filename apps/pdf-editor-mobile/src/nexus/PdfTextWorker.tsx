import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import WebView, { type WebViewMessageEvent } from 'react-native-webview';

import { injectCommand, parseMessage } from '../editor/bridge';
import { openLibrary } from '../library/open-library';
import { itemFile } from '../library/paths';

import { indexPdfItem } from './index-pdf';
import { nextUnindexedPdf } from './pdf-pick';
import { readerResult, saveReaderStatus, type ReaderStatus } from './reader-status';
import { forgetTries, givenUpPdfs, noteTry } from './pdf-tries';
import { onQueueChange, openKnowledge } from './worker';

const PER_PDF_MS = 60_000;

// Settings shows the last thing the reader did, so a PDF that stays unread can be told apart from a reader that never ran.
async function note(status: ReaderStatus) {
  try {
    await saveReaderStatus((await openKnowledge()).lib.db, status);
  } catch (err) {
    console.warn('The PDF text reader could not save its status', err);
  }
}

/**
 * A PDF's text is read by the editor page, so a PDF added by sharing has none until someone opens it. This keeps one
 * invisible copy of that page and feeds it the PDFs nobody has opened, one at a time, while the app is in front.
 */
export function PdfTextWorker() {
  const [assetUri, setAssetUri] = useState<string | null>(null);
  const web = useRef<WebView>(null);
  const ready = useRef(false);
  const busy = useRef<{ id: string; title: string; timer: ReturnType<typeof setTimeout>; loaded: boolean } | null>(null);
  const idle = useRef(false);
  // Tried in this launch; across launches kn_meta counts the tries, and after three a PDF is left for the editor.
  const tried = useRef(new Set<string>());
  // A new key is a new page: a reply that was still on its way from the PDF that timed out can never reach the next one.
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let alive = true;
    Asset.fromModule(require('../../assets/editor/editor.html') as number)
      .downloadAsync()
      .then((asset) => alive && setAssetUri(asset.localUri ?? asset.uri))
      .catch((err) => console.warn('The PDF text reader could not load', err));
    return () => {
      alive = false;
    };
  }, []);

  const finish = useCallback(() => {
    if (busy.current) clearTimeout(busy.current.timer);
    busy.current = null;
  }, []);

  const restart = useCallback(() => {
    if (busy.current) void note({ kind: 'timeout', at: Date.now(), title: busy.current.title });
    finish();
    ready.current = false;
    setEpoch((e) => e + 1);
  }, [finish]);

  const next = useCallback(async () => {
    if (busy.current || !ready.current) return;
    try {
      const lib = await openLibrary();
      const excluded = await (await openKnowledge()).excludedIds();
      const items = await lib.list({ everywhere: true, kind: 'pdf', ownOnly: true, limit: 500 });
      const givenUp = await givenUpPdfs(lib.db, await lib.allIds());
      const item = nextUnindexedPdf(items, { hasPages: (id) => itemFile(id, 'pages.json').exists, excluded, tried: new Set([...tried.current, ...givenUp]) });
      if (busy.current) return;
      if (!item) {
        if (!idle.current) {
          const left = items.filter((i) => givenUp.has(i.id) && !itemFile(i.id, 'pages.json').exists);
          void note({ kind: 'idle', at: Date.now(), gaveUp: left.length, detail: left.slice(0, 3).map((i) => i.title).join(', ') });
        }
        idle.current = true;
        return;
      }
      idle.current = false;
      tried.current.add(item.id);
      busy.current = { id: item.id, title: item.title, timer: setTimeout(restart, PER_PDF_MS), loaded: false };
      await noteTry(lib.db, item.id);
      const base64 = await FileSystem.readAsStringAsync(itemFile(item.id, 'document.pdf').uri, { encoding: FileSystem.EncodingType.Base64 });
      injectCommand(web, { type: 'open', name: `${item.title}.pdf`, base64, append: false });
    } catch (err) {
      if (busy.current) void note({ kind: 'failed', at: Date.now(), title: busy.current.title, detail: err instanceof Error ? err.message : String(err) });
      finish();
      console.warn('The PDF text reader could not start a PDF', err);
    }
  }, [finish, restart]);

  useEffect(() => {
    const again = () => void next();
    const off = onQueueChange(again);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && again());
    return () => {
      off();
      sub.remove();
    };
  }, [next]);

  const onMessage = useCallback(
    (ev: WebViewMessageEvent) => {
      if (!ev.nativeEvent.url.startsWith('file:')) return; // the guard keeps the page on local files, so only our own page can speak
      const msg = parseMessage(ev.nativeEvent.data);
      if (!msg) return;
      if (msg.type === 'ready') {
        ready.current = true;
        void note({ kind: 'started', at: Date.now() });
        void next();
      } else if (msg.type === 'documentLoaded' && busy.current) {
        if (msg.ok) busy.current.loaded = true;
        else {
          void note({ kind: 'failed', at: Date.now(), title: busy.current.title, detail: msg.error });
          finish();
          void next();
        }
      } else if (msg.type === 'docInfo' && busy.current?.loaded) {
        const { id, title } = busy.current;
        finish();
        void note(readerResult(title, msg, Date.now()));
        void indexPdfItem(id, msg)
          .then(() => (itemFile(id, 'pages.json').exists ? openLibrary().then((lib) => forgetTries(lib.db, id)) : undefined))
          .catch((err) => console.warn('Could not clear the PDF read count', err))
          .then(() => next());
      }
    },
    [finish, next],
  );

  if (!assetUri) return null;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, left: 0, width: 360, height: 640, opacity: 0 }}>
      <WebView
        key={epoch}
        ref={web}
        source={{ uri: assetUri }}
        onMessage={onMessage}
        originWhitelist={['file://*', 'about:*']}
        onShouldStartLoadWithRequest={(req) => (req.url ?? '').startsWith('file:') || (req.url ?? '').startsWith('about:')}
        allowFileAccess
        textZoom={100}
        style={{ width: 360, height: 640 }}
      />
    </View>
  );
}
