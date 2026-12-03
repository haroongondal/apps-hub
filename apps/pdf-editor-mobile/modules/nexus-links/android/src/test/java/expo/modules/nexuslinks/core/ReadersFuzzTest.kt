package expo.modules.nexuslinks.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wave 16 fuzz: Nexus's reader of Inflow, Deputy and Clipboard rows. Mutated cursor rows never throw; a kept row has exactly the
 * share's columns with values of their types and ranges; an item read keeps at most maxRows; a strict read (snapshot or id list)
 * fails whole on any bad row or too many rows, so a malformed answer can never delete a kept item (ruling R11).
 */
class ReadersFuzzTest {
  private val samples: Map<String, List<Any?>> = mapOf(
    "inflow.ask_items" to listOf(5L, "sms", "Ali", "Dinner at 8?", 1796000000000L),
    "inflow.ask_ids" to listOf(5L),
    "inflow.debits" to listOf(501L, 245000L, 1796022000000L, "IMTIAZ SUPER MARKET", "HBL ****9012"),
    "deputy.runs" to listOf(26L, "Order groceries from the usual shop", "done", 1796173440000L),
    "clipboard.pinned" to listOf(1L, "Gate code for the building is on the fridge door", 1795752000000L, "com.whatsapp"),
  )
  private val safe = -Readers.MAX_SAFE_LONG..Readers.MAX_SAFE_LONG

  private fun checkRow(spec: Readers.Spec, row: Map<String, Any?>) {
    assertEquals(spec.columns.map { it.first }, row.keys.toList())
    for ((name, type) in spec.columns) {
      val v = row[name]
      if (v == null) { assertTrue("$name is null", type.nullable); continue }
      when (type) {
        Readers.Type.LONG, Readers.Type.LONG_N -> assertTrue(v is Long && v in safe)
        Readers.Type.INT, Readers.Type.INT_N -> assertTrue(v is Long && v in -2147483647L..2147483647L)
        Readers.Type.DOUBLE, Readers.Type.DOUBLE_N -> assertTrue(v is Double && v.isFinite())
        Readers.Type.STRING, Readers.Type.STRING_N -> assertTrue(v is String && v.length <= Readers.MAX_TEXT)
      }
    }
    assertTrue((row["id"] as Long) > 0)
  }

  @Test
  fun mutatedRowsNeverThrowAndOnlyWellTypedRowsAreKept() {
    var kept = 0
    LinkFuzz.cases(17_001, 3000) { r, _ ->
      val id = Readers.SPECS.keys.random(r)
      val spec = Readers.SPECS.getValue(id)
      val good = samples.getValue(id)
      val raw = List(r.nextInt(4)) { good.mapIndexed { i, v -> if (i == 0 && v is Long) v + it else v } }.map { row ->
        when (r.nextInt(5)) {
          0 -> row.map { if (r.nextInt(3) == 0) LinkFuzz.value(r) else it }
          1 -> if (r.nextBoolean()) row.dropLast(1) else row + LinkFuzz.value(r)
          2 -> row.map { if (it is String) it + LinkFuzz.TEXT.random(r) else it }
          else -> row
        }
      }.let { if (r.nextInt(6) == 0) it + List(spec.maxRows) { good } else it }
      val got = Readers.rows(spec, raw)
      if (got == null) {
        assertTrue("only a strict read fails whole", spec.strict)
        return@cases
      }
      assertTrue(got.size <= spec.maxRows)
      if (spec.strict) assertEquals("a strict read keeps every row or none", raw.size, got.size)
      got.forEach { checkRow(spec, it); kept++ }
    }
    assertTrue("only $kept rows were kept: the fuzz must also reach the good path", kept > 2000)
  }

  @Test
  fun aPlanIsOnlyEverAUriOfTheSharesPathAndAWholeNumber() {
    val odd = listOf(null, 0.0, 1.0, -1.0, 1.5, Double.NaN, Double.POSITIVE_INFINITY, 9007199254740991.0, 9007199254740992.0, 1e300, -0.0)
    LinkFuzz.cases(17_002, 2000) { r, _ ->
      val id = if (r.nextInt(10) == 0) LinkFuzz.TEXT.random(r) else Readers.SPECS.keys.random(r)
      val plan = Readers.plan(id, odd.random(r)) ?: return@cases
      assertTrue(plan.uri, Regex("^content://[a-z.]+/[a-z_]+(/\\d{1,16})?$").matches(plan.uri))
      if (!plan.spec.paged) assertEquals("content://${plan.spec.authority}/${plan.spec.path}", plan.uri)
    }
  }
}
