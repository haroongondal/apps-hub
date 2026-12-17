import { EMPTY_PREFS, parseReelPrefs, prefsText, type ReelPrefs } from '@apps-hub/media-core';
import * as FileSystem from 'expo-file-system/legacy';

// The owner's "Never pick photos like this" choices: files/reel-prefs.json in the app's own folder, never shared.
const FILE = () => `${FileSystem.documentDirectory}reel-prefs.json`;

export async function loadReelPrefs(): Promise<ReelPrefs> {
  try { return parseReelPrefs(await FileSystem.readAsStringAsync(FILE())); } catch { return EMPTY_PREFS; }
}

export const saveReelPrefs = (p: ReelPrefs) => FileSystem.writeAsStringAsync(FILE(), prefsText(p)).catch(() => undefined);

export const forgetReelPrefs = () => FileSystem.deleteAsync(FILE(), { idempotent: true }).catch(() => undefined);
