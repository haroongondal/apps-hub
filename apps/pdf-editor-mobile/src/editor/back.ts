export interface BackPorts {
  /** Closes the signature sheet; false when it was not open. */
  closeField(): boolean;
  reading(): boolean;
  /** The arrow's own way out: leaves when nothing changed, otherwise asks first. */
  leave(): void;
}

/** Android Back in the editor. False lets Android close the screen at once: while only reading there is nothing to lose. */
export function backPress({ closeField, reading, leave }: BackPorts): boolean {
  if (closeField()) return true;
  if (reading()) return false;
  leave();
  return true;
}
