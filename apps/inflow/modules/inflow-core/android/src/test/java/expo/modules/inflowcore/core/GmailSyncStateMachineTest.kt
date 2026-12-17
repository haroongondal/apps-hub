package expo.modules.inflowcore.core

import kotlin.random.Random
import org.junit.Test

/**
 * Seeded state machine of one marked sender's Gmail sync, mirroring GmailSync.syncSender (which needs a live IMAP folder) step
 * for step with the real GmailRetry: the retry pass, the fresh mail in batches of 20 with the cursor moving past failed emails,
 * a new mailbox (UIDVALIDITY), emails expunged, downloads that fail for a while or for good, and the app killed inside any write
 * transaction (rolled back, the in-memory retry list kept only once written).
 *
 * After every sync: the cursor never moves back within one mailbox and never past its newest email; an email is given up only
 * after 1 + MAX_RETRIES failed downloads in that mailbox, and counted once; nothing pending belongs to an old mailbox; and once
 * downloads work again, a few syncs read every email of the mailbox that was not given up or expunged.
 */
class GmailSyncStateMachineTest {
  private class Killed : RuntimeException()

  private class Mailbox(var validity: Long) {
    val emails = sortedMapOf<Long, Boolean>() // uid -> from the marked sender (the IMAP search is a substring match)
    var nextUid = 1L
  }

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(12).joinToString("\n  "))
    val box = Mailbox(r.nextLong(1, 1_000))
    // Stored state (the SQL rows and meta), written only by committed transactions.
    var cursorValidity: Long? = null
    var cursorUid = 0L
    var pending: GmailRetry.Pending? = null
    var unreadable = 0L
    val ingested = HashSet<Pair<Long, Long>>() // (validity, uid)
    // The oracle's own counts.
    val attempts = HashMap<Pair<Long, Long>, Int>()
    val givenUp = HashSet<Pair<Long, Long>>()
    val broken = HashSet<Long>() // uids whose download fails for now
    var failRate = 0
    var killRate = 0

    fun arrive(n: Int) = repeat(n) {
      val uid = box.nextUid++
      box.emails[uid] = r.nextInt(5) != 0
      if (r.nextInt(6) == 0) broken += uid
    }

    fun download(uid: Long): GmailRetry.Outcome {
      if (uid !in box.emails) return GmailRetry.Outcome.DROPPED
      val key = box.validity to uid
      attempts[key] = (attempts[key] ?: 0) + 1
      return if (uid in broken || r.nextInt(100) < failRate) GmailRetry.Outcome.FAILED else GmailRetry.Outcome.READ
    }

    // One write transaction: all or nothing.
    fun tx(block: () -> Unit) {
      if (r.nextInt(100) < killRate) throw Killed()
      block()
    }

    fun commitPending(next: Pair<GmailRetry.Pending, Int>, outcomes: Map<Long, GmailRetry.Outcome>) {
      val before = pending?.takeIf { it.validity == next.first.validity }?.tries.orEmpty()
      var counted = 0
      for (uid in before.keys - next.first.tries.keys) {
        if (outcomes[uid] != GmailRetry.Outcome.FAILED) continue
        val key = next.first.validity to uid
        val n = attempts[key] ?: 0
        if (n < 1 + GmailRetry.MAX_RETRIES) fail("email $uid given up after $n failed downloads")
        if (!givenUp.add(key)) fail("email $uid given up twice")
        counted++
      }
      if (counted != next.second) fail("counted ${next.second} emails given up, the oracle $counted")
      pending = next.first
      unreadable += next.second
    }

    fun sync() {
      val validity = box.validity
      val last = if (cursorValidity == validity) cursorUid else 0L
      val due = GmailRetry.due(pending, validity)
      if (due.isNotEmpty()) {
        val outcomes = LinkedHashMap<Long, GmailRetry.Outcome>()
        val read = ArrayList<Long>()
        for (uid in due) outcomes[uid] = download(uid).also { if (it == GmailRetry.Outcome.READ && box.emails[uid] == true) read += uid }
        tx {
          read.forEach { ingested += validity to it }
          commitPending(GmailRetry.next(pending, validity, retried = outcomes), outcomes)
        }
      }
      val fresh = box.emails.keys.filter { it > last }
      if (fresh.isEmpty()) {
        if (cursorValidity != validity) tx {
          cursorValidity = validity
          cursorUid = last
          commitPending(GmailRetry.next(pending, validity), emptyMap())
        }
        return
      }
      for (batch in fresh.chunked(20)) {
        val results = batch.map { it to download(it) }
        val failed = results.filter { it.second == GmailRetry.Outcome.FAILED }.map { it.first }
        tx {
          results.filter { it.second == GmailRetry.Outcome.READ && box.emails[it.first] == true }.forEach { ingested += validity to it.first }
          if (cursorValidity == validity && batch.last() < cursorUid) fail("the cursor moved back from $cursorUid to ${batch.last()}")
          cursorValidity = validity
          cursorUid = batch.last()
          commitPending(GmailRetry.next(pending, validity, failed = failed), emptyMap())
        }
      }
    }

    arrive(r.nextInt(0, 50))
    repeat(120) {
      when (r.nextInt(10)) {
        0, 1 -> arrive(r.nextInt(1, 45))
        2 -> box.emails.keys.toList().randomOrNull(r)?.let { box.emails.remove(it); trace += "expunge $it" }
        3 -> if (r.nextInt(6) == 0) { // a new mailbox: Gmail renumbers everything
          box.validity++
          val n = box.emails.size
          box.emails.clear()
          box.nextUid = 1
          broken.clear()
          arrive(n)
          trace += "new mailbox ${box.validity} with $n emails"
        }
        4 -> { failRate = listOf(0, 0, 20, 60, 100)[r.nextInt(5)]; killRate = listOf(0, 0, 10, 30)[r.nextInt(4)]; trace += "fail $failRate kill $killRate" }
        5 -> broken.toList().randomOrNull(r)?.let { broken.remove(it) }
        else -> {
          try {
            sync()
            trace += "sync: cursor $cursorValidity/$cursorUid pending ${pending?.tries} unreadable $unreadable"
          } catch (_: Killed) {
            trace += "killed: cursor $cursorValidity/$cursorUid pending ${pending?.tries}"
          }
          if (cursorValidity == box.validity && cursorUid >= box.nextUid) fail("the cursor $cursorUid is past the newest email")
          if (pending != null && pending!!.tries.isNotEmpty() && pending!!.validity != cursorValidity) fail("UIDs pending for an old mailbox: $pending")
          if (unreadable != givenUp.size.toLong()) fail("unreadable $unreadable, given up ${givenUp.size}")
        }
      }
    }
    // Downloads work again: a few syncs read everything that was not given up.
    failRate = 0
    killRate = 0
    broken.clear()
    repeat(1 + GmailRetry.MAX_RETRIES + 1) { sync() }
    for ((uid, marked) in box.emails) {
      if (!marked) continue
      val key = box.validity to uid
      if (key !in ingested && key !in givenUp) fail("email $uid of mailbox ${box.validity} was never read nor given up")
    }
    if (pending?.tries.orEmpty().isNotEmpty()) fail("still pending after downloads worked: $pending")
  }

  @Test fun everyEmailIsReadOrGivenUpOnceAndTheCursorNeverMovesBack() {
    for (seed in 1..800) play(seed)
  }
}
