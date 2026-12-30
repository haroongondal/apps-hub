// Which typed password a sign-in saves, decided from the password boxes of the submitted form alone. Pure: no DOM.
// A change-password form holds the current password and the new one (often twice); only the new one is ever saved.

/** typed: the person typed, pasted or had Strongroom fill this box; a box a page filled on its own counts as empty. */
export type PasswordBox = { value: string; autocomplete: string; typed: boolean };
/** index: the box whose value is saved; change: the form also held the current password, in box `current`. */
export type Chosen = { index: number; change: boolean; current?: number };

const marked = (box: PasswordBox, token: string) => box.autocomplete.toLowerCase().split(/\s+/).includes(token);
const changed = (index: number, current: number | undefined): Chosen => ({ index, change: true, ...(current !== undefined && { current }) });

/** null when nothing should be saved: no password typed, a new password typed twice differently, or no way to tell the new one. */
export function passwordToSave(boxes: PasswordBox[]): Chosen | null {
  const filled = boxes.flatMap((box, index) => (box.typed && box.value !== '' ? [{ box, index }] : []));
  if (filled.length === 0) return null;
  const fresh = filled.filter(({ box }) => marked(box, 'new-password'));
  if (fresh.length > 0) {
    // The page says which boxes are new; a repeat that differs is a typo, and saving either half could lock the owner out.
    if (!fresh.every(({ box }) => box.value === fresh[0].box.value)) return null;
    // An unmarked box with the same password is its repeat, not the current one.
    const rest = filled.filter((f) => !fresh.includes(f) && f.box.value !== fresh[0].box.value);
    if (rest.length === 0) return { index: fresh[0].index, change: false };
    return changed(fresh[0].index, rest.length === 1 ? rest[0].index : undefined);
  }
  if (filled.length === 1) return { index: filled[0].index, change: false };
  const current = filled.filter(({ box }) => marked(box, 'current-password'));
  const last = filled[filled.length - 1];
  // Two or three boxes whose last two match: a new password and its repeat, after the current one when there are three.
  if (filled.length <= 3 && last.box.value === filled[filled.length - 2].box.value) {
    if (current.some((c) => c.index === last.index)) return null;
    if (filled.length === 3) return changed(last.index, filled[0].index);
    return current.length > 0 ? changed(last.index, current[0].index) : { index: last.index, change: false };
  }
  // The current password and one other box: the other is the new one.
  if (current.length === 1 && filled.length === 2) return changed(filled.find((f) => f !== current[0])!.index, current[0].index);
  return null;
}

/** A visible text, email or phone box above the password; text: its name, id, placeholder and label. */
export type UserBox = { type: string; text: string; autocomplete: string };

const NAMED = /user|email|login/i;
const rank = (b: UserBox): number => {
  const tokens = b.autocomplete.toLowerCase().split(/\s+/);
  return tokens.includes('username') ? 0 : b.type === 'email' || tokens.includes('email') ? 1 : NAMED.test(b.text) ? 2 : 3;
};

/** Which of the boxes above a password holds the username, -1 for none: the one the page marks, then an email box, then one named so; the nearest of equals. As the phone's FormDetector. */
export function usernameBox(boxes: readonly UserBox[]): number {
  const ranks = boxes.map(rank);
  return ranks.lastIndexOf(Math.min(...ranks));
}

/** Whether a box says it takes an email or username, so what was typed there names the account on a later password step. */
export const namesUser = (b: UserBox): boolean => rank(b) < 3;

/** The email a password step carries along in a hidden or read-only box, "" when there is none or more than one. */
export function carriedEmail(boxes: readonly { name: string; value: string }[]): string {
  const found = new Set(boxes.filter((b) => NAMED.test(b.name) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.value)).map((b) => b.value));
  return found.size === 1 ? [...found][0] : '';
}

/** What a trusted beforeinput announced, with the box as it was then. */
export type Edit = { type: string; data: string | null; value: string; start: number; end: number };

/**
 * Whether an input event is what the person's own key, paste or delete made of the box. A page can have trusted input events fired too, with
 * execCommand: alone, where no beforeinput comes first, or inside the person's own, where the text differs. Undo can bring back anything, so it isn't.
 */
export function byPerson(before: Edit | undefined, type: string, data: string | null, value: string): boolean {
  // A box's maxlength cuts a paste, and only what went in is reported afterwards.
  if (!before || before.type !== type || !(before.data === data || (data && before.data?.startsWith(data)))) return false;
  const was = before.value;
  if (type.startsWith('delete')) {
    let same = 0;
    while (same < value.length && value[same] === was[same]) same++;
    return value.length < was.length && was.endsWith(value.slice(same));
  }
  const text = (data ?? '').replace(/[\r\n]/g, '');
  if (!type.startsWith('insert') || text === '') return false;
  // An input method replaces its own unfinished text, which is not the selection.
  if (type === 'insertCompositionText') return [...value].some((_, at) => value.startsWith(text, at) && was.startsWith(value.slice(0, at)) && was.endsWith(value.slice(at + text.length)));
  return value === was.slice(0, before.start) + text + was.slice(before.end);
}
