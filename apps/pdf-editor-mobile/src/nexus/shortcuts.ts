// Launcher shortcuts (long-press the Nexus icon). Each one only opens a screen in Nexus: an explicit intent to Nexus's
// own ShortcutActivity (android/app/src/main/res/xml/shortcuts.xml), which forwards only these fixed links
// (ShortcutLinks in modules/audio-chunks) to MainActivity without CLEAR_TASK, so a recording in progress survives.
// Nothing records or saves until the owner taps.

/** `jarvis`: a question from Jarvis waits in memory (NexusLinks.takeQuestion). */
export type ShortcutCapture = 'note' | 'voice' | 'ask' | 'jarvis';

export interface LauncherShortcut {
  id: string;
  label: string;
  longLabel: string;
  url: string;
}

export const LAUNCHER_SHORTCUTS: readonly LauncherShortcut[] = [
  { id: 'voice-note', label: 'Voice note', longLabel: 'Record a voice note', url: 'pdfeditor://?capture=voice' },
  { id: 'meeting', label: 'Meeting', longLabel: 'Record a meeting', url: 'pdfeditor://meeting' },
  { id: 'new-note', label: 'New note', longLabel: 'Write a note', url: 'pdfeditor://?capture=note' },
];

/** The home-screen widget's buttons beyond the three shortcuts, through the same ShortcutActivity. */
export const WIDGET_LINKS: readonly string[] = ['pdfeditor://scan/capture', 'pdfeditor://?capture=ask'];

/** Opened by AskNexusActivity in modules/nexus-links. It holds no question: any app may open a link. */
export const JARVIS_LINK = 'pdfeditor://?capture=jarvis';

/** The `capture` link parameter the Stream screen acts on: only the four exact values; anything else is ignored. */
export function shortcutCapture(value: string | string[] | undefined): ShortcutCapture | null {
  const v = Array.isArray(value) ? value[0] : value;
  return v === 'note' || v === 'voice' || v === 'ask' || v === 'jarvis' ? v : null;
}
