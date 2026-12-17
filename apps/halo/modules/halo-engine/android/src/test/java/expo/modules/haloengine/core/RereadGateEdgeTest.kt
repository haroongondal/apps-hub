package expo.modules.haloengine.core

import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random

/** Wave 7: the CHANGED ping's re-read limits under long random bursts, the way Links wires RereadSlot. */
class RereadGateEdgeTest {
  private class Sim(seed: Long) {
    val r = Random(seed)
    var now = 1_000L // elapsedRealtime just after boot
    var postedAt: Long? = null
    val reads = ArrayList<Long>()
    val gate = RereadGate()
    val slot = RereadSlot(gate, { postedAt = now + it }, { postedAt = null }, { now })

    fun advance(ms: Long) {
      val end = now + ms
      while (true) {
        val at = postedAt ?: break
        if (at > end) break
        now = at
        postedAt = null
        gate.onRead(now)
        reads += now
      }
      now = end
    }
  }

  @Test fun pingsOpensAndStaleChecksNeverReadTwiceInAMinuteAndAPingIsAlwaysServed() {
    for (seed in 1L..40L) {
      val s = Sim(seed)
      repeat(2_000) {
        val firstUnserved = s.now
        when (s.r.nextInt(10)) {
          in 0..5 -> s.slot.ping()
          6, 7 -> s.slot.opened()
          8 -> s.slot.stale()
          else -> s.slot.cancel()
        }
        val wasCancel = s.postedAt == null
        s.advance(s.r.nextInt(20_000).toLong())
        if (!wasCancel && s.r.nextInt(50) == 0) {
          s.advance(RereadGate.MIN_GAP_MS + RereadGate.SETTLE_MS)
          assertTrue("seed $seed: a request from $firstUnserved was served", s.reads.last() >= firstUnserved)
        }
      }
      s.reads.zipWithNext().forEach { (a, b) -> assertTrue("seed $seed: reads at $a and $b", b - a >= RereadGate.MIN_GAP_MS) }
      assertTrue("seed $seed read ${s.reads.size} times", s.reads.size > 10)
    }
  }

  @Test fun aPingAlwaysWaitsTheSettleTimeEvenLongAfterTheLastRead() {
    val s = Sim(1)
    s.slot.opened()
    s.advance(0)
    s.advance(10 * 60_000L)
    val pingAt = s.now
    s.slot.ping()
    s.advance(RereadGate.SETTLE_MS - 1)
    assertTrue(s.reads.size == 1)
    s.advance(1)
    assertTrue(s.reads.last() == pingAt + RereadGate.SETTLE_MS)
  }
}
