package expo.modules.inflowcore.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Seeded state machine of the 30-minute AI run and Autopilot's fast run (AiRun): items arrive, runs start, the clock crosses
 * midnight, the owner changes the daily limit, and the model answers in full, in part, with an id twice or one it was never
 * sent, refuses (BAD_REQUEST), fails (SERVER, TIMEOUT) or is not ready (hub missing, not allowed, no key); the app is killed
 * inside the save transaction, which rolls back.
 *
 * After every run: no request goes out once today's spend reached the limit; no item is sent twice in one run; an item leaves
 * the queue only saved (once, from a reply to a batch that held it) or on its second failure, in two different runs; a run in
 * which every request was refused, or that stopped on an error, removes nothing it did not save; and a well-behaved model
 * with no limit empties the queue in one run.
 */
class AiRunStateMachineTest {
  private val zone = ZoneId.of("Asia/Karachi")
  private val idPattern = Regex("\"id\":(\\d+)")

  private class Killed : RuntimeException("killed")

  private class Store(val fail: (String) -> Nothing) : AiStore {
    var since: Long? = 0L
    val queue = sortedMapOf<Long, Int>() // item -> tries
    val inputs = HashMap<Long, AiInput>()
    val fast = HashSet<Long>()
    val saved = HashMap<Long, Int>()
    val failures = HashMap<Long, MutableList<Int>>() // item -> runs in which failed() named it
    val removedByFailure = HashSet<Long>()
    val spend = HashMap<String, Double>()
    var run = 0
    var failedThisRun = HashSet<Long>()

    override fun enabledSince() = since
    override fun queued(limit: Int, fastOnly: Boolean) = queue.keys.filter { !fastOnly || it in fast }.take(limit).map { inputs.getValue(it) }
    override fun save(results: List<AiResult>, now: Long) {
      for (r in results) {
        if (r.itemId !in queue) fail("item ${r.itemId} saved while not queued")
        saved[r.itemId] = (saved[r.itemId] ?: 0) + 1
        queue.remove(r.itemId)
      }
    }
    override fun failed(itemIds: List<Long>) {
      for (id in itemIds) {
        if (!failedThisRun.add(id)) fail("item $id failed twice in one run")
        failures.getOrPut(id) { mutableListOf() } += run
        val tries = queue[id] ?: continue
        if (tries == 0) queue[id] = 1 else { queue.remove(id); removedByFailure += id }
      }
    }
    override fun hold(itemId: Long, money: AiMoney) = false
    override fun spentToday(day: String) = spend[day] ?: 0.0
    override fun addSpend(day: String, usd: Double) { spend[day] = (spend[day] ?: 0.0) + usd }

    fun snapshot() = listOf(HashMap(queue), HashMap(saved), HashMap(failures.mapValues { it.value.toMutableList() }), HashSet(removedByFailure), HashSet(failedThisRun))
    @Suppress("UNCHECKED_CAST")
    fun restore(s: List<Any>) {
      queue.clear(); queue.putAll(s[0] as Map<Long, Int>)
      saved.clear(); saved.putAll(s[1] as Map<Long, Int>)
      failures.clear(); failures.putAll(s[2] as Map<Long, MutableList<Int>>)
      removedByFailure.clear(); removedByFailure.addAll(s[3] as Set<Long>)
      failedThisRun.clear(); failedThisRun.addAll(s[4] as Set<Long>)
    }
  }

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(14).joinToString("\n  "))
    val store = Store(::fail)
    var now = Instant.parse("2026-11-14T17:00:00Z").toEpochMilli() + r.nextLong(0, 6 * 3_600_000L)
    var cap: Double? = listOf(null, 0.001, 0.003, 0.01)[r.nextInt(4)]
    var nextId = 1L
    var mode = 0 // 0 good, 1 messy, 2 refuses everything, 3 mixed errors
    var killAt = -1

    fun day() = LocalDate.ofInstant(Instant.ofEpochMilli(now), zone).toString()

    fun arrive(n: Int) = repeat(n) {
      val id = nextId++
      val text = "x".repeat(r.nextInt(1, 2_600))
      store.inputs[id] = AiInput(id, "Messages", "Bank", null, text, now)
      store.queue[id] = 0
      if (r.nextInt(3) == 0) store.fast += id
    }

    arrive(r.nextInt(1, 30))
    repeat(60) {
      when (r.nextInt(8)) {
        0, 1 -> arrive(r.nextInt(1, 40))
        2 -> now += r.nextLong(60_000, 8 * 3_600_000L)
        3 -> { cap = listOf(null, 0.001, 0.003, 0.01, 0.0)[r.nextInt(5)]; trace += "cap $cap" }
        else -> {
          store.run++
          store.failedThisRun = HashSet()
          mode = r.nextInt(4)
          killAt = if (r.nextInt(5) == 0) r.nextInt(4) else -1
          val fastOnly = r.nextInt(4) == 0
          val sentThisRun = HashSet<Long>()
          var answered = 0
          var calls = 0
          val queuedBefore = HashMap(store.queue)
          val savedBefore = HashMap(store.saved)
          val provider = object : TextAi {
            override fun complete(system: String, user: String, maxTokens: Int): AiReply {
              calls++
              val ids = idPattern.findAll(user).map { it.groupValues[1].toLong() }.toList()
              val c = cap
              if (c != null && store.spentToday(day()) >= c) fail("a request went out with ${store.spentToday(day())} spent of $c today")
              for (id in ids) if (!sentThisRun.add(id)) fail("item $id sent twice in one run")
              now += r.nextLong(500, 90_000)
              val outcome = when (mode) {
                2 -> 2
                3 -> r.nextInt(4)
                else -> 0
              }
              when (outcome) {
                1 -> { throw AiError(listOf(AiError.Kind.SERVER, AiError.Kind.TIMEOUT, AiError.Kind.NO_KEY, AiError.Kind.HUB_MISSING)[r.nextInt(4)], "down") }
                2 -> throw AiError(AiError.Kind.BAD_REQUEST, "refused")
              }
              answered++
              val chosen = ids.filter { mode == 0 || r.nextInt(4) != 0 }
              val entries = chosen.flatMap { id ->
                val e = """{"id":$id,"kind":"message","summary":"Note $id.","importance":"normal","money":null,"todos":[],"tags":[]}"""
                if (mode == 1 && r.nextInt(10) == 0) listOf(e, e) else listOf(e)
              } + (if (mode == 1 && r.nextInt(5) == 0) listOf("""{"id":${nextId + 1000},"kind":"message","summary":"Ghost.","importance":"low","money":null,"todos":[],"tags":[]}""") else emptyList())
              return AiReply("""{"items":[${entries.joinToString(",")}]}""", Usage(r.nextLong(500, 6_000), 0, r.nextLong(50, 900)), model = "openai/gpt-oss-20b")
            }
          }
          var saves = 0
          val atomic: ((() -> Unit) -> Unit) = { block ->
            val snap = store.snapshot()
            if (saves++ == killAt) {
              try { block() } finally { store.restore(snap) }
              throw Killed()
            }
            block()
          }
          val run = AiRun(store, Ledger(MemoryLedgerStore(), { null }), { provider }, { cap }, { emptyList() }, { Channel.SMS }, { now }, zone, atomic = atomic, fastOnly = fastOnly)
          val result = try { run.run() } catch (_: Killed) { null }
          trace += "run ${store.run} mode $mode fast $fastOnly kill $killAt: $result calls $calls queue ${store.queue.size}"

          for ((id, n) in store.saved) if (n > 1) fail("item $id saved $n times")
          for (id in store.removedByFailure) {
            val runs = store.failures[id].orEmpty()
            if (runs.toSet().size < 2) fail("item $id dropped after failing in runs $runs")
          }
          for (id in queuedBefore.keys) {
            val gone = id !in store.queue
            val newlySaved = (store.saved[id] ?: 0) > (savedBefore[id] ?: 0)
            if (gone && !newlySaved && id !in sentThisRun) fail("item $id left the queue without being sent")
            if (gone && !newlySaved && answered == 0) fail("item $id dropped by a run in which no request was answered")
          }
          if (mode == 0 && cap == null && killAt < 0 && result != null) {
            val left = store.queue.keys.filter { !fastOnly || it in store.fast }
            if (left.isNotEmpty()) fail("a well-behaved model with no limit left $left queued")
          }
          if (result?.stoppedByCap == true && (cap == null || store.spentToday(day()) < cap!!)) fail("stopped by a limit that was not reached")
        }
      }
    }
  }

  @Test fun theRunNeverPassesTheLimitNeverSendsTwiceAndDropsOnlyAfterTwoFailures() {
    for (seed in 1..600) play(seed)
  }

  // AI never turned on (no aiSince): a run sends nothing, even with rows queued (an old queue, or a store that does not filter by it).
  @Test fun aRunWithAiNeverOnSendsNothing() {
    val store = Store { throw AssertionError(it) }
    store.since = null
    store.inputs[1L] = AiInput(1L, "Messages", "Ali", null, "hello", 0L)
    store.queue[1L] = 0
    var calls = 0
    val provider = object : TextAi {
      override fun complete(system: String, user: String, maxTokens: Int): AiReply { calls++; throw AiError(AiError.Kind.SERVER, "down") }
    }
    val r = AiRun(store, Ledger(MemoryLedgerStore(), { null }), { provider }, { null }, { emptyList() }, { Channel.SMS }, { 0L }, zone).run()
    assertEquals(0, calls)
    assertEquals(AiRunResult(0, 0, false, null), r)
    assertEquals(mapOf(1L to 0), store.queue.toMap())
  }
}
