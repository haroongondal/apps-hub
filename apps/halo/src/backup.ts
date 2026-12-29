// Pure copy for the settings file screen, so node --test can check it.

const ERRORS: Record<string, string> = {
  SAVE_FAILED: 'Halo could not save the file. Try again, or pick another folder.',
  BACKUP_TOO_BIG: "Nothing was saved: with all your theme photos the file would be too big to load again. Remove a photo or delete a theme you don't need, then save again.",
  TOO_BIG: 'That file is too big to be a Halo settings file.',
  NOT_HALO_FILE: 'That is not a Halo settings file. Pick a file Halo saved.',
  READ_FAILED: 'Halo could not read that file. Try again.',
  NO_IMPORT: 'Pick the file again.',
  CHANGED: 'Your settings changed since the file was read. Pick the file again.',
};

/** A plain message for a rejected export or import; never the native error text. */
export function backupError(e: unknown, fallback: string): string {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  return ERRORS[code] ?? fallback;
}

export const LINKS_STAY = 'Links to your other apps stay as they are on this phone.';

/** The lines the screen shows before the owner taps Apply. */
export function previewLines(changes: readonly string[]): string[] {
  const lines = changes.filter((l) => typeof l === 'string' && l.trim() !== '');
  return [...(lines.length > 0 ? lines : ['Nothing would change.']), LINKS_STAY];
}
