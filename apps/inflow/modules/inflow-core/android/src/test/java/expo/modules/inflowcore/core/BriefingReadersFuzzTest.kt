package expo.modules.inflowcore.core

import java.time.LocalDate
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wave 16 fuzz: what Inflow reads from HomeNet, Strongroom, Deputy, Nexus and TunnelWall. Mutated tables (columns lost, renamed,
 * repeated or reordered, rows of the wrong length or with values of the wrong type, far past any cap) never throw; each reader gives
 * at most one line, built in Inflow's own words with at most the first names HomeNet shares, cleaned; and the shield line shows only
 * for exactly one valid row that says Shields is on and the network is untrusted.
 */
class BriefingReadersFuzzTest {
  private val today = LocalDate.parse("2026-11-24")
  private val tables = mapOf(
    BriefingReaders.HOME_URI to LinkTable(listOf("person", "present", "last_seen_at"), listOf(listOf("Ali", 1L, 5L), listOf("سارہ", 1L, 6L), listOf("Omar", 0L, 7L))),
    BriefingReaders.CARDS_URI to LinkTable(
      listOf("kind", "label", "expires_on", "days_left"),
      listOf(listOf("card", "Card", "2026-11-30", 6L), listOf("pass", "Card", "2026-11-30", 6L), listOf("card", "Card", "2026-12-31", 37L)),
    ),
    BriefingReaders.TASKS_URI to LinkTable(listOf("id", "label", "due_at", "state"), listOf(listOf(1L, "Pay", 9L, "waiting_for_ok"), listOf(2L, "Draft", null, "draft"))),
    BriefingReaders.NEXUS_URI to LinkTable(listOf("id", "title", "due_at"), listOf(listOf(1L, "Call the bank", null), listOf(2L, "Pay rent", 5L))),
  )
  // Inflow's own words around counts; the only outside text is a first name from HomeNet, at most 12 characters.
  private val words = Regex("^(\\d+ (cards?|pass(es)?|cards and passes) expires? this month|\\d+ tasks? (is|are) waiting for you|\\d+ things? in Nexus today|\\d+ people are home|.{1,12} is home|.{1,12} and .{1,12} are home|.{1,12}, .{1,12} and .{1,12} are home)$")

  private fun mutate(r: Random, t: LinkTable): LinkTable {
    var columns = t.columns
    var rows = t.rows
    when (r.nextInt(8)) {
      0 -> columns = columns.shuffled(r)
      1 -> columns = columns.mapIndexed { i, c -> if (i == 0) c.uppercase() else c }
      2 -> columns = columns + columns.first()
      3 -> columns = columns.drop(1)
      else -> Unit
    }
    rows = rows.map { row ->
      when (r.nextInt(6)) {
        0 -> row.map { if (r.nextInt(3) == 0) LinkFuzz.value(r) else it }
        1 -> if (r.nextBoolean()) row.dropLast(1) else row + LinkFuzz.value(r)
        2 -> row.map { if (it is String) it + LinkFuzz.TEXT.random(r) + LinkFuzz.text(r, r.nextInt(10)) else it }
        else -> row
      }
    }
    when (r.nextInt(5)) {
      0 -> rows = rows + List(1 + r.nextInt(600)) { rows.randomOrNull(r) ?: emptyList() }
      1 -> rows = emptyList()
      else -> Unit
    }
    return LinkTable(columns, rows)
  }

  @Test
  fun mutatedTablesNeverThrowAndGiveOnlyInflowsOwnCleanLines() {
    var lines = 0
    LinkFuzz.cases(16_801, 600, maxMs = 2_000) { r, _ ->
      val answers = tables.mapValues { (_, t) -> if (r.nextInt(10) == 0) null else mutate(r, t) }
      val got = BriefingReaders.lines({ uri -> if (r.nextInt(40) == 0) throw SecurityException("no") else answers[uri] }, { _, _ -> true }, today)
      assertTrue(got.size <= tables.size)
      assertEquals(got.size, got.map { it.kind }.toSet().size)
      for (line in got) {
        lines++
        assertTrue("line ${line.text}", LinkFuzz.safe(line.text) && words.matches(line.text))
      }
    }
    assertTrue("only $lines lines were made: the fuzz must also reach the good path", lines > 600)
  }

  @Test
  fun theShieldLineShowsOnlyForOneValidRowThatSaysUntrusted() {
    val good = listOf(listOf<Any?>(1L, 1L, 1796183400000L))
    LinkFuzz.cases(16_802, 5000) { r, _ ->
      val columns = when (r.nextInt(6)) {
        0 -> ShieldRead.COLUMNS.shuffled(r)
        1 -> ShieldRead.COLUMNS + "extra"
        2 -> ShieldRead.COLUMNS.drop(1)
        3 -> listOf("on", "on", "since")
        else -> ShieldRead.COLUMNS
      }
      val rows = good.map { row -> row.map { if (r.nextInt(3) == 0) LinkFuzz.value(r) else it } }.let { if (r.nextInt(5) == 0) it + it else it }
      val shown = ShieldRead.untrusted(columns, rows)
      if (!shown) return@cases
      assertTrue(rows.size == 1 && columns.toSet() == ShieldRead.COLUMNS.toSet() && columns.size == 3)
      val v = columns.zip(rows[0]).toMap()
      assertTrue(v["on"] == 1L || v["on"] == 1)
      assertTrue(v["untrusted_now"] == 1L || v["untrusted_now"] == 1)
      assertTrue((v["since"] as Number).toLong() >= 0)
    }
  }
}
