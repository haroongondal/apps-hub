package expo.modules.clipboardcore.core

import java.sql.Connection
import java.sql.DriverManager
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * The upgrade and the sweep's read on real SQLite (the cloud harness adds a JDBC driver; without one these are skipped). A phone that ran
 * a build before image files (0.2.x) holds image rows with only the other app's address; after this build's upgrade the first sweep must
 * keep every one of them, pinned or not.
 */
class ClipSchemaTest {
  private fun db(): Connection {
    val conn = runCatching { DriverManager.getConnection("jdbc:sqlite::memory:") }.getOrNull()
    assumeTrue("no SQLite JDBC driver on this classpath", conn != null)
    return conn!!
  }

  private fun Connection.exec(sql: String) = createStatement().use { it.execute(sql) }

  // What the sweep does with the rows it reads: the image rows, then ImageClip.broken against the image folder.
  private fun Connection.sweptImages(files: List<String>): List<Long> {
    val rows = createStatement().use { st ->
      st.executeQuery(ClipSchema.sweepSelect(40)).use { rs ->
        buildList { while (rs.next()) if (rs.getString(2) == ClipKind.IMAGE.id) add(ImageClip.Row(rs.getLong(1), rs.getInt(4) != 0, rs.getInt(7) != 0)) }
      }
    }
    return ImageClip.broken(rows, files)
  }

  // The schema as builds before image files made it (version 1, then 2 added pinned_at), with their image rows: the address only.
  private fun Connection.legacy(version: Int) {
    exec("CREATE TABLE clips (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT, mime TEXT, source TEXT, via TEXT NOT NULL, grab_ms INTEGER, pinned INTEGER NOT NULL DEFAULT 0)")
    if (version >= 2) exec("ALTER TABLE clips ADD COLUMN pinned_at INTEGER")
    exec("INSERT INTO clips (at, kind, text, mime, source, via, pinned) VALUES (1, 'image', 'content://com.example.photos/1', 'image/png', 'com.example', 'listener', 1)")
    exec("INSERT INTO clips (at, kind, text, mime, source, via, pinned) VALUES (2, 'image', 'content://com.example.photos/2', 'image/jpeg', 'com.example', 'listener', 0)")
    exec("INSERT INTO clips (at, kind, text, mime, source, via, pinned) VALUES (3, 'text', 'hello', NULL, 'com.example', 'listener', 0)")
  }

  @Test fun legacyImageRowsSurviveTheFirstSweepAfterTheUpgrade() {
    for (from in 1..2) db().use { c ->
      c.legacy(from)
      ClipSchema.upgrade(from, ImageClip.filed(emptyList())).forEach { c.exec(it) }
      assertEquals("from version $from", emptyList<Long>(), c.sweptImages(emptyList()))
    }
  }

  @Test fun rowsWhoseFileIsThereAtTheUpgradeCountAsFiledAndAreSweptOnceTheFileGoes() {
    db().use { c ->
      c.legacy(2)
      c.exec("INSERT INTO clips (at, kind, text, mime, source, via, pinned) VALUES (4, 'image', 'content://com.example.photos/4', 'image/png', 'com.example', 'listener', 0)")
      ClipSchema.upgrade(2, ImageClip.filed(listOf("4", "4.png"))).forEach { c.exec(it) }
      assertEquals(emptyList<Long>(), c.sweptImages(listOf("4")))
      assertEquals(listOf(4L), c.sweptImages(emptyList()))
    }
  }

  @Test fun aNewDatabaseKeepsRowsWithAFileApartFromPinnedOnes() {
    db().use { c ->
      c.exec(ClipSchema.CREATE)
      c.exec("INSERT INTO clips (at, kind, text, via, pinned, has_file) VALUES (1, 'image', 'content://a/1', 'listener', 0, 1)")
      c.exec("INSERT INTO clips (at, kind, text, via, pinned, has_file) VALUES (2, 'image', 'content://a/2', 'listener', 1, 1)")
      c.exec("INSERT INTO clips (at, kind, text, via, pinned, has_file) VALUES (3, 'image', 'content://a/3', 'listener', 0, 1)")
      assertEquals(listOf(1L), c.sweptImages(listOf("3")))
    }
  }

  @Test fun anUpToDateDatabaseNeedsNoStatements() {
    assertEquals(emptyList<String>(), ClipSchema.upgrade(ClipSchema.VERSION, listOf(1L)))
  }
}
