import type { Aod, FaceInfo, Settings, Theme } from 'halo-engine';
import { parseTime } from './notifyForm.ts';
import { DESIGN_FACE } from './settings.ts';

export type Slot = Aod['slots'][number];

export const MAX_SLOTS = 4;
export const MAX_THEMES = 20;
const TIME_ERROR = 'Use 24-hour time, like 07:00.';
const REPEAT_ERROR = 'Another slot starts at this time.';

/** One message per row as typed: a time that is not 24-hour HH:MM, or a start time another row has too. */
export function slotErrors(slots: readonly Slot[]): (string | null)[] {
  const times = slots.map((s) => parseTime(s.start));
  return times.map((t) => (t === null ? TIME_ERROR : times.filter((x) => x === t).length > 1 ? REPEAT_ERROR : null));
}

/** The slots to save: sorted by start time, or null while a row is wrong or there are more than four. */
export function commitSlots(slots: readonly Slot[]): Slot[] | null {
  if (slots.length > MAX_SLOTS || slotErrors(slots).some((e) => e !== null)) return null;
  return slots.map((s) => ({ start: parseTime(s.start) as string, themeId: s.themeId })).sort((a, b) => a.start.localeCompare(b.start));
}

/** The rows plus one at the first free full hour; null at four rows. */
export function addSlot(slots: readonly Slot[], themeId: string): Slot[] | null {
  if (slots.length >= MAX_SLOTS) return null;
  const used = new Set(slots.map((s) => s.start));
  const start = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`).find((t) => !used.has(t));
  return start ? [...slots, { start, themeId }] : null;
}

/** The lowest unused `theme-<n>`; null at 20 themes. */
export function nextThemeId(themes: readonly Theme[]): string | null {
  if (themes.length >= MAX_THEMES) return null;
  const used = new Set(themes.map((t) => t.id));
  for (let n = 1; ; n += 1) if (!used.has(`theme-${n}`)) return `theme-${n}`;
}

/** A copy of `base` as a new theme (no photo, its own lists); null at 20 themes. */
export function newTheme(themes: readonly Theme[], base: Theme): Theme | null {
  const id = nextThemeId(themes);
  if (!id) return null;
  const { design, ...copy }: Theme = JSON.parse(JSON.stringify(base));
  // A designed face is its picture plus the parts placed on it; a copy has no picture, so it starts as a plain clock.
  const plain = design ? { face: 'big-digits', dim: 0.5 } : {};
  return { ...copy, ...plain, id, name: `Theme ${id.slice('theme-'.length)}`, photo: false };
}

/** The change that adds a copy of a ready-made theme to the list as it is by then, with its own id and a free name; nothing at 20 themes. */
export const addReady = (ready: Theme, use: boolean) => (latest: Pick<Settings, 'themes' | 'aod'>): { themes?: Theme[]; aod?: Partial<Aod> } => {
  const id = nextThemeId(latest.themes);
  if (!id) return {};
  const taken = new Set(latest.themes.map((t) => t.name));
  let name = ready.name;
  for (let n = 2; taken.has(name); n += 1) name = `${ready.name} (${n})`;
  const copy: Theme = JSON.parse(JSON.stringify(ready));
  return { themes: [...latest.themes, { ...copy, id, name }], ...(use && { aod: { themeId: id } }) };
};

/** Why a theme put in use now would not be seen yet; null when nothing is in the way. */
export function whyNotShown(aod: Aod): string | null {
  if (!aod.enabled) return 'The always-on screen is off. Turn it on at the top of the Screen page.';
  return aod.slots.length > 0 ? 'Your time slots still choose the theme. Pick this one in a slot to see it.' : null;
}

/** A face sent from Design Editor: its places, fonts and colours come from the design. */
export const isDesigned = (theme: Theme): boolean => theme.face === DESIGN_FACE && theme.design !== undefined;

/** The face line under a theme's name; an unknown face shows as Big digits, as the always-on screen draws it. */
export const faceName = (theme: Theme, faces: readonly Pick<FaceInfo, 'id' | 'name'>[]): string =>
  isDesigned(theme) ? 'Made in Design Editor' : (faces.find((f) => f.id === theme.face)?.name ?? 'Big digits');

/** The themes and always-on settings without theme `id`; null for the last theme or an unknown id. */
export function removeTheme(themes: readonly Theme[], aod: Aod, id: string): { themes: Theme[]; aod: Aod } | null {
  const rest = themes.filter((t) => t.id !== id);
  if (rest.length === 0 || rest.length === themes.length) return null;
  const themeId = aod.themeId === id || !rest.some((t) => t.id === aod.themeId) ? rest[0].id : aod.themeId;
  return { themes: rest, aod: { ...aod, themeId, slots: aod.slots.filter((s) => s.themeId !== id) } };
}

/** The change that deletes theme `id` from the settings as they are by then; nothing when it is the last one or already gone. */
export const dropTheme = (id: string) => (latest: Pick<Settings, 'themes' | 'aod'>): { themes?: Theme[]; aod?: Aod } => removeTheme(latest.themes, latest.aod, id) ?? {};

/** What goes with the theme, for the Undo bar. */
export function deletedLine(theme: Theme, slots: readonly Slot[]): string {
  const n = slots.filter((s) => s.themeId === theme.id).length;
  const times = n === 1 ? 'its time slot' : `${theme.photo ? '' : 'its '}${n} time slots`;
  const also = [theme.photo && 'its photo', n > 0 && times].filter(Boolean);
  return also.length === 0 ? `${theme.name} deleted.` : `${theme.name} deleted, with ${also.join(' and ')}.`;
}
