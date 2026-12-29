import { Button, confirmAction, Empty, fonts, rtlIconTransform, space, Text, useTheme } from '@apps-hub/ui';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Asset } from 'expo-asset';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, I18nManager, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView, { type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

import { backPress, leaveAsker } from '../src/editor/back';
import { ASK_CHANGED, injectCommand, openFailedText, parseMessage } from '../src/editor/bridge';
import { pageParam, pendingPage } from '../src/editor/goto-page';
import { signing } from '../src/editor/sign';
import { signature } from '../src/editor/signature';
import { signaturePhoto } from '../src/editor/signature-photo';
import { dirSize, exportPdf, writeBase64Atomic } from '../src/library/files';
import { newId } from '../src/library/ids';
import { holdOpen } from '../src/library/leave';
import { openLibrary } from '../src/library/open-library';
import { exportDir, itemDir, itemFile } from '../src/library/paths';
import { askLeave } from '../src/library/use-unsaved';
import { indexPdfItem, type DocInfo } from '../src/nexus/index-pdf';

// Survives hot reloads: on the ready handshake after a reload the editor is
// re-opened with this doc instead of stranding an empty page.
let lastDoc: { uri: string; name: string; append: boolean } | null = null;

async function readPdfBase64(uri: string) {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
}

async function saveEditedCopy(sourceId: string, base64: string, info: DocInfo | null) {
  const lib = await openLibrary();
  const source = await lib.getItem(sourceId);
  if (!source) throw new Error('Its original is no longer in the library. To keep the edited PDF here, share it to your files, then add it with + and Open a PDF.');
  const id = newId();
  itemDir(id).create({ intermediates: true });
  try {
    await writeBase64Atomic(itemFile(id, 'document.pdf'), base64);
    // No page count: pages may have been deleted since docInfo; the copy's first open fills it in.
    await lib.createItem({
      id,
      kind: 'pdf',
      title: `${Array.from(source.title).slice(0, 190).join('')} (edited)`,
      folderId: source.folderId,
      sizeBytes: dirSize(id),
      body: info?.text.join('\n\n'),
    });
  } catch (err) {
    itemDir(id).delete();
    throw err;
  }
}

const LEAVE_ASK_MS = 800;
const confirmLeave = () => askLeave('Leave editor?', 'Unsaved changes will be lost.');

const signatureMenu = (change: () => void, remove: () => void) =>
  Alert.alert('Your signature', 'It stays on this phone and opens only with your fingerprint.', [
    { text: 'Change signature', onPress: change },
    {
      text: 'Delete signature',
      style: 'destructive',
      onPress: () => confirmAction({ title: 'Delete your signature?', message: 'PDFs you already signed keep it. To sign again you draw a new one.', onConfirm: remove }),
    },
    { text: 'Cancel', style: 'cancel' },
  ]);

export default function EditorScreen() {
  const params = useLocalSearchParams<{ uri?: string; name?: string; itemId?: string; page?: string; edit?: string }>();
  const { c } = useTheme();
  const [assetUri, setAssetUri] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [docName, setDocName] = useState(params.name ?? 'PDF Editor');
  const [sharing, setSharing] = useState(false);
  // A PDF opens to read; Edit brings the tools. A scan's "Edit" comes here to edit at once.
  const [editing, setEditing] = useState(params.edit === '1');
  const reading = useRef(!editing);
  const [startHash] = useState(editing ? '' : '#read'); // never changes: a new address would load the page again
  const webRef = useRef<WebView>(null);
  // Asks the page first: with nothing changed the editor just closes (scrolling is not a change).
  const [asker] = useState(() => leaveAsker({ askPage: () => webRef.current?.injectJavaScript(ASK_CHANGED), confirm: confirmLeave, waitMs: LEAVE_ASK_MS }));
  const leaving = useRef(false);
  const picking = useRef(false);
  // Which library item the editor holds; opening another PDF in it, or merging one, breaks that link.
  const activeItem = useRef<string | null>(params.itemId ?? null);
  const merged = useRef(false);
  const lastInfo = useRef<DocInfo | null>(null);
  const sharingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const goto = useRef(pendingPage(pageParam(params.page)));
  const [{ onSign, onBack, isDrawing }] = useState(() => signing({ store: signature, send: (cmd) => injectCommand(webRef, cmd), photo: signaturePhoto, menu: signatureMenu }));

  useEffect(() => {
    if (params.uri && params.name) lastDoc = { uri: params.uri, name: params.name, append: false };
  }, [params.uri, params.name]);

  // The inlined editor page ships as a metro asset; downloadAsync pins localUri.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const asset = Asset.fromModule(require('../assets/editor/editor.html') as number);
        await asset.downloadAsync();
        if (alive) setAssetUri(asset.localUri ?? asset.uri);
      } catch (err) {
        if (alive) setAssetError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { alive = false; };
  }, []);

  const reopenDoc = useCallback(async () => {
    const doc = lastDoc;
    if (!doc) return;
    try {
      const base64 = await readPdfBase64(doc.uri);
      injectCommand(webRef, { type: 'open', name: doc.name, base64, append: doc.append });
    } catch (err) {
      injectCommand(webRef, { type: 'toast', message: 'Could not re-read that file: ' + (err instanceof Error ? err.message : String(err)) });
    }
  }, []);

  const onMessage = useCallback((ev: WebViewMessageEvent) => {
    const msg = parseMessage(ev.nativeEvent.data);
    if (!msg) return;
    switch (msg.type) {
      case 'changed':
        asker.changed(msg.changed);
        break;
      case 'ready':
        injectCommand(webRef, { type: 'mode', read: reading.current }); // the page may have been loaded again while editing
        void reopenDoc();
        break;
      case 'documentLoaded': {
        const page = goto.current.take(msg);
        if (page) injectCommand(webRef, { type: 'goto-page', page });
        if (msg.ok) {
          if (msg.name) setDocName(msg.name);
        } else {
          Alert.alert('Could not open PDF', openFailedText(msg.error), [{ text: 'OK' }, { text: 'Back', onPress: () => router.back() }]);
        }
        break;
      }
      case 'docInfo':
        lastInfo.current = msg;
        if (activeItem.current && !merged.current) void indexPdfItem(activeItem.current, msg);
        break;
      case 'pickPdf':
        void (async () => {
          if (picking.current) return;
          picking.current = true;
          try {
            const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf'] });
            const asset = res.assets?.[0];
            if (!res.canceled && asset) {
              lastDoc = { uri: asset.uri, name: asset.name, append: msg.append };
              if (msg.append) merged.current = true;
              else activeItem.current = null;
              setDocName(asset.name);
              injectCommand(webRef, { type: 'open', name: asset.name, base64: await readPdfBase64(asset.uri), append: msg.append });
            }
          } catch (err) {
            injectCommand(webRef, { type: 'toast', message: 'Pick failed: ' + (err instanceof Error ? err.message : String(err)) });
          } finally {
            picking.current = false;
          }
        })();
        break;
      case 'pickImage':
        void (async () => {
          const done = (ok: boolean, base64?: string) =>
            injectCommand(webRef, { type: 'image', ok, base64, pageIndex: msg.pageIndex, x: msg.x, y: msg.y });
          const res = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            // JPEG instead of HEIC, so the WebView canvas can re-encode it
            preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
            quality: 1,
          });
          const asset = res.assets?.[0];
          if (res.canceled || !asset) return done(false);
          try {
            done(true, await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 }));
          } catch (err) {
            injectCommand(webRef, { type: 'toast', message: 'Could not read the image: ' + (err instanceof Error ? err.message : String(err)) });
            done(false);
          }
        })();
        break;
      case 'signTool':
      case 'signPad':
      case 'sign':
      case 'signaturePhoto':
      case 'saveSignature':
        void onSign(msg);
        break;
      case 'save':
        if (sharingTimer.current) clearTimeout(sharingTimer.current);
        setSharing(false);
        void (async () => {
          try {
            // name is built in-page as "<file>-edited.pdf"; keep it flat for the cache dir
            // In cache/export, which the start-up sweep clears, so the shared copy does not stay on the phone.
            const folder = exportDir();
            folder.create({ intermediates: true, idempotent: true });
            const fileUri = new File(folder, msg.name.replace(/[\\/]+/g, '-')).uri;
            await FileSystem.writeAsStringAsync(fileUri, msg.base64, { encoding: FileSystem.EncodingType.Base64 });
            let copyError: unknown = null;
            if (activeItem.current) {
              try {
                await saveEditedCopy(activeItem.current, msg.base64, lastInfo.current);
              } catch (err) {
                copyError = err;
              }
            }
            if (!copyError) injectCommand(webRef, { type: 'saved', id: msg.id });
            try {
              if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', dialogTitle: 'Share edited PDF', UTI: 'com.adobe.pdf' });
                injectCommand(webRef, { type: 'toast', message: `Ready to share: ${msg.name}` });
              } else {
                injectCommand(webRef, { type: 'toast', message: `Saved in app cache: ${msg.name}` });
              }
            } finally {
              // An alert once the share sheet has closed: a toast would be hidden, and an alert shown before it can block it on iOS.
              if (copyError) Alert.alert('Could not add the edited copy to the library', copyError instanceof Error ? copyError.message : String(copyError));
            }
          } catch (err) {
            injectCommand(webRef, { type: 'toast', message: 'Save failed: ' + (err instanceof Error ? err.message : String(err)) });
          }
        })();
        break;
    }
  }, [reopenDoc, onSign, asker]);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    void asker.mayLeave().then((yes) => {
      if (yes && leaving.current) router.back();
      leaving.current = false;
    });
  }, [asker]);
  // Closed while the page was asked: nothing is asked any more, and Back is not pressed a second time.
  useEffect(() => () => { leaving.current = false; asker.changed(false); }, [asker]);

  // A link from outside asks the same. A signature on the drawing field is not in the PDF yet, so the page would not count it.
  useEffect(() => holdOpen(async () => (isDrawing() ? confirmLeave() : reading.current || asker.mayLeave())), [asker, isDrawing]);

  useFocusEffect(
    useCallback(() => {
      const back = BackHandler.addEventListener('hardwareBackPress', () => backPress({ closeField: onBack, reading: () => reading.current, leave }));
      return () => back.remove();
    }, [onBack, leave]),
  );

  // Share = the in-page Save button through the bridge; spin while building.
  const share = useCallback(() => {
    if (sharing) return;
    setSharing(true);
    webRef.current?.injectJavaScript('document.querySelector("#save").click(); true;');
    sharingTimer.current = setTimeout(() => setSharing(false), 20000);
  }, [sharing]);

  const edit = useCallback(() => {
    reading.current = false;
    setEditing(true);
    injectCommand(webRef, { type: 'mode', read: false });
  }, []);

  // While reading nothing has changed, so the file itself is shared and no edited copy is made.
  const shareOriginal = useCallback(async () => {
    try {
      const item = params.itemId ? await (await openLibrary()).getItem(params.itemId) : null;
      if (!item) throw new Error('This PDF is no longer in the library.');
      await Sharing.shareAsync(exportPdf(item), { mimeType: 'application/pdf', dialogTitle: 'Share PDF', UTI: 'com.adobe.pdf' });
    } catch (err) {
      Alert.alert('Could not share the PDF', err instanceof Error ? err.message : String(err));
    }
  }, [params.itemId]);

  const onWebViewError = useCallback((e: { nativeEvent: { description?: string } }) => {
    setAssetError(e.nativeEvent.description ?? 'The editor page failed to load.');
  }, []);

  // Mirror of the desktop shell's will-navigate guard: only our own page may load.
  const allowLoad = useCallback(
    (req: WebViewNavigation) =>
      (req.url ?? '').startsWith('file:') || (req.url ?? '').startsWith('about:'),
    [],
  );

  return (
    <SafeAreaView style={[host.host, { backgroundColor: c.surface }]} edges={['top', 'left', 'right']}>
      <View style={[host.bar, { borderBottomColor: c.line }]}>
        <View style={host.side}>
          <Pressable
            onPress={leave}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [host.iconBtn, pressed && { backgroundColor: c.raised }]}
          >
            <Ionicons name="chevron-back" size={24} color={c.text} style={rtlIconTransform('chevron-back', I18nManager.isRTL)} />
          </Pressable>
        </View>
        <Text variant="bodyStrong" align="center" numberOfLines={1} style={host.docName}>
          {docName}
        </Text>
        <View style={[host.side, host.sideEnd]}>
          {!editing ? (
            <>
              <Pressable
                onPress={() => void shareOriginal()}
                accessibilityRole="button"
                accessibilityLabel="Share"
                accessibilityHint="Opens the share sheet with this PDF"
                style={({ pressed }) => [host.iconBtn, pressed && { backgroundColor: c.raised }]}
              >
                <Ionicons name="share-outline" size={20} color={c.accent} />
              </Pressable>
              <Pressable
                onPress={edit}
                accessibilityRole="button"
                accessibilityLabel="Edit"
                accessibilityHint="Shows the tools to change this PDF"
                style={({ pressed }) => [host.shareBtn, pressed && { backgroundColor: c.raised }]}
              >
                <Text variant="meta" tone="accent" style={{ fontFamily: fonts.semibold }}>Edit</Text>
              </Pressable>
            </>
          ) : sharing ? (
            <ActivityIndicator size="small" color={c.accent} accessibilityLabel="Preparing the PDF" style={host.iconBtn} />
          ) : (
            <Pressable
              onPress={share}
              accessibilityRole="button"
              accessibilityLabel="Share"
              accessibilityHint="Saves the edited PDF and opens the share sheet"
              style={({ pressed }) => [host.shareBtn, pressed && { backgroundColor: c.raised }]}
            >
              <Ionicons name="share-outline" size={20} color={c.accent} />
              <Text variant="meta" tone="accent" style={{ fontFamily: fonts.semibold }}>Share</Text>
            </Pressable>
          )}
        </View>
      </View>
      {assetError ? (
        <View style={[host.center, { backgroundColor: c.bg }]}>
          <Empty
            title="The editor didn't load"
            body={`${assetError} Go back and open the file again.`}
            action={<Button label="Go back" variant="secondary" onPress={() => router.back()} />}
          />
        </View>
      ) : assetUri ? (
        <WebView
          ref={webRef}
          source={{ uri: assetUri + startHash }}
          onMessage={onMessage}
          onError={onWebViewError}
          originWhitelist={['*']}
          allowFileAccess
          textZoom={100}
          androidLayerType="hardware"
          onShouldStartLoadWithRequest={allowLoad}
          style={host.web}
        />
      ) : (
        <View style={[host.center, { backgroundColor: c.bg }]}><ActivityIndicator size="large" color={c.accent} /></View>
      )}
    </SafeAreaView>
  );
}

const host = StyleSheet.create({
  host: { flex: 1 },
  bar: { borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.xs, minHeight: 52, flexDirection: 'row', alignItems: 'center' },
  // equal-width sides keep the file name centred on the bar
  side: { width: 96, flexDirection: 'row' },
  sideEnd: { justifyContent: 'flex-end' },
  iconBtn: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  shareBtn: { minHeight: 44, paddingHorizontal: space.md, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  docName: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  web: { flex: 1, backgroundColor: 'transparent' },
});
