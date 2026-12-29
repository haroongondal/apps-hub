/**
 * How far a screen whose lower edge is at `bottom` must end higher so the keyboard doesn't cover it; `keyboardTop` is the keyboard's upper edge.
 * It compares edges, not the keyboard's height, so a window the phone already made shorter is not lifted a second time.
 */
export function keyboardLift(bottom: number, keyboardTop: number | undefined): number {
  // shortcut: `bottom` counts from the window's top and `keyboardTop` from the display's, so the lower app of a split screen is lifted too little; subtract the window's offset when that matters.
  // iOS reports a top of 0 with Prefer Cross-Fade Transitions on.
  return keyboardTop ? Math.max(0, bottom - keyboardTop) : 0;
}
