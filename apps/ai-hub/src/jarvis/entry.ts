/**
 * What a card may do without a tap. `own` is true only for the private entry (the tile, the shortcut, AI hub's row). The assist gesture's entry
 * is open to every app on the phone, and Android can't prove who started it: the assistant would have to share its identity first
 * (Activity.getLaunchedFromUid). So there the words wait in the box for the owner's tap on Ask.
 */
export function mayDo(own: unknown, locked: boolean): { listen: boolean; send: boolean } {
  return { listen: !locked, send: own === true && !locked };
}
