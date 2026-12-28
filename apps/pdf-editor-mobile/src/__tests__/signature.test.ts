import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

import type { WebCommand } from '../editor/bridge.ts';
import { signing } from '../editor/sign.ts';
import { signatureStore, type Vault } from '../editor/signature-store.ts';

const PNG = `iVBORw0KGgo${'A'.repeat(60)}`; // made up: only the PNG opening is real
const OTHER = `iVBORw0KGgo${'B'.repeat(60)}`;
const said = (what: string) => new Error(`Calling the 'getValueWithKeyAsync' function has failed\n→ Caused by: Could not Authenticate the user: ${what}`);
const CANCELLED = 'User canceled the authentication. Cancel';

/** The phone's secure storage: every read and write of a locked value asks for the fingerprint, and `finger` answers. */
function phone() {
  const state = { prompts: 0, finger: 'ok' as 'ok' | Error, enrolled: true, changed: false, stored: null as string | null, marker: false, deleteFails: false, options: [] as unknown[] };
  const ask = async () => {
    state.prompts++;
    await new Promise((r) => setImmediate(r));
    if (state.finger !== 'ok') throw state.finger;
  };
  const vault: Vault = {
    canUseBiometricAuthentication: () => state.enrolled,
    getItemAsync: async (_key, options) => {
      state.options.push(options);
      if (state.stored === null || state.changed) return null; // a key made void by new fingerprints reads as nothing, with no prompt
      await ask();
      return state.stored;
    },
    setItemAsync: async (_key, value, options) => {
      state.options.push(options);
      await ask();
      state.stored = value;
      state.changed = false;
    },
    deleteItemAsync: async (_key, options) => {
      state.options.push(options);
      if (state.deleteFails) throw new Error("Could not delete the value for key 'x'");
      state.stored = null;
    },
  };
  const store = signatureStore({ vault, marker: { exists: () => state.marker, set: () => (state.marker = true), clear: () => (state.marker = false) } });
  return { state, store };
}

const plain = (pattern: RegExp) => (e: Error) => {
  assert.match(e.message, pattern);
  assert.doesNotMatch(e.message, /Authenticate|Caused by|getValueWithKeyAsync|key|cipher|iVBOR/i, e.message);
  return true;
};

test('the signature is kept only under a lock that needs the fingerprint, on a key of its own', async () => {
  const { state, store } = phone();
  assert.equal(store.saved(), false);
  await store.save(PNG);
  assert.equal(await store.open(), PNG);
  await store.remove();
  assert.equal(state.options.length, 3);
  for (const o of state.options as Record<string, unknown>[]) assert.equal(o.keychainService, 'nexus_signature');
  for (const o of state.options.slice(0, 2) as Record<string, unknown>[]) {
    assert.equal(o.requireAuthentication, true);
    assert.match(String(o.authenticationPrompt), /signature/);
  }
  assert.equal(store.saved(), false);
  assert.equal(state.stored, null);
});

test('every opening asks for the fingerprint again', async () => {
  const { state, store } = phone();
  await store.save(PNG);
  state.prompts = 0;
  for (let i = 1; i <= 3; i++) {
    await store.open();
    assert.equal(state.prompts, i);
  }
});

test('a cancelled or refused fingerprint opens nothing and says so in plain words', async () => {
  const { state, store } = phone();
  await store.save(PNG);
  const cases: [string, RegExp][] = [
    [CANCELLED, /^Not signed/],
    ['Timeout. Fingerprint operation timed out.', /^Not signed/],
    ['Unknown error (code: 5). Fingerprint operation cancelled.', /^Not signed/],
    ['Lockout. Too many attempts. Try again later.', /^Not signed\. Too many tries/],
    ['Lockout permanent. Too many attempts.', /^Not signed\. Too many tries/],
    ['No biometrics are currently enrolled', /Android settings/],
    ['Something new', /^Not signed/],
  ];
  for (const [what, line] of cases) {
    state.finger = said(what);
    await assert.rejects(store.open(), plain(line), what);
  }
  assert.ok(store.saved(), 'it is still kept');
});

test('changing the signature with a refused fingerprint keeps the old one', async () => {
  const { state, store } = phone();
  await store.save(PNG);
  state.finger = said(CANCELLED);
  await assert.rejects(store.save(OTHER), plain(/^Not saved/));
  state.finger = 'ok';
  assert.equal(await store.open(), PNG);
});

test('without a fingerprint on the phone nothing is stored, not even unlocked', async () => {
  const { state, store } = phone();
  state.enrolled = false;
  await assert.rejects(store.save(PNG), plain(/fingerprint.*Android settings/i));
  assert.deepEqual([state.stored, state.prompts, store.saved()], [null, 0, false]);
});

test('only a picture from the drawing field is stored', async () => {
  const { state, store } = phone();
  for (const bad of ['', 'hello', '<svg>', `iVBORw0KGgo${'A'.repeat(3_000_000)}`]) await assert.rejects(store.save(bad), plain(/^Not saved/));
  assert.equal(state.prompts, 0);
});

test('new fingerprints on the phone make the old signature unreadable: it is dropped and drawn again', async () => {
  const { state, store } = phone();
  await store.save(PNG);
  state.changed = true;
  assert.equal(await store.open(), null);
  assert.equal(store.saved(), false);
  assert.equal(state.stored, null);
});

test('a delete that fails says so and still counts as saved', async () => {
  const { state, store } = phone();
  await store.save(PNG);
  state.deleteFails = true;
  await assert.rejects(store.remove(), plain(/still on this phone/));
  assert.ok(store.saved());
});

function editor() {
  const p = phone();
  const sent: WebCommand[] = [];
  const menu = { change: () => {}, remove: () => {}, shown: 0 };
  const camera = { shot: null as string | null | Error };
  const { onSign, onBack } = signing({
    store: p.store,
    photo: async () => {
      if (camera.shot instanceof Error) throw camera.shot;
      return camera.shot;
    },
    send: (cmd) => sent.push(cmd),
    menu: (change, remove) => Object.assign(menu, { change, remove, shown: menu.shown + 1 }),
  });
  return { ...p, sent, menu, camera, onSign, onBack, types: () => sent.map((s) => s.type), toast: () => sent.findLast((s) => s.type === 'toast')?.message ?? '' };
}
const tap = { type: 'sign', pageIndex: 1, x: 120, y: 640 } as const;

test('first use: Sign opens the drawing field, Save keeps it, then a tap on the page asks for the fingerprint and signs there', async () => {
  const e = editor();
  await e.onSign({ type: 'signTool', held: false });
  assert.deepEqual(e.types(), ['signature-pad']);
  await e.onSign({ type: 'saveSignature', base64: PNG });
  assert.ok(e.types().includes('signature-saved'));
  e.sent.length = 0;
  await e.onSign({ type: 'signTool', held: false });
  assert.deepEqual(e.sent, [], 'it is not asked for twice');
  e.state.prompts = 0;
  await e.onSign(tap);
  assert.equal(e.state.prompts, 1);
  assert.deepEqual(e.sent, [{ type: 'signature', base64: PNG, pageIndex: 1, x: 120, y: 640 }]);
});

test('a cancelled fingerprint puts nothing on the page', async () => {
  const e = editor();
  await e.store.save(PNG);
  e.state.finger = said(CANCELLED);
  await e.onSign(tap);
  assert.deepEqual(e.types(), ['toast']);
  assert.match(e.toast(), /^Not signed/);
});

test('taps while the fingerprint is asked for are dropped, so one yes signs once', async () => {
  const e = editor();
  await e.store.save(PNG);
  e.state.prompts = 0;
  await Promise.all([e.onSign(tap), e.onSign({ ...tap, y: 10 }), e.onSign(tap)]);
  assert.equal(e.state.prompts, 1);
  assert.deepEqual(e.types(), ['signature']);
  await e.onSign(tap);
  assert.equal(e.state.prompts, 2, 'the next signature asks again');
});

test('a signature that can no longer be opened says why and opens the field again', async () => {
  const e = editor();
  await e.store.save(PNG);
  e.state.changed = true;
  await e.onSign(tap);
  assert.deepEqual(e.types(), ['signature-pad', 'toast']);
  assert.match(e.toast(), /fingerprints on this phone changed/);
});

test('a signature not saved keeps the drawing on the field, with the reason', async () => {
  const e = editor();
  e.state.finger = said(CANCELLED);
  await e.onSign({ type: 'saveSignature', base64: PNG });
  assert.deepEqual(e.types(), ['toast']);
  assert.match(e.toast(), /^Not saved/);
});

test('a photo of a signature on paper goes to the drawing field to be looked at, and is kept only by Save', async () => {
  const e = editor();
  await e.onSign({ type: 'signaturePhoto' });
  assert.deepEqual(e.sent, [], 'leaving the camera changes nothing');
  e.camera.shot = '/9j/made-up';
  await e.onSign({ type: 'signaturePhoto' });
  assert.deepEqual(e.sent, [{ type: 'signature-photo', base64: '/9j/made-up' }]);
  assert.deepEqual([e.state.prompts, e.store.saved()], [0, false]);
  e.camera.shot = new Error('Allow the camera for Nexus in Android settings to photograph your signature.');
  await e.onSign({ type: 'signaturePhoto' });
  assert.match(e.toast(), /Allow the camera/);
});

test('Android Back closes the drawing field and goes no further; without it Back is left alone', async () => {
  const e = editor();
  assert.equal(e.onBack(), false, 'no field open: Back does what it always did');
  await e.onSign({ type: 'signPad', open: true });
  assert.equal(e.onBack(), true, 'taken: the editor and its unsaved edits stay');
  assert.deepEqual(e.types(), ['signature-close']);
  await e.onSign({ type: 'signPad', open: false }); // the page closed it, by Back, Cancel or Save
  assert.equal(e.onBack(), false);
});

test('Back is used up only once when the page is gone and can no longer say that its field closed', async () => {
  const e = editor();
  await e.onSign({ type: 'signPad', open: true });
  assert.equal(e.onBack(), true);
  assert.equal(e.onBack(), false, 'the next Back goes on to leave the editor');
});

test('the page may open or close the field while the fingerprint or the camera is up', async () => {
  const e = editor();
  const saving = e.onSign({ type: 'saveSignature', base64: PNG });
  await e.onSign({ type: 'signPad', open: true });
  assert.equal(e.onBack(), true);
  await saving;
});

test('the editor listens for Back only while it is the screen in front', () => {
  assert.match(read('app', 'editor.tsx'), /useFocusEffect\(\s*useCallback\(\(\) => \{\s*const back = BackHandler\.addEventListener\('hardwareBackPress', [^\n]*\);\s*return \(\) => back\.remove\(\);/);
});

test('holding Sign offers to change or delete the saved signature', async () => {
  const e = editor();
  await e.onSign({ type: 'signTool', held: true });
  assert.deepEqual([e.types(), e.menu.shown], [['signature-pad'], 0], 'nothing to change yet');
  await e.store.save(PNG);
  e.sent.length = 0;
  await e.onSign({ type: 'signTool', held: true });
  assert.equal(e.menu.shown, 1);
  e.menu.change();
  assert.deepEqual(e.types(), ['signature-pad']);
  assert.ok(e.store.saved(), 'the old one stays until a new one is saved');
  e.menu.remove();
  await new Promise((r) => setImmediate(r));
  assert.equal(e.store.saved(), false);
  assert.match(e.toast(), /deleted/i);
  await e.onSign(tap);
  assert.equal(e.types().at(-1), 'signature-pad', 'a tap has nothing to sign with');
});

// ---- where the signature may be ----
const root = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(root, ...p), 'utf8');
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

test('only the editor reaches the signature: not search, sharing, export, widgets or AI', () => {
  const users = [...sources(join(root, 'src')), ...sources(join(root, 'app'))]
    .filter((f) => /signature-store|editor\/signature|nexus_signature|signature_saved|function signaturePhoto|'\.\/signature'|\/sign'/.test(readFileSync(f, 'utf8')))
    .map((f) => relative(root, f))
    .sort();
  assert.deepEqual(users, ['app/editor.tsx', 'src/editor/sign.ts', 'src/editor/signature-photo.ts', 'src/editor/signature-store.ts', 'src/editor/signature.ts']);
});

test('the signature is never written to a file or a log', () => {
  for (const file of ['signature-store.ts', 'signature.ts', 'sign.ts']) assert.doesNotMatch(read('src', 'editor', file), /console\.|writeAsString|itemFile|itemDir|libraryRoot|exportDir/, file);
  assert.match(read('src', 'editor', 'signature.ts'), /new File\(Paths\.document, 'signature_saved'\)/); // the marker beside the library: it says only that there is one
  assert.match(read('src', 'editor', 'signature.ts'), /\.write\('1'\)/);
});

test('the photo of a signature is deleted once it is on the drawing field, also when reading it fails or the app is killed', () => {
  const photo = read('src', 'editor', 'signature-photo.ts');
  assert.match(photo, /finally \{[\s\S]*new File\(shot\)[\s\S]*folder\.delete\(\)/);
  assert.match(photo, /new Directory\(exportDir\(\), 'signature'\)/, 'inside cache/export, which every start clears');
  assert.match(read('src', 'library', 'sweep.ts'), /pickedDir\(\)/, 'what the camera left behind goes at the next start');
  assert.doesNotMatch(photo, /console\./);
});

test('Android may show its fingerprint prompt to Nexus, and backs up and transfers nothing', () => {
  const manifest = read('android', 'app', 'src', 'main', 'AndroidManifest.xml');
  assert.match(manifest, /<uses-permission android:name="android\.permission\.USE_BIOMETRIC"\/>/);
  assert.doesNotMatch(manifest, /USE_BIOMETRIC" tools:node="remove"/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.doesNotMatch(read('app.json').match(/"blockedPermissions": \[[^\]]*\]/)![0], /USE_BIOMETRIC/);
});

test('a signed copy is a new item: the PDF it was made from is read for its name only, never written', () => {
  const editor = read('app', 'editor.tsx');
  const copy = editor.slice(editor.indexOf('async function saveEditedCopy'), editor.indexOf('const LEAVE_ASK_MS'));
  assert.match(copy, /const id = newId\(\);[\s\S]*writeBase64Atomic\(itemFile\(id, 'document\.pdf'\), base64\)/);
  assert.equal(copy.match(/sourceId/g)?.length, 2, 'the parameter and one getItem');
  assert.match(copy, /catch \(err\) \{\s*itemDir\(id\)\.delete\(\);\s*throw err;/, 'a failed save leaves nothing half made');
});

test('the page and the app speak the same sign messages', () => {
  const page = readFileSync(join(root, '../../packages/pdf-editor-engine/mobile.html'), 'utf8') + readFileSync(join(root, '../../packages/pdf-editor-engine/sign.js'), 'utf8') + readFileSync(join(root, '../../packages/pdf-editor-engine/core.js'), 'utf8');
  for (const type of ['sign', 'signTool', 'signPad', 'saveSignature', 'signaturePhoto']) assert.match(page, new RegExp(`type: '${type}'`), type);
  for (const type of ['signature', 'signature-pad', 'signature-saved', 'signature-photo', 'signature-close']) assert.match(page, new RegExp(`type === '${type}'`), type);
});
