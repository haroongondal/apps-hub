package expo.modules.clipboardcore.core

/**
 * The clips table, its upgrades and the sweep's read, as plain SQL so the JVM tests run them on real SQLite.
 *
 * Version 3 adds has_file: 1 on an image row whose picture this app keeps in files/clips. Builds before image files (0.2.x) saved an image
 * clip as a row holding only the other app's address; those rows never had a file and keep has_file 0, so the sweep never takes them for
 * a row whose file went missing.
 *
 * Version 4 adds label, the name of a saved text. A row with a label is kept for good and is not part of the history: the sweep, "Clear all",
 * the newest-clip checks and the pinned share all leave it out.
 */
object ClipSchema {
  const val VERSION = 4

  const val CREATE =
    "CREATE TABLE clips (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, " +
      "text TEXT, mime TEXT, source TEXT, via TEXT NOT NULL, grab_ms INTEGER, pinned INTEGER NOT NULL DEFAULT 0, pinned_at INTEGER, " +
      "has_file INTEGER NOT NULL DEFAULT 0, label TEXT)"

  /**
   * The statements that bring a database from [oldVersion] to [VERSION]. [filed] are the clip ids whose image file is in files/clips when
   * the upgrade runs: a build with image files wrote them, so their rows count as having a file. Every other image row stays a legacy row.
   */
  fun upgrade(oldVersion: Int, filed: Collection<Long>): List<String> = buildList {
    // Version 2 adds pinned_at; clips pinned before it count as pinned when they were saved.
    if (oldVersion < 2) {
      add("ALTER TABLE clips ADD COLUMN pinned_at INTEGER")
      add("UPDATE clips SET pinned_at = at WHERE pinned = 1")
    }
    if (oldVersion < 3) {
      add("ALTER TABLE clips ADD COLUMN has_file INTEGER NOT NULL DEFAULT 0")
      if (filed.isNotEmpty()) add("UPDATE clips SET has_file = 1 WHERE kind = 'image' AND id IN (${filed.joinToString(",")})")
    }
    if (oldVersion < 4) {
      add("ALTER TABLE clips ADD COLUMN label TEXT")
    }
  }

  /** The rows that are clips: everything but the saved texts. */
  const val HISTORY = "label IS NULL"

  /** The lists' rows, before [ORDER]. */
  const val ROWS = "SELECT id, at, kind, text, mime, source, via, grab_ms, pinned, label FROM clips"

  /** Saved texts in the order they were saved, so none moves from where the thumb expects it, then pinned clips, then the newest. */
  const val ORDER = "ORDER BY label IS NULL, CASE WHEN label IS NOT NULL THEN pinned_at END, pinned DESC, at DESC, id DESC"

  /** The newest clip, which a new copy is compared with. */
  const val NEWEST = "SELECT id, kind, text FROM clips WHERE label IS NULL ORDER BY at DESC, id DESC LIMIT 1"

  /** Gives a text clip a name, or changes a saved text, which keeps its place: name, text, now, id. */
  const val SAVE =
    "UPDATE clips SET label = ?, text = ?, pinned = 1, pinned_at = CASE WHEN label IS NULL THEN ? ELSE pinned_at END " +
      "WHERE id = ? AND kind = 'text'"

  /** A row's text without its spaces, tabs, line breaks and no-break spaces. */
  const val SOLID = "replace(replace(replace(replace(replace(text, ' ', ''), char(9), ''), char(10), ''), char(13), ''), char(160), '')"

  /**
   * One page of the pinned share after an id. No saved text, and no pinned clip that says the same as one, whatever its spaces: either would hand
   * it to another app. ClipLinks.pinnedPage checks both again.
   */
  const val PINNED =
    "SELECT id, kind, text, pinned, COALESCE(pinned_at, at), source, label FROM clips " +
      "WHERE pinned = 1 AND kind = 'text' AND text IS NOT NULL AND label IS NULL " +
      "AND $SOLID NOT IN (SELECT $SOLID FROM clips WHERE label IS NOT NULL) AND id > ? ORDER BY id ASC LIMIT ?"

  /** The sweep's read of every clip; columns: id, kind, at, pinned, pinned_at, short text (codes saved as text by an older build), has_file. */
  fun sweepSelect(recheckChars: Int): String =
    "SELECT id, kind, at, pinned, pinned_at, CASE WHEN kind = 'text' AND length(text) <= $recheckChars THEN text END, has_file FROM clips WHERE label IS NULL"
}
