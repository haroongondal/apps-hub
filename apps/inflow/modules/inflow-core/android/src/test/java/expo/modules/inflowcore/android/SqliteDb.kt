package expo.modules.inflowcore.android

import java.io.Closeable
import java.io.File
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException
import org.junit.Assume.assumeTrue

/**
 * Real SQLite for the SQL tests, with Inflow's schema (InflowSchema.ALL_SCHEMA) already built. SQLCipher is SQLite plus encryption, so the
 * filters behave the same. It uses a JDBC driver when the test classpath has one (the cloud harness, tools/jvmcheck, adds
 * org.xerial:sqlite-jdbc), else the sqlite3 command line (macOS ships one; values are then written as SQL literals), else the test is skipped.
 * Every value comes back as text, or null: an integer 1 as "1".
 */
class SqliteDb private constructor(private val conn: Connection?, private val cli: String?) : Closeable {
  private val script = StringBuilder()

  /** True when a JDBC driver runs the SQL (fast enough for many seeds); false on the command line. */
  val fast: Boolean get() = conn != null

  init {
    InflowSchema.ALL_SCHEMA.forEach { exec(it) }
  }

  fun exec(sql: String, vararg args: Any?) {
    if (conn != null) conn.prepareStatement(sql).use { st -> bind(st, args); st.execute() } else script.append(inline(sql, args)).append(";\n")
  }

  fun rows(sql: String, vararg args: Any?): List<List<String?>> {
    if (conn != null) {
      return conn.prepareStatement(sql).use { st ->
        bind(st, args)
        st.executeQuery().use { rs ->
          val n = rs.metaData.columnCount
          buildList { while (rs.next()) add((1..n).map { rs.getString(it) }) }
        }
      }
    }
    val p = ProcessBuilder(cli, "-bail", "-batch", ":memory:").redirectErrorStream(true).start()
    p.outputStream.use { it.write(".mode quote\n$script${inline(sql, args)};\n".toByteArray()) }
    val out = p.inputStream.bufferedReader().readText()
    check(p.waitFor() == 0) { out }
    return parseQuoted(out)
  }

  /** The number of rows changed by a write, like the store's run(). */
  fun run(sql: String, vararg args: Any?): Int {
    if (conn != null) return conn.prepareStatement(sql).use { st -> bind(st, args); st.executeUpdate() }
    exec(sql, *args)
    return rows("SELECT changes()").single().single()!!.toInt()
  }

  fun ids(sql: String, vararg args: Any?): List<Long> = rows(sql, *args).map { it[0]!!.toLong() }

  override fun close() {
    conn?.close()
  }

  private fun bind(st: java.sql.PreparedStatement, args: Array<out Any?>) {
    args.forEachIndexed { i, a ->
      when (a) {
        null -> st.setNull(i + 1, java.sql.Types.NULL)
        is Long -> st.setLong(i + 1, a)
        is Int -> st.setLong(i + 1, a.toLong())
        else -> st.setString(i + 1, a.toString())
      }
    }
  }

  companion object {
    private val sqlite3 = listOf("/usr/bin/sqlite3", "/opt/homebrew/bin/sqlite3").firstOrNull { File(it).canExecute() }

    fun open(): SqliteDb {
      val conn = try {
        DriverManager.getConnection("jdbc:sqlite::memory:")
      } catch (_: SQLException) {
        null
      }
      assumeTrue("no SQLite: neither a JDBC driver nor sqlite3", conn != null || sqlite3 != null)
      return SqliteDb(conn, if (conn == null) sqlite3 else null)
    }

    /** `sql` with each ? replaced by the literal of its value, in order; a ? inside a quoted string is left alone. */
    fun inline(sql: String, args: Array<out Any?>): String {
      val out = StringBuilder()
      var n = 0
      var quoted = false
      for (c in sql) {
        if (c == '\'') quoted = !quoted
        if (c == '?' && !quoted) {
          check(n < args.size) { "too few arguments for $sql" }
          out.append(literal(args[n++]))
        } else {
          out.append(c)
        }
      }
      check(n == args.size) { "${args.size} arguments for $n parameters in $sql" }
      return out.toString()
    }

    private fun literal(a: Any?): String = when (a) {
      null -> "NULL"
      is Long, is Int -> a.toString()
      else -> "'" + a.toString().replace("'", "''") + "'"
    }

    /** sqlite3's quote mode: one row per line, values as SQL literals separated by commas. */
    fun parseQuoted(out: String): List<List<String?>> {
      val rows = mutableListOf<List<String?>>()
      var row = mutableListOf<String?>()
      val cur = StringBuilder()
      var inStr = false
      var wasStr = false
      var i = 0
      fun endValue() {
        val v = cur.toString()
        row.add(if (!wasStr && v == "NULL") null else v)
        cur.clear()
        wasStr = false
      }
      while (i < out.length) {
        val c = out[i]
        when {
          inStr && c == '\'' && i + 1 < out.length && out[i + 1] == '\'' -> { cur.append('\''); i++ }
          c == '\'' -> { inStr = !inStr; wasStr = true }
          inStr -> cur.append(c)
          c == ',' -> endValue()
          c == '\n' -> { endValue(); rows.add(row); row = mutableListOf() }
          else -> cur.append(c)
        }
        i++
      }
      return rows
    }
  }
}
