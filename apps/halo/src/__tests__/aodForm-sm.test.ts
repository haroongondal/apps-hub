// Seeded state machine of the always-on screen's themes and time slots, as AodScreen and ThemeScreen drive them: the owner adds
// themes (copies of the current one), deletes themes (known, unknown, the last one), adds slot rows, types slot times (valid,
// partial, padded, out of range), deletes rows, and each change saves only when every row is right (commitSlots); a delete
// remounts AodScreen, so its rows restart from the saved slots. After every step: 1 to 20 themes with unique well-formed ids,
// the always-on theme is one of them, every saved slot names an existing theme, saved slots are at most four, sorted and
// distinct; Add never makes a row that clashes with another; and the saved settings survive the engine's normalize unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { DEFAULT_SETTINGS, normalize, type Settings } from 'halo-engine/src/settings.ts';
import { MAX_SLOTS, MAX_THEMES, addSlot, commitSlots, newTheme, removeTheme, slotErrors, type Slot } from '../aodForm.ts';
import { parseTime } from '../notifyForm.ts';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TYPED = ['07:00', '7:00', '07:0', '', '23:59', '24:00', '00:00', '12:30', '06:00', '18:45', '99:99', 'ab:cd', '01:00'];
const ID = /^[a-z0-9-]{1,40}$/;

function play(seed: number, steps: number): string | null {
  const rnd = mulberry32(seed);
  const int = (n: number) => Math.floor(rnd() * n);
  let s: Settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  let rows: Slot[] = s.aod.slots;
  const trail: string[] = [];
  for (let i = 0; i < steps; i++) {
    const ev = int(8);
    if (ev === 0) {
      const base = s.themes.find((t) => t.id === s.aod.themeId) ?? s.themes[0];
      const created = newTheme(s.themes, base);
      trail.push(`new theme ${created?.id ?? 'refused'}`);
      if (created) s = { ...s, themes: [...s.themes, created] };
      else if (s.themes.length < MAX_THEMES) return `seed ${seed}: newTheme refused under ${MAX_THEMES} themes`;
    } else if (ev === 1) {
      const id = int(6) === 0 ? 'no-such-theme' : s.themes[int(s.themes.length)].id;
      const next = removeTheme(s.themes, s.aod, id);
      trail.push(`delete ${id}${next ? '' : ' refused'}`);
      if (next) {
        s = { ...s, themes: next.themes, aod: next.aod };
        rows = s.aod.slots;
      }
    } else if (ev === 2) {
      // Add a time slot: disabled at four rows; the new row takes the always-on theme.
      if (rows.length >= MAX_SLOTS) continue;
      const next = addSlot(rows, s.aod.themeId);
      trail.push(`add ${next ? next[next.length - 1].start : 'refused'}`);
      if (!next) continue;
      const added = next[next.length - 1].start;
      if (rows.some((r) => parseTime(r.start) === added)) return `seed ${seed}: Add made ${added}, a time another row has, after ${trail.join(', ')}`;
      rows = next;
    } else if (ev === 3 && rows.length > 0) {
      const at = int(rows.length);
      const typed = TYPED[int(TYPED.length)];
      trail.push(`type ${at}=${JSON.stringify(typed)}`);
      rows = rows.map((r, j) => (j === at ? { ...r, start: typed } : r));
    } else if (ev === 4 && rows.length > 0) {
      const at = int(rows.length);
      trail.push(`remove row ${at}`);
      rows = rows.filter((_, j) => j !== at);
    } else if (ev === 5 && rows.length > 0) {
      const at = int(rows.length);
      const theme = s.themes[int(s.themes.length)].id;
      trail.push(`row ${at} theme ${theme}`);
      rows = rows.map((r, j) => (j === at ? { ...r, themeId: theme } : r));
    } else if (ev === 6) {
      const theme = s.themes[int(s.themes.length)].id;
      trail.push(`always-on theme ${theme}`);
      s = { ...s, aod: { ...s.aod, themeId: theme } };
    } else {
      trail.push('look');
    }
    // changeRows: the rows save only when every one is right.
    const valid = commitSlots(rows);
    if (valid) s = { ...s, aod: { ...s.aod, slots: valid } };

    const fail = (why: string) => `seed ${seed}: ${why} after ${trail.join(', ')}`;
    const ids = s.themes.map((t) => t.id);
    if (ids.length < 1 || ids.length > MAX_THEMES) return fail(`${ids.length} themes`);
    if (new Set(ids).size !== ids.length) return fail(`a theme id twice: ${ids}`);
    if (!ids.every((x) => ID.test(x))) return fail(`a bad theme id: ${ids}`);
    if (!ids.includes(s.aod.themeId)) return fail(`always-on theme ${s.aod.themeId} is gone`);
    const slots = s.aod.slots;
    if (slots.length > MAX_SLOTS) return fail(`${slots.length} slots`);
    if (slots.some((x) => !ids.includes(x.themeId))) return fail(`a slot names a deleted theme: ${JSON.stringify(slots)}`);
    if (slots.some((x) => parseTime(x.start) !== x.start)) return fail(`a saved slot time is not HH:MM: ${JSON.stringify(slots)}`);
    if (slots.some((x, j) => j > 0 && slots[j - 1].start >= x.start)) return fail(`slots not sorted and distinct: ${JSON.stringify(slots)}`);
    if ((valid === null) !== (rows.length > MAX_SLOTS || slotErrors(rows).some((e) => e !== null))) return fail('commit and the row errors disagree');
    const again = normalize(JSON.parse(JSON.stringify(s)));
    if (!isDeepStrictEqual(again.themes, s.themes) || !isDeepStrictEqual(again.aod, s.aod)) {
      return fail('the saved settings change in the engine');
    }
  }
  return null;
}

test('always-on themes and slots: 2000 seeded editing sessions keep every theme and slot consistent', () => {
  for (let seed = 1; seed <= 2000; seed++) {
    if (play(seed, 60) === null) continue;
    let n = 1;
    while (play(seed, n) === null) n++;
    assert.fail(play(seed, n)!);
  }
});
