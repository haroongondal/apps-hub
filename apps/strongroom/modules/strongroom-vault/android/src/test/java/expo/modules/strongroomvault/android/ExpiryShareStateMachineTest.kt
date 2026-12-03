package expo.modules.strongroomvault.android

import expo.modules.strongroomvault.core.ExpiryLink
import expo.modules.strongroomvault.core.ExpiryShareLock
import expo.modules.strongroomvault.core.Entry
import expo.modules.strongroomvault.core.ExpiryIndex
import expo.modules.strongroomvault.core.PassFormat
import java.io.File
import java.time.LocalDate
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded state machine over the expiry share with its threads interleaved. ExpiryShare needs a Context, so each operation is cut into
 * the same atomic steps its code runs (ExpiryShareWiringTest pins them) and the locked steps call the real ExpiryShareLock.writeIfStillOn
 * and readIf; the index is built, encoded and decoded by ExpiryIndex and served through ExpiryLink.answer (what ExpiryLinkProvider
 * answers).
 *
 * Threads: the owner's switch (on or off, names or not: commit the prefs, then refresh or delete), a refresh after an unlock, a save,
 * a delete or a sync pull (check the switch, then build and write under the lock, reading the vault and the names there), and a sibling's
 * query (check the switch, then read under the lock). The vault locks and unlocks between steps.
 *
 * Invariants after every step: once a switch-off has finished, no index exists until the switch is on again, whatever was in flight; a query
 * that began with the switch off gets nothing; once a names-off has finished, every label is "Card" or "Pass"; a row never carries a
 * number, code, holder or note; the health row is served whatever the switch says; when nothing is in flight and the vault
 * is unlocked, the index is exactly what the vault and the switches say (or absent after a failed write).
 */
class ExpiryShareStateMachineTest {
  private companion object {
    const val SEEDS = 500
    const val STEPS = 200
    val TODAY: LocalDate = LocalDate.of(2026, 12, 3)
    const val SECRET = "SECRET"
  }

  private class World(val r: Random) {
    var on = false
    var names = false
    var file: ByteArray? = null
    var unlocked = true
    val entries = LinkedHashMap<String, Entry>()
    var nextId = 0
    var offDone = false
    var namesOffDone = false
    /** Ghost: how many switch changes have committed; only the latest one's finish says the switches are in force. */
    var commits = 0
    val threads = mutableListOf<ArrayDeque<() -> Unit>>()
    val reads = mutableListOf<List<List<Any?>>>()
  }

  private fun card(r: Random, id: Int): Entry.Card = Entry.Card(
    name = listOf("Visa $id", "  Bank card $id  ", "💳".repeat(31) + id, "", "x".repeat(70))[r.nextInt(5)],
    holder = "${SECRET}holder$id", number = "${SECRET}4111$id", expMonth = listOf(null, 1, 2, 12, 13, 0)[r.nextInt(6)],
    expYear = listOf(null, 27, 2028, 1999, 3001, 99)[r.nextInt(6)], cvc = "${SECRET}cvc$id", note = "${SECRET}note$id", updatedAt = 0L,
  )

  private fun pass(r: Random, id: Int): Entry.Pass = Entry.Pass(
    name = "Gym $id", code = "${SECRET}code$id", format = PassFormat.QR, note = "${SECRET}pnote$id", updatedAt = 0L,
    expiresOn = if (r.nextBoolean()) TODAY.plusDays(r.nextLong(-30, 400)) else null,
  )

  /** ExpiryShare.refresh: the switch check, then the locked write that reads the vault and the names switch. */
  private fun refresh(w: World, steps: ArrayDeque<() -> Unit> = ArrayDeque(), after: () -> Unit = {}): ArrayDeque<() -> Unit> {
    steps.addFirst {
      if (w.on) steps.addFirst {
        ExpiryShareLock.writeIfStillOn({ w.on }, {
          if (!w.unlocked) error("vault locked")
          w.file = ExpiryIndex.encode(ExpiryIndex.build(w.entries, w.names))
        }) { w.file = null }
        after()
      }
      if (!w.on) steps.addFirst { delete(w); after() }
    }
    return steps
  }

  private fun delete(w: World) {
    w.file = null
  }

  /** ExpiryShare.set: commit both switches, then refresh or delete. */
  private fun set(w: World, on: Boolean, names: Boolean): ArrayDeque<() -> Unit> {
    val steps = ArrayDeque<() -> Unit>()
    var mine = 0
    steps += {
      w.on = on
      w.names = names
      mine = ++w.commits
      if (on) w.offDone = false
      if (names) w.namesOffDone = false
      if (on) {
        refresh(w, steps) { if (mine == w.commits && !w.names) w.namesOffDone = true }
      } else {
        steps.addFirst {
          delete(w)
          if (mine == w.commits) {
            w.offDone = true
            if (!w.names) w.namesOffDone = true
          }
        }
      }
    }
    return steps
  }

  /** A sibling's query through ExpiryLinkProvider: ExpiryShare.read checks the switch, then reads the file under the lock. */
  private fun query(w: World): ArrayDeque<() -> Unit> {
    val steps = ArrayDeque<() -> Unit>()
    steps += {
      val enabled = w.on
      steps.addFirst {
        val answer = ExpiryLink.answer(listOf("expiry"), { null }, { ExpiryShareLock.readIf(enabled) { ExpiryIndex.decode(w.file) } }, TODAY)
        assertEquals(ExpiryLink.ROW_COLUMNS.toList(), answer.columns.toList())
        if (!enabled && answer.rows.isNotEmpty()) fail("a query that began with the switch off got ${answer.rows.size} rows")
        w.reads += answer.rows
        checkRows(w, answer.rows)
      }
    }
    return steps
  }

  private fun checkRows(w: World, rows: List<List<Any?>>) {
    for (row in rows) {
      val text = row.joinToString("|")
      if (text.contains(SECRET)) fail("a row carries a secret field: $text")
      val label = row[1] as String
      if (label.length > ExpiryIndex.MAX_LABEL) fail("a label of ${label.length} characters")
      if (label.isNotEmpty() && Character.isHighSurrogate(label.last())) fail("a label ends on half a character")
      if (row[0] !in setOf(ExpiryIndex.CARD, ExpiryIndex.PASS)) fail("kind ${row[0]}")
      val date = LocalDate.parse(row[2] as String)
      if (row[0] == ExpiryIndex.CARD && date != date.withDayOfMonth(date.lengthOfMonth())) fail("a card date that is not a month end: $date")
      assertEquals(TODAY.until(date, java.time.temporal.ChronoUnit.DAYS), row[3])
    }
  }

  private fun checkWorld(w: World) {
    if (w.offDone && w.file != null) fail("the index came back after the switch went off")
    if (w.namesOffDone) {
      for (item in ExpiryIndex.decode(w.file)) if (item.label != "Card" && item.label != "Pass") fail("a name (${item.label}) after Show names went off")
    }
    for (item in ExpiryIndex.decode(w.file)) if (item.label.contains(SECRET)) fail("the index holds a secret field")
    val health = ExpiryLink.answer(listOf("health"), { 42L }, { error("health must not read the expiry index") }, TODAY)
    assertEquals(listOf(listOf<Any?>("strongroom", null, null, "none", 42L)), health.rows)
    if (w.threads.isEmpty() && w.unlocked && w.file != null) {
      assertEquals("the index matches the vault and the switches", ExpiryIndex.build(w.entries, w.names), ExpiryIndex.decode(w.file))
    }
  }

  private fun runSeed(seed: Int) {
    val r = Random(seed)
    val w = World(r)
    val trace = mutableListOf<String>()
    repeat(r.nextInt(5)) { w.entries["e${w.nextId}"] = if (r.nextBoolean()) card(r, w.nextId++) else pass(r, w.nextId++) }
    for (i in 0 until STEPS) {
      try {
        val move = r.nextInt(14)
        when {
          move < 5 && w.threads.isNotEmpty() -> {
            val t = w.threads[r.nextInt(w.threads.size)]
            t.removeFirst().invoke()
            if (t.isEmpty()) w.threads.remove(t)
            trace += "step a thread (${w.threads.size} in flight)"
          }
          move < 7 -> {
            val on = r.nextInt(3) != 0
            val names = r.nextBoolean()
            w.threads += set(w, on, names)
            trace += "switch on=$on names=$names"
          }
          move == 7 && w.unlocked -> {
            val id = w.nextId++
            w.entries["e$id"] = if (r.nextBoolean()) card(r, id) else pass(r, id)
            w.threads += refresh(w)
            trace += "save e$id"
          }
          move == 8 && w.unlocked && w.entries.isNotEmpty() -> {
            val id = w.entries.keys.elementAt(r.nextInt(w.entries.size))
            w.entries.remove(id)
            w.threads += refresh(w)
            trace += "delete $id"
          }
          move == 9 -> {
            w.unlocked = !w.unlocked
            if (w.unlocked) w.threads += refresh(w)
            trace += if (w.unlocked) "unlock" else "lock"
          }
          move == 10 && w.unlocked -> {
            // A sync pull that changed entries rebuilds the index (VaultHolder.syncNow).
            w.entries.keys.firstOrNull()?.let { w.entries[it] = card(r, w.nextId++) }
            w.threads += refresh(w)
            trace += "sync pull"
          }
          else -> {
            w.threads += query(w)
            trace += "query"
          }
        }
        checkWorld(w)
      } catch (e: AssertionError) {
        throw AssertionError("seed $seed step $i: ${e.message}\n" + trace.takeLast(15).joinToString("\n"), e)
      }
    }
    // Drain: every thread finishes, and the end state still holds.
    try {
      while (w.threads.isNotEmpty()) {
        val t = w.threads.first()
        t.removeFirst().invoke()
        if (t.isEmpty()) w.threads.remove(t)
        trace += "drain a thread"
        checkWorld(w)
      }
    } catch (e: AssertionError) {
      throw AssertionError("seed $seed drain: ${e.message}\n" + trace.takeLast(15).joinToString("\n"), e)
    }
  }

  @Test fun theExpiryShareKeepsItsRulesAcrossInterleavedThreads() {
    for (seed in 0 until SEEDS) runSeed(seed)
  }
}

/** ExpiryShare (needs a Context) runs its steps in the order the state machine models. */
class ExpiryShareWiringTest {
  private val share = File("src/main/java/expo/modules/strongroomvault/android/ExpiryShare.kt").readText()

  private fun body(from: String, to: String) = share.substringAfter(from).substringBefore(to).lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("//") }

  @Test fun theSwitchCommitsFirstThenRefreshesOrDeletes() {
    assertEquals(
      listOf(
        "VaultHolder.prefs(context).edit().putBoolean(ON, on).putBoolean(NAMES, names).commit()",
        "if (on) refresh(context, entries) else delete(context)",
        "}",
      ),
      body("fun set(context: Context, on: Boolean, names: Boolean, entries: () -> Map<String, Entry>) {", "fun refresh"),
    )
  }

  @Test fun aRefreshChecksTheSwitchThenBuildsAndWritesUnderTheLockReadingNamesThere() {
    val code = body("fun refresh(context: Context, entries: () -> Map<String, Entry>) {", "internal fun writeIfStillOn")
    assertEquals("if (!enabled(context)) return delete(context)", code[0])
    assertEquals(
      "writeIfStillOn({ enabled(context) }, { with(VaultHolder) { f.write(DeviceKey.seal(ExpiryIndex.encode(ExpiryIndex.build(entries(), names(context))))) } }) {",
      code[2],
    )
    assertEquals("f.delete() // a stale index could still list a removed card; empty until the next unlock or change", code[3])
    assertTrue(share.contains("internal fun writeIfStillOn(stillOn: () -> Boolean, write: () -> Unit, discard: () -> Unit) = ExpiryShareLock.writeIfStillOn(stillOn, write, discard)"))
    assertTrue(share.contains("fun delete(context: Context) = ExpiryShareLock.locked { VaultHolder.file(context, FILE).delete() }"))
  }

  @Test fun aReadChecksTheSwitchThenReadsUnderTheLock() {
    assertTrue(share.contains("fun read(context: Context): List<ExpiryItem> = readIf(enabled(context)) {"))
    assertTrue(share.contains("val sealed = ExpiryShareLock.locked { with(VaultHolder) { file(context, FILE).readOrNull() } } ?: return@readIf emptyList()"))
    assertTrue(share.contains("internal fun readIf(enabled: Boolean, load: () -> List<ExpiryItem>): List<ExpiryItem> = ExpiryShareLock.readIf(enabled, load)"))
    // The file is touched in three places only: the refresh (whose write and discard run in the lock), the delete and the read.
    assertEquals(3, Regex("""file\(context, FILE\)""").findAll(share).count())
  }
}
