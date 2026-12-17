package expo.modules.clipboardcore.core

/**
 * The clips table, its upgrades and the sweep's read, as plain SQL so the JVM tests run them on real SQLite.
 *
 * Version 3 adds has_file: 1 on an image row whose picture this app keeps in files/clips. Builds before image files (0.2.x) saved an image
 * clip as a row holding only the other app's address; those rows never had a file and keep has_file 0, so the sweep never takes them for
 * a row whose file went missing.
 */
object ClipSchema {
  const val VERSION = 3

  const val CREATE =
    "CREATE TABLE clips (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, " +
      "text TEXT, mime TEXT, source TEXT, via TEXT NOT NULL, grab_ms INTEGER, pinned INTEGER NOT NULL DEFAULT 0, pinned_at INTEGER, " +
      "has_file INTEGER NOT NULL DEFAULT 0)"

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
  }

  /** The sweep's read of every row; columns: id, kind, at, pinned, pinned_at, short text (codes saved as text by an older build), has_file. */
  fun sweepSelect(recheckChars: Int): String =
    "SELECT id, kind, at, pinned, pinned_at, CASE WHEN kind = 'text' AND length(text) <= $recheckChars THEN text END, has_file FROM clips"
}
