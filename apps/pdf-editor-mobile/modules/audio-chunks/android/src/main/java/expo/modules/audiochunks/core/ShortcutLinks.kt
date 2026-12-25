package expo.modules.audiochunks.core

// The only links a launcher shortcut or the home-screen widget may open, kept in step with LAUNCHER_SHORTCUTS and
// WIDGET_LINKS in src/nexus/shortcuts.ts.
// ShortcutActivity forwards one of these exact strings to MainActivity, never anything else it was given.
object ShortcutLinks {
  val ALLOWED: List<String> = listOf("pdfeditor://?capture=voice", "pdfeditor://meeting", "pdfeditor://?capture=note", "pdfeditor://scan/capture", "pdfeditor://?capture=ask")

  /** The link to open, or null when the intent's data is not exactly one of the fixed links. */
  fun forward(data: String?): String? = ALLOWED.firstOrNull { it == data }
}
