import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, STARTER_THEMES } from 'halo-engine/src/settings.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addReady, addSlot, commitSlots, deletedLine, dropTheme, faceName, newTheme, nextThemeId, removeTheme, slotErrors, whyNotShown } from '../aodForm.ts';
import { applyPatch } from '../settingsPatch.ts';

const slot = (start: string, themeId = 'night') => ({ start, themeId });

test('commitSlots sorts valid slots by start time', () => {
  assert.deepEqual(commitSlots([slot('18:00', 'pulse'), slot('07:00')]), [slot('07:00'), slot('18:00', 'pulse')]);
  assert.deepEqual(commitSlots([]), []);
});

test('commitSlots refuses a bad or repeated time and more than four slots', () => {
  assert.equal(commitSlots([slot('7:00')]), null);
  assert.equal(commitSlots([slot('07:00'), slot('07:00', 'pulse')]), null);
  assert.equal(commitSlots(['01:00', '02:00', '03:00', '04:00', '05:00'].map((t) => slot(t))), null);
  assert.equal(commitSlots(['01:00', '02:00', '03:00', '04:00'].map((t) => slot(t)))?.length, 4);
});

test('slotErrors names each bad row and marks every row of a repeated time', () => {
  const e = slotErrors([slot('07:00'), slot('25:00'), slot('07:00', 'pulse'), slot('09:00')]);
  assert.equal(e[0], 'Another slot starts at this time.');
  assert.equal(e[1], 'Use 24-hour time, like 07:00.');
  assert.equal(e[2], 'Another slot starts at this time.');
  assert.equal(e[3], null);
});

test('addSlot picks a free hour, keeps order of entry and stops at four', () => {
  assert.deepEqual(addSlot([], 'night'), [slot('00:00')]);
  assert.deepEqual(addSlot([slot('00:00')], 'pulse'), [slot('00:00'), slot('01:00', 'pulse')]);
  const four = ['00:00', '01:00', '02:00', '03:00'].map((t) => slot(t));
  assert.equal(addSlot(four, 'night'), null);
});

test('nextThemeId gives the lowest free theme-n and stops at 20 themes', () => {
  assert.equal(nextThemeId(STARTER_THEMES), 'theme-1');
  const ids = (...n: number[]) => n.map((i) => ({ ...STARTER_THEMES[0], id: `theme-${i}` }));
  assert.equal(nextThemeId(ids(1, 2, 4)), 'theme-3');
  const twenty = Array.from({ length: 20 }, (_, i) => ({ ...STARTER_THEMES[0], id: `t${i}` }));
  assert.equal(nextThemeId(twenty), null);
});

test('newTheme copies a theme under a new id and name, without its photo', () => {
  const base = { ...STARTER_THEMES[2], photo: true };
  const t = newTheme(STARTER_THEMES, base);
  assert.ok(t);
  assert.equal(t.id, 'theme-1');
  assert.equal(t.name, 'Theme 1');
  assert.equal(t.face, base.face);
  assert.equal(t.photo, false);
  assert.notEqual(t.faceOptions, base.faceOptions);
  assert.notEqual(t.colours.palette, base.colours.palette);
});

test('removeTheme falls back to the first remaining theme and drops its slots', () => {
  const aod = { ...DEFAULT_SETTINGS.aod, themeId: 'pulse', slots: [slot('07:00', 'pulse'), slot('20:00', 'glass')] };
  const r = removeTheme(STARTER_THEMES, aod, 'pulse');
  assert.ok(r);
  assert.deepEqual(r.themes.map((t) => t.id), ['night', 'glass', 'mono']);
  assert.equal(r.aod.themeId, 'night');
  assert.deepEqual(r.aod.slots, [slot('20:00', 'glass')]);
});

test('removeTheme keeps the chosen theme when another one goes, and never removes the last or an unknown one', () => {
  const aod = { ...DEFAULT_SETTINGS.aod, themeId: 'glass' };
  assert.equal(removeTheme(STARTER_THEMES, aod, 'mono')?.aod.themeId, 'glass');
  assert.equal(removeTheme([STARTER_THEMES[0]], aod, 'night'), null);
  assert.equal(removeTheme(STARTER_THEMES, aod, 'nope'), null);
});

test('the Undo bar says exactly what a deleted theme takes with it', () => {
  const [night] = STARTER_THEMES;
  assert.equal(deletedLine(night, []), 'Night deleted.');
  assert.equal(deletedLine({ ...night, photo: true }, [slot('07:00', 'pulse')]), 'Night deleted, with its photo.');
  assert.equal(deletedLine(night, [slot('07:00'), slot('08:00', 'pulse')]), 'Night deleted, with its time slot.');
  assert.equal(deletedLine({ ...night, photo: true }, [slot('07:00'), slot('08:00')]), 'Night deleted, with its photo and 2 time slots.');
});

test('a delete that ends after "Add theme" keeps the new theme and only drops its own', () => {
  const before = { ...DEFAULT_SETTINGS, themes: [...STARTER_THEMES] };
  const added = newTheme(before.themes, before.themes[0])!;
  const now = applyPatch(before, { themes: [...before.themes, added] });
  const after = applyPatch(now, dropTheme('pulse'));
  assert.deepEqual(after.themes.map((t) => t.id), ['night', 'glass', 'mono', added.id]);
  // The theme became the last one, or is gone already: nothing changes.
  const one = { ...before, themes: [STARTER_THEMES[0]] };
  assert.deepEqual(applyPatch(one, dropTheme('night')), one);
});

test('the theme rows offer Delete with Undo, and the photo goes only when the Undo time is over', () => {
  const src = readFileSync(join(import.meta.dirname, '../AodScreen.tsx'), 'utf8');
  assert.match(src, /<RecordMenu/);
  assert.match(src, /<UndoBar message=\{deletedLine\(/);
  // clearBackground is called in one place: the run of the deferred delete.
  assert.equal(src.match(/clearBackground/g)?.length, 1);
  assert.match(src, /useDeferredDelete<Theme>\(\(t\) => \{[\s\S]{0,300}clearBackground\(t\.id\)/);
});

const design = { w: 1080, h: 2400, parts: [{ kind: 'icons' as const, x: 0.5, y: 0.5, w: 0.7, size: 0.075 }] };

test('a new theme copied from a designed face is an ordinary clock: the picture stays with the face it was made for', () => {
  const made = { ...STARTER_THEMES[0], id: 'face', face: 'design', photo: true, dim: 0, design };
  const copy = newTheme([made], made)!;
  assert.deepEqual([copy.face, copy.photo, copy.dim, 'design' in copy], ['big-digits', false, 0.5, false]);
  assert.equal(newTheme(STARTER_THEMES, STARTER_THEMES[1])!.face, 'ring-analog');
});

test('the theme list and the theme page know a designed face', () => {
  assert.equal(faceName({ ...STARTER_THEMES[0], face: 'design', design }, [{ id: 'big-digits', name: 'Big digits' }]), 'Made in Design Editor');
  assert.equal(faceName(STARTER_THEMES[0], [{ id: 'big-digits', name: 'Big digits' }]), 'Big digits');
  assert.equal(faceName({ ...STARTER_THEMES[0], face: 'gone' }, [{ id: 'big-digits', name: 'Big digits' }]), 'Big digits');
  const page = readFileSync(join(import.meta.dirname, '../ThemeScreen.tsx'), 'utf8');
  // What the design decides itself is not offered, and its picture can't be swapped for a photo.
  assert.match(page, /\{!designed && \(\s*<Group title="Face">/);
  assert.match(page, /\{!designed && \(\s*<Group title="Background photo"/);
});

test('a face added while Halo stays open beside Design Editor is read at once, after what was waiting is sent', () => {
  const hook = readFileSync(join(import.meta.dirname, '../useSettings.ts'), 'utf8');
  assert.match(hook, /HaloEngine\.addFaceAddedListener\(\(\) => \{\s*sync\.flush\(\);\s*sync\.reload\(\);\s*\}\)/);
  assert.match(readFileSync(join(import.meta.dirname, '../../modules/halo-engine/src/index.ts'), 'utf8'), /addFaceAddedListener: \(cb\) => native\.addListener\('onFaceAdded', cb\)/);
});

const moonlight = { ...STARTER_THEMES[3], id: 'moonlight', name: 'Moonlight', face: 'moon' };

test('a ready-made theme joins the list as an ordinary one, and the person\'s own stay as they are', () => {
  const before = { ...DEFAULT_SETTINGS, themes: [...STARTER_THEMES] };
  const once = applyPatch(before, addReady(moonlight, false));
  assert.deepEqual(once.themes.slice(0, -1), before.themes);
  assert.deepEqual(once.themes.at(-1), { ...moonlight, id: 'theme-1' });
  assert.deepEqual(once.aod, before.aod);
  const twice = applyPatch(once, addReady(moonlight, true));
  assert.deepEqual([twice.themes.at(-1)!.id, twice.themes.at(-1)!.name, twice.aod.themeId], ['theme-2', 'Moonlight (2)', 'theme-2']);
  assert.equal(applyPatch(twice, addReady(moonlight, false)).themes.at(-1)!.name, 'Moonlight (3)');
  assert.notEqual(once.themes.at(-1)!.faceOptions, moonlight.faceOptions, 'its own copy, so an edit never changes the gallery');
  const full = { ...before, themes: Array.from({ length: 20 }, (_, i) => ({ ...moonlight, id: `t${i}` })) };
  assert.deepEqual(applyPatch(full, addReady(moonlight, true)), full);
});

test('the gallery says why an added theme would not show yet', () => {
  const on = { ...DEFAULT_SETTINGS.aod, enabled: true };
  assert.equal(whyNotShown(on), null);
  assert.equal(whyNotShown({ ...on, enabled: false }), 'The always-on screen is off. Turn it on at the top of the Screen page.');
  assert.equal(whyNotShown({ ...on, slots: [slot('07:00')] }), 'Your time slots still choose the theme. Pick this one in a slot to see it.');
});

test('Add theme opens the gallery, which keeps the old way in and says what to do at twenty themes', () => {
  const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');
  assert.match(read('../AodScreen.tsx'), /label="Add theme"[^>]*onPress=\{onAddTheme\}/);
  assert.doesNotMatch(read('../AodScreen.tsx'), /label="Add theme"[^>]*disabled/);
  assert.match(read('../../App.tsx'), /route === 'gallery'\) return <GalleryScreen/);
  const gallery = read('../GalleryScreen.tsx');
  assert.match(gallery, /Start from the current one/);
  assert.match(gallery, /\{full && <Notice/);
  assert.match(gallery, /label="Add"[^>]*disabled=\{full\}/);
  assert.match(gallery, /label="Add and use"[^>]*disabled=\{full\}/);
  // Both grids are the one that is known to fit three to a row.
  assert.match(gallery, /<PictureCell/);
  assert.equal(read('../FacePicker.tsx').match(/width: '29%', flexGrow: 1, maxWidth: '33%'/g)?.length, 1);
});
