// A link from outside (the widget, a launcher shortcut, Jarvis) that leads to a tab closes every screen above the tabs. While one of them holds
// something unsaved it asks first, and only a yes goes on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import { leaveAsker } from '../editor/back.ts';
import { closesScreens, followLink, holdOpen, mayGoBack } from '../library/leave.ts';
import { JARVIS_LINK, LAUNCHER_SHORTCUTS, WIDGET_LINKS } from '../nexus/shortcuts.ts';

const read = (f: string) => readFileSync(join(import.meta.dirname, '../..', f), 'utf8');
const tick = () => new Promise((r) => setImmediate(r));

test('a link to a tab closes screens; one that opens on top of them does not', () => {
  const links = [...LAUNCHER_SHORTCUTS.map((s) => s.url), ...WIDGET_LINKS, JARVIS_LINK];
  assert.deepEqual(links.filter((l) => !closesScreens(l)), ['pdfeditor://meeting', 'pdfeditor://scan/capture']);
  for (const l of ['pdfeditor://share?inbox=abc', 'pdfeditor://item?id=1', 'pdfeditor:///meeting/', '/meeting']) assert.equal(closesScreens(l), false, l);
  for (const l of ['pdfeditor://', 'pdfeditor:///', 'pdfeditor://library', 'pdfeditor://?x=meeting', 'pdfeditor://anything']) assert.equal(closesScreens(l), true, `${l}: unknown ones ask too`);
});

test('nothing unsaved: the link goes on at once', async () => {
  assert.equal(await followLink(JARVIS_LINK), JARVIS_LINK);
});

test('something unsaved: No stays, Yes goes on, and a link that opens on top is not asked about', async () => {
  let answer = false;
  let asked = 0;
  const release = holdOpen(async () => {
    asked++;
    return answer;
  });
  assert.equal(await followLink(JARVIS_LINK), '');
  answer = true;
  assert.equal(await followLink(JARVIS_LINK), JARVIS_LINK);
  assert.equal(await followLink('pdfeditor://meeting'), 'pdfeditor://meeting');
  assert.equal(asked, 2);
  release();
  answer = false;
  assert.equal(await followLink(JARVIS_LINK), JARVIS_LINK, 'saved or closed: no question');
});

test('every screen that holds something has to say yes, and two links share one question', async () => {
  let asked = 0;
  const gates: ((yes: boolean) => void)[] = [];
  const ask = () => new Promise<boolean>((r) => (asked++, gates.push(r)));
  const releases = [holdOpen(() => ask()), holdOpen(() => ask())];
  const both = Promise.all([followLink('pdfeditor://?capture=note'), followLink(JARVIS_LINK)]);
  await tick();
  assert.equal(asked, 1);
  gates[0]!(true);
  await tick();
  assert.equal(asked, 2, 'the second screen');
  gates[1]!(false);
  assert.deepEqual(await both, ['', '']);
  for (const r of releases) r();
});

test('expo-router hands every link that reaches a running Nexus to that check', async () => {
  const src = read('app/+native-intent.ts');
  assert.match(src, /export function redirectSystemPath\(\{ path, initial \}: \{ path: string; initial: boolean \}\)[^{]*\{\s*return initial \? path : followLink\(path\);\s*\}/);
});

test('Back asks for the screen in front alone, once for the same words, and a second press opens no second question', async () => {
  const asked: string[] = [];
  let answer: Promise<boolean> = Promise.resolve(true);
  const hold = (name: string, front: boolean, words = name) => holdOpen(() => (asked.push(name), answer), () => front, words);
  const releases = [holdOpen(async () => (asked.push('editor'), true)), hold('below', false), hold('box one', true, 'same'), hold('box two', true, 'same')];
  assert.equal(await mayGoBack(), true);
  assert.deepEqual(asked, ['box one'], 'the screens below stay open, and the editor asks on its own Back');
  asked.length = 0;
  assert.equal(await followLink(JARVIS_LINK), JARVIS_LINK);
  assert.deepEqual(asked, ['editor', 'below', 'box one'], 'a link closes them all');
  asked.length = 0;
  let tap: (yes: boolean) => void = () => undefined;
  answer = new Promise((r) => (tap = r));
  const first = mayGoBack();
  assert.equal(await mayGoBack(), false);
  tap(true);
  assert.equal(await first, true);
  assert.deepEqual(asked, ['box one']);
  for (const r of releases) r();
  assert.equal(await mayGoBack(), true, 'nothing typed: no question');
});

type AlertButton = { text: string; onPress: () => void };
const phone = {
  alerts: [] as { title: string; buttons: AlertButton[]; options?: { onDismiss?: () => void } }[],
  back: new Set<() => boolean>(),
  cleanups: [] as (() => void)[],
  focused: true,
  left: [] as string[],
};
/** Node cannot load react-native, so a loader hands use-unsaved.ts parts that only write down what they were given. */
async function onPhone() {
  Object.assign(globalThis, { standIn: phone });
  const stand = {
    react: 'export const useEffect = (run) => { const stop = run(); if (stop) globalThis.standIn.cleanups.push(stop); };',
    'react-native': `const p = globalThis.standIn;
      export const Alert = { alert: (title, _m, buttons, options) => void p.alerts.push({ title, buttons, options }) };
      export const BackHandler = { addEventListener: (_n, press) => (p.back.add(press), { remove: () => p.back.delete(press) }) };`,
    'expo-router': `const p = globalThis.standIn;
      export const useNavigation = () => ({ isFocused: () => p.focused });
      export const router = { canGoBack: () => true, back: () => p.left.push('back'), replace: (to) => p.left.push(to) };`,
  };
  register(`data:text/javascript,${encodeURIComponent(`const stand = ${JSON.stringify(stand)};
    export async function resolve(s, c, next) { return stand[s] ? { url: 'data:text/javascript,' + encodeURIComponent(stand[s]), shortCircuit: true } : next(s, c); }`)}`);
  return import('../library/use-unsaved.ts');
}

test('Stay and Leave answer the question, and so does another alert that takes its place: that one means stay', async () => {
  const { askLeave } = await onPhone();
  const answers = ['Stay', 'Leave', null].map((tap, i) => {
    const answer = askLeave('Leave?', 'x');
    const { buttons, options } = phone.alerts[i]!;
    if (tap === null) options?.onDismiss?.();
    else buttons.find((b) => b.text === tap)!.onPress();
    return Promise.race([answer, tick().then(() => 'still open')]);
  });
  assert.deepEqual(await Promise.all(answers), [false, true, false]);
});

test("Android's Back and the header's Back ask with the words a link gets, and only while something typed would be lost", async () => {
  const { goBack, useUnsaved } = await onPhone();
  const press = () => [...phone.back].reverse().some((handler) => handler());
  const tap = async (label: string) => {
    phone.alerts.at(-1)!.buttons.find((b) => b.text === label)!.onPress();
    await tick();
  };
  const redraw = (...args: Parameters<typeof useUnsaved>) => {
    for (const stop of phone.cleanups.splice(0)) stop();
    useUnsaved(...args);
  };
  phone.alerts.length = 0;

  redraw(false, 'Leave this CV?', 'x');
  assert.equal(press(), false, 'nothing typed: Android closes the screen as always');
  goBack();
  await tick();
  assert.deepEqual([phone.alerts.length, phone.left], [0, ['back']]);

  redraw(true, 'Leave this CV?', 'x');
  assert.equal(press(), true);
  assert.equal(press(), true, 'a second press waits for the same answer');
  assert.deepEqual(phone.alerts.map((a) => a.title), ['Leave this CV?']);
  await tap('Stay');
  assert.deepEqual(phone.left, ['back']);
  goBack();
  await tap('Leave');
  assert.deepEqual([phone.alerts.length, phone.left], [2, ['back', 'back']]);

  phone.focused = false;
  assert.equal(press(), false, 'another screen is on top of it: its text is safe');
  phone.focused = true;

  redraw(true, 'Leave this page?', 'x', false);
  assert.equal(press(), false, 'changed, but nothing typed: only a link asks');
  assert.equal(phone.alerts.length, 2);
  redraw(false, '', '');
});

function editorPage(waitMs = 5) {
  const seen = { asked: 0, confirms: 0 };
  let answer = false;
  const asker = leaveAsker({ askPage: () => void seen.asked++, confirm: async () => (seen.confirms++, answer), waitMs });
  return { asker, seen, say: (yes: boolean) => (answer = yes) };
}

test('the editor asks its page first: unchanged leaves without a question, changed or silent asks', async () => {
  const e = editorPage();
  const unchanged = e.asker.mayLeave();
  e.asker.changed(false);
  assert.equal(await unchanged, true);
  assert.deepEqual(e.seen, { asked: 1, confirms: 0 });
  const changed = e.asker.mayLeave();
  assert.equal(e.asker.mayLeave(), changed, 'Back, the arrow and a link share one question');
  e.asker.changed(true);
  assert.equal(await changed, false, 'Stay');
  e.say(true);
  assert.equal(await e.asker.mayLeave(), true, 'no answer from the page: asked anyway, and Leave leaves');
  assert.deepEqual(e.seen, { asked: 3, confirms: 2 });
  e.asker.changed(true); // a late answer opens nothing
  await tick();
  assert.equal(e.seen.confirms, 2);
});

test('the screens that hold unsaved work say so while they are open', () => {
  const editor = read('app/editor.tsx');
  assert.match(editor, /holdOpen\(async \(\) => \(isDrawing\(\) \? confirmLeave\(\) : reading\.current \|\| asker\.mayLeave\(\)\)\)/, 'a signature on the drawing field is not in the page yet');
  assert.match(read('app/cv/new.tsx'), /useUnsaved\(!!\(profile\.trim\(\) \|\| role\.trim\(\)\), /);
  assert.match(read('app/cv/[id].tsx'), /useUnsaved\(!!instruction\.trim\(\), /);
  assert.match(read('app/scan/page.tsx'), /useUnsaved\(draft !== null, .*, false\);/, 'a crop or a filter is not typed: Back closes it as before');
  assert.match(read('app/scan-text.tsx'), /useUnsaved\(state\.type === 'done' && !!state\.text, .*, typed\);/, 'its photo is already deleted');
  assert.match(read('app/scan/receipt.tsx'), /useUnsaved\(edited && phase\.kind === 'ready', /);
  assert.match(read('app/scan/receipt.tsx'), /const edit = [\s\S]{0,80}setEdited\(true\);/);
  assert.match(read('app/scan/receipt.tsx'), /setFields\(\{ amount: amountText\(amountMinor\)[^\n]*\n\s*setEdited\(false\);/, 'read again: the corrections are gone already');
  const memory = read('app/memory.tsx');
  assert.match(memory, /const changed = text !== memory\.text \|\| health !== memory\.marked;\s*useUnsaved\(changed, /);
  assert.match(memory, /useUnsaved\(!!draft\.trim\(\), /);
  assert.match(memory, /useUnsaved\(!!text\.trim\(\), /);
  // The scanned pages themselves are on the phone after every photo and change, and Library offers to go on with them.
  assert.match(read('app/scan/review.tsx'), /useUnsaved\(title !== firstTitle, /);
  assert.match(read('app/scan/review.tsx'), /const commit = [\s\S]{0,120}saveSession\(next\)/);
});

test('no header closes a screen past that question, and a memory being edited asks before its sheet closes', () => {
  for (const file of ['app/cv/new.tsx', 'app/cv/[id].tsx', 'app/memory.tsx', 'app/scan/receipt.tsx', 'app/scan-text.tsx']) {
    const headers = read(file).match(/<Header [^\n]*onPress=\{[^\n]*/g) ?? [];
    assert.ok(headers.length > 0, file);
    for (const h of headers) assert.match(h, /onPress=\{goBack\}/, file);
  }
  assert.match(read('app/scan/review.tsx'), /'scan\/capture'\) \(replace \? router\.back : goBack\)\(\);/);
  assert.match(read('app/memory.tsx'), /<Sheet visible title="Edit memory" doneLabel="Save" onClose=\{close\}/);
});

test('the one sheet for an idea, a new name or a new folder asks the same before it closes', () => {
  const sheets = read('src/library/sheets.tsx');
  const name = sheets.slice(sheets.indexOf('export function NameSheet('), sheets.indexOf('export function FolderPickerSheet('));
  assert.match(name, /const changed = value !== initial;\s*useUnsaved\(changed, \.\.\.UNSAVED\);/);
  assert.match(name, /const close = \(\) => \(changed \? void askLeave\(\.\.\.UNSAVED\)\.then\(\(yes\) => yes && onClose\(\)\) : onClose\(\)\);/);
  assert.match(name, /<Sheet visible title=\{title\} doneLabel="Save" onClose=\{close\} onDone=\{submit\}>/);
  assert.match(name, /await onSubmit\(value\);\s*onClose\(\);/, 'saved: no question');
});

test('the tags sheet asks too while a new tag is not saved, but never about ticks alone', () => {
  const sheets = read('src/library/sheets.tsx');
  const tags = sheets.slice(sheets.indexOf('export function TagsSheet('));
  assert.match(tags, /if \(!known\.includes\(tag\)\) \{\s*setKnown\(\(k\) => \[\.\.\.k, tag\]\);\s*setAdded\(\(a\) => \[\.\.\.a, tag\]\);/);
  assert.match(tags, /const typed = draftTag\(\);\s*const unsaved = \(typed !== null && !selected\.includes\(typed\)\) \|\| added\.some\(\(t\) => selected\.includes\(t\)\);\s*useUnsaved\(unsaved, \.\.\.UNSAVED\);/);
  assert.match(tags, /const close = \(\) => \(unsaved \? void askLeave\(\.\.\.UNSAVED\)\.then\(\(yes\) => yes && onClose\(\)\) : onClose\(\)\);/);
  assert.match(tags, /<Sheet visible title="Tags" doneLabel="Save" onClose=\{close\} onDone=\{save\}>/);
  assert.match(tags, /await onSave\([^\n]*\);\s*onClose\(\);/, 'saved: no question');
});
