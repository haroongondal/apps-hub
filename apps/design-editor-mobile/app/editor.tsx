import { Button, Empty, fonts, rtlIconTransform, Text, useTheme } from '@apps-hub/ui';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Asset } from 'expo-asset';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Alert, I18nManager, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import WebView, { type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

import DesignMedia from 'design-media';
import { createImagePicker, type ImagePickDeps } from '../src/editor/image-pick';
import { aiRequest } from '../src/editor/ai';
import TextOcr, { allText, pickLine } from 'text-ocr';
import { injectCommand, parseMessage, replyError, replyOk, type PageEvent } from '../src/editor/bridge';
import { createVisionHost, type VisionHost } from '../src/editor/vision-host';
import { isDesignCopy } from '../src/editor/design-intake.ts';
import { savedFrom, savedLabel, SHARE_BAR_MS, type SavedFile } from '../src/editor/saved-share.ts';
import { plainError } from '../src/media/errors';
import { getSearchTool } from '../src/photos/search-tool';
import { realVisionToolDeps } from '../src/photos/vision-tool-deps';
import {
  designTitle,
  readAutosave,
  recordSaved,
  writeAutosave,
  writeDesignMirror,
} from '../src/editor/files';

// Keeps the save→list dedup honest: a temporary name for the next mirror file.
const mirrorId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// True while the native file chooser is up, so a second openDesign cannot stack pickers.
const picking = { current: false };

export default function EditorScreen() {
  const params = useLocalSearchParams<{ name?: string; shared?: string; face?: string }>();
  const { c } = useTheme();
  const [assetUri, setAssetUri] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [title, setTitle] = useState(params.name ?? 'Design Editor');
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<SavedFile | null>(null);
  const webRef = useRef<WebView>(null);
  // A design another app shared, after the owner tapped Open: the page asks for it through its own Open
  // (openDesign), once the page has booted (its first docState), so unsaved changes still get the page's question.
  const shared = useRef<{ uri: string; name: string; asked: boolean } | null>(null);
  const booted = useRef(false);
  const startFace = useRef(params.face === '1');
  const handled = useRef<string | null>(null);
  const docState = useRef({ title: params.name ?? 'Design Editor', dirty: false, filePath: null as string | null });
  const visionRef = useRef<VisionHost | null>(null);
  visionRef.current ??= realVisionHost(webRef);
  const imagesRef = useRef<ReturnType<typeof createImagePicker> | null>(null);
  imagesRef.current ??= createImagePicker(realImageDeps);
  useEffect(() => () => {
    void visionRef.current?.dispose();
    void imagesRef.current?.dispose();
  }, []);

  useEffect(() => {
    const uri = params.shared;
    if (!uri || uri === handled.current || !isDesignCopy(uri, FileSystem.documentDirectory ?? '')) return;
    handled.current = uri;
    dropShared(shared);
    shared.current = { uri, name: params.name ?? 'Shared design', asked: false };
    if (booted.current) askShared(shared, webRef);
  }, [params.shared, params.name]);

  // the Share bar goes away by itself after a while
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), SHARE_BAR_MS);
    return () => clearTimeout(t);
  }, [saved]);

  // The inlined editor page ships as a metro asset; downloadAsync pins localUri (PDF Editor pattern).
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
    return () => {
      alive = false;
    };
  }, []);

  const onMessage = useCallback((ev: WebViewMessageEvent) => {
    const msg = parseMessage(ev.nativeEvent.data);
    if (!msg) return;
    void (async () => {
      try {
        switch (msg.type) {
          case 'readAutosave': {
            const record = await readAutosave();
            injectCommand(webRef, replyOk(msg.reqId, record));
            break;
          }
          case 'writeAutosave': {
            await writeAutosave(JSON.parse(msg.text));
            injectCommand(webRef, replyOk(msg.reqId, true));
            break;
          }
          case 'keepAutosave': {
            // A design the page could not restore gets one rescue copy before the next autosave
            // replaces the slot (main.js's autosave-keep does the same on the desktop). The reply
            // only ever shows up in the page's own toast.
            const info = await FileSystem.getInfoAsync(FileSystem.documentDirectory + 'autosave.json');
            if (!info.exists) {
              injectCommand(webRef, replyOk(msg.reqId, null));
              break;
            }
            const record = JSON.parse(await FileSystem.readAsStringAsync(FileSystem.documentDirectory + 'autosave.json')) as { doc?: string };
            const doc = typeof record?.doc === 'string' ? record.doc : JSON.stringify(record?.doc ?? null);
            const rescue = `rescue-${mirrorId()}`;
            await writeDesignMirror(rescue, doc);
            injectCommand(webRef, replyOk(msg.reqId, rescue));
            break;
          }
          case 'confirm': {
            Alert.alert('Design Editor', msg.message, [
              // keeping the changes also drops a shared design waiting to open, so a later Open shows the file chooser
              { text: 'Keep editing', style: 'cancel', onPress: () => { if (shared.current?.asked) dropShared(shared); injectCommand(webRef, replyOk(msg.reqId, false)); } },
              { text: 'Discard', style: 'destructive', onPress: () => injectCommand(webRef, replyOk(msg.reqId, true)) },
            ]);
            break;
          }
          case 'saveFile': {
            const path = await saveFileMsg(msg);
            injectCommand(webRef, replyOk(msg.reqId, path));
            setSaved(savedFrom(msg.ext, path));
            break;
          }
          case 'openDesign': {
            const design = shared.current?.asked ? await takeShared(shared) : await pickDesign();
            injectCommand(webRef, replyOk(msg.reqId, design));
            break;
          }
          case 'pickImages': {
            injectCommand(webRef, replyOk(msg.reqId, await imagesRef.current!.pick()));
            break;
          }
          case 'readImage': {
            injectCommand(webRef, replyOk(msg.reqId, await imagesRef.current!.read(msg.uri, msg.index)));
            break;
          }
          case 'releaseImages': {
            await imagesRef.current!.release(msg.uris);
            injectCommand(webRef, replyOk(msg.reqId, true));
            break;
          }
          case 'visionTools': {
            injectCommand(webRef, replyOk(msg.reqId, await visionRef.current!.tools()));
            break;
          }
          case 'visionChunk': {
            injectCommand(webRef, replyOk(msg.reqId, visionRef.current!.chunk(msg.id, msg.index, msg.data)));
            break;
          }
          case 'vision': {
            injectCommand(webRef, replyOk(msg.reqId, await visionRef.current!.run(msg.id, msg.op, msg.option, msg.chunks)));
            break;
          }
          case 'visionRead': {
            injectCommand(webRef, replyOk(msg.reqId, await visionRef.current!.read(msg.id, msg.index)));
            break;
          }
          case 'visionCancel': {
            await visionRef.current!.cancel(msg.id);
            injectCommand(webRef, replyOk(msg.reqId, true));
            break;
          }
          case 'aiRequest':
            injectCommand(webRef, replyOk(msg.reqId, await aiRequest(msg.body)));
            break;
          case 'aiOpen':
            injectCommand(webRef, replyOk(msg.reqId, typeof msg.target === 'string' ? await DesignMedia.openApp(msg.target) : 'refused'));
            break;
          case 'sendFace': {
            injectCommand(webRef, replyOk(msg.reqId, await DesignMedia.sendFaceToHalo(msg.text)));
            break;
          }
          case 'recognizeText': {
            const r = await TextOcr.recognizeBase64(msg.base64);
            const line = typeof msg.x === 'number' && typeof msg.y === 'number' ? pickLine(r.lines, msg.x, msg.y) : null;
            const text = line ? line.text.trim() : allText(r.lines);
            if (!text) {
              injectCommand(webRef, replyError(msg.reqId, 'No text found in this image'));
              break;
            }
            await TextOcr.copy(text);
            injectCommand(webRef, replyOk(msg.reqId, { text, box: line ? [line.left, line.top, line.right, line.bottom] : null, scope: line ? 'line' : 'all' }));
            break;
          }
          case 'docState': {
            docState.current = { title: msg.title, dirty: msg.dirty, filePath: msg.filePath };
            setTitle(msg.title);
            setDirty(msg.dirty);
            if (!booted.current) {
              booted.current = true;
              if (shared.current) askShared(shared, webRef);
              else if (startFace.current) injectCommand(webRef, { type: 'menu', cmd: 'startFace' });
            }
            break;
          }
        }
      } catch (err) {
        injectCommand(webRef, replyError((msg as { reqId?: string }).reqId ?? '0', err instanceof Error ? err.message : String(err)));
      }
    })();
  }, []);

  const leave = useCallback(() => {
    if (!docState.current.dirty) {
      router.back();
      return;
    }
    Alert.alert('Leave the editor?', `“${docState.current.title}” has changes that are not saved as a file yet. They stay available under Continue.`, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => router.back() },
    ]);
  }, []);

  const menu = useCallback((cmd: string) => {
    injectCommand(webRef, { type: 'menu', cmd });
  }, []);

  async function shareSaved() {
    if (!saved) return;
    try {
      await DesignMedia.shareSaved(saved.path);
    } catch (e) {
      Alert.alert("Couldn't share", plainError(e, "Couldn't share that file. Save it again, then tap Share."));
    }
  }

  const allowLoad = useCallback(
    (req: WebViewNavigation) => (req.url ?? '').startsWith('file:') || (req.url ?? '').startsWith('about:'),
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
        <View style={host.docName}>
          <Text variant="bodyStrong" align="center" numberOfLines={1}>{title}</Text>
          {dirty ? <View style={[host.dot, { backgroundColor: c.accent }]} accessible accessibilityLabel="Not saved yet" /> : null}
        </View>
        <View style={[host.side, host.sideEnd]}>
          <Pressable onPress={() => menu('save')} accessibilityRole="button" accessibilityLabel="Save" style={({ pressed }) => [host.pillBtn, pressed && { backgroundColor: c.raised }]}>
            <Ionicons name="save-outline" size={20} color={c.accent} />
            <Text variant="meta" tone="accent" style={{ fontFamily: fonts.semibold }}>Save</Text>
          </Pressable>
          <Pressable onPress={() => menu('export')} accessibilityRole="button" accessibilityLabel="Save image" accessibilityHint="Choose a format and size, then save the image" style={({ pressed }) => [host.pillBtn, pressed && { backgroundColor: c.raised }]}>
            <Ionicons name="download-outline" size={20} color={c.accent} />
          </Pressable>
        </View>
      </View>

      {assetError ? (
        <View style={[host.center, { backgroundColor: c.bg }]}>
          <Empty
            title="The editor didn't load"
            body="Go back and open the design again."
            action={<Button label="Go back" variant="secondary" onPress={() => router.back()} />}
          />
        </View>
      ) : assetUri ? (
        <View style={host.work}>
          <WebView
            ref={webRef}
            source={{ uri: assetUri }}
            onMessage={onMessage}
            originWhitelist={['*']}
            allowFileAccess
            textZoom={100}
            androidLayerType="hardware"
            overScrollMode="never"
            hideKeyboardAccessoryView
            onShouldStartLoadWithRequest={allowLoad}
            style={host.web}
            showsVerticalScrollIndicator={false}
          />
        </View>
      ) : (
        <View style={[host.center, { backgroundColor: c.bg }]}><ActivityIndicator size="large" color={c.accent} /></View>
      )}

      {saved && assetUri && !assetError ? (
        <View style={[host.savedBar, { borderTopColor: c.line, backgroundColor: c.surface }]}>
          <Text variant="meta" numberOfLines={1} style={host.savedText}>{savedLabel(saved)}</Text>
          <Button label="Share" size="sm" variant="secondary" onPress={shareSaved} accessibilityHint="Opens the share sheet for the file you just saved" />
          <Pressable onPress={() => setSaved(null)} accessibilityRole="button" accessibilityLabel="Close" style={({ pressed }) => [host.iconBtn, pressed && { backgroundColor: c.raised }]}>
            <Ionicons name="close" size={20} color={c.text} />
          </Pressable>
        </View>
      ) : null}

      {assetUri && !assetError ? (
        <View style={[host.toolbar, { borderTopColor: c.line }]}>
          {(
            [
              ['undo', 'arrow-undo-outline', 'Undo'],
              ['redo', 'arrow-redo-outline', 'Redo'],
              ['duplicate', 'copy-outline', 'Duplicate the selected item'],
              ['selectMany', 'layers-outline', 'Select several items'],
              ['zoomOut', 'remove-outline', 'Zoom out'],
              ['zoomIn', 'add-outline', 'Zoom in'],
              ['zoomFit', 'resize-outline', 'Fit the design on the screen'],
            ] as const
          ).map(([cmd, icon, label]) => (
            <Pressable
              key={cmd}
              onPress={() => menu(cmd)}
              accessibilityRole="button"
              accessibilityLabel={label}
              style={({ pressed }) => [host.toolBtn, pressed && { backgroundColor: c.raised }]}
            >
              <Ionicons name={icon} size={22} color={c.text} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

type SharedRef = RefObject<{ uri: string; name: string; asked: boolean } | null>;

// the page opens it through its own Open, so unsaved changes get the page's question first
function askShared(shared: SharedRef, webRef: RefObject<WebView | null>) {
  if (!shared.current) return;
  shared.current.asked = true;
  injectCommand(webRef, { type: 'menu', cmd: 'open' });
}

// the copy is read once and deleted; the page checks it is a design and says so when it is not
async function takeShared(shared: SharedRef): Promise<{ text: string; filePath: string } | null> {
  const s = shared.current;
  shared.current = null;
  if (!s) return null;
  try {
    return { text: await FileSystem.readAsStringAsync(s.uri), filePath: `${s.name}.json` };
  } finally {
    await FileSystem.deleteAsync(s.uri, { idempotent: true }).catch(() => undefined);
  }
}

function dropShared(shared: SharedRef) {
  const s = shared.current;
  shared.current = null;
  if (s) void FileSystem.deleteAsync(s.uri, { idempotent: true }).catch(() => undefined);
}

// saveFile json → a real file in Documents/Design Editor, mirrored for the Designs list.
// Everything else crosses as bytes already verified small (30 MB cap page-side).
async function saveFileMsg(msg: Extract<PageEvent, { type: 'saveFile' }>): Promise<string> {
  const path = msg.ext === 'json'
    ? await DesignMedia.saveJson(msg.name, msg.text ?? '', msg.filePath ?? null)
    : await DesignMedia.saveExport(msg.name, msg.ext, msg.base64 ?? '');
  if (msg.ext === 'json') {
    const name = designTitle(path);
    const id = await recordSaved({ id: mirrorId(), name, path });
    await writeDesignMirror(id, msg.text ?? '');
  }
  return path;
}

function realVisionHost(webRef: RefObject<WebView | null>): VisionHost {
  const dir = `${FileSystem.cacheDirectory}vision/`;
  return createVisionHost({
    dir,
    makeDir: () => FileSystem.makeDirectoryAsync(dir, { intermediates: true }),
    writeBase64: (uri, base64) => FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 }),
    readBase64: (uri, position, length) => FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position, length }),
    async size(uri) {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) throw new Error("The changed image wasn't saved. Try again.");
      return info.size;
    },
    remove: uri => FileSystem.deleteAsync(uri, { idempotent: true }),
    getTool: (tool, onProgress, signal) => getSearchTool(realVisionToolDeps(tool), onProgress, signal),
    tools: () => DesignMedia.visionTools(),
    runVision: (id, op, path, option) => DesignMedia.runVision(id, op, path, option),
    cancelVision: id => DesignMedia.cancelVision(id),
    onRunProgress: fn => DesignMedia.addListener('onVisionProgress', fn),
    send: p => injectCommand(webRef, { type: 'visionProgress', ...p }),
  });
}

// Gallery and files only: the WebView's own chooser would add a camera entry (see image-pick.ts).
// DocumentPicker copies each photo into the cache (a file path reads whole pieces; a content:// read
// does not promise to), and the picker deletes the copies when the page is done.
const realImageDeps: ImagePickDeps = {
  async pick() {
    if (picking.current) return null;
    picking.current = true;
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: 'image/*', multiple: true, copyToCacheDirectory: true });
      return res.canceled ? null : res.assets;
    } finally {
      picking.current = false;
    }
  },
  async size(uri) {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) throw new Error("The picture wasn't there. Try again.");
    return info.size;
  },
  readBase64: (uri, position, length) => FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position, length }),
  remove: uri => FileSystem.deleteAsync(uri, { idempotent: true }),
};

async function pickDesign(): Promise<{ text: string; filePath: string } | null> {
  if (picking.current) return null;
  picking.current = true;
  try {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/json'],
      copyToCacheDirectory: false,
      multiple: false,
    });
    const asset = res.assets?.[0];
    if (res.canceled || !asset) return null;
    const text = await FileSystem.readAsStringAsync(asset.uri);
    // the page's parseDoc is the strict validator; only obvious garbage is filtered here
    JSON.parse(text);
    return { text, filePath: asset.name };
  } finally {
    picking.current = false;
  }
}

const host = StyleSheet.create({
  host: { flex: 1 },
  bar: { borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 4, minHeight: 52, flexDirection: 'row', alignItems: 'center' },
  // equal-width sides keep the file name centred on the bar (PDF Editor pattern)
  side: { width: 120, flexDirection: 'row' },
  sideEnd: { justifyContent: 'flex-end' },
  iconBtn: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pillBtn: { minHeight: 44, paddingHorizontal: 8, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  docName: { flex: 1, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  work: { flex: 1 },
  web: { flex: 1, backgroundColor: 'transparent' },
  toolbar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    minHeight: 52,
  },
  toolBtn: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  savedBar: { borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 4, minHeight: 52 },
  savedText: { flex: 1 },
});
