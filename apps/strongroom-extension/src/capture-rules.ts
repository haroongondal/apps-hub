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
    const rest = filled.filter((f) => !fresh.includes(f));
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
