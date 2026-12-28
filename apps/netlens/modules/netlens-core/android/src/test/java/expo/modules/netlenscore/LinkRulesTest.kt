package expo.modules.netlenscore

import expo.modules.netlenscore.LinkRules.Hop
import expo.modules.netlenscore.LinkRules.Problem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LinkRulesTest {
  private fun ok(port: Int, ms: Long) = TcpProbeResult(ProbeOutcome.OPEN, ms, port)
  private fun lost(port: Int) = TcpProbeResult(ProbeOutcome.TIMEOUT, null, port)
  private fun sample(router: Hop?, internet: Hop, at: Long = 0L) = LinkRules.Sample(at, router, internet, -50, 6)
  private val good = Hop(5, 0)
  private val dead = Hop(null, 100)
  private val on = LinkRules.State(gatewayIp = "192.168.1.1")

  @Test fun aResetCountsAsAnAnswerAndASilentPortIsNotLoss() {
    val reset = TcpProbeResult(ProbeOutcome.REFUSED, 7, 53)
    assertEquals(Hop(6, 0), LinkRules.hop(listOf(ok(80, 5), reset, lost(443), lost(443))))
    assertEquals(Hop(5, 50), LinkRules.hop(listOf(ok(80, 5), lost(80))))
    assertEquals(dead, LinkRules.hop(listOf(lost(80), lost(53))))
  }

  @Test fun oneDeadServerIsNotAnOutage() {
    assertEquals(Hop(40, 0), LinkRules.best(dead, Hop(40, 0)))
    assertEquals(Hop(20, 0), LinkRules.best(Hop(40, 0), Hop(20, 0)))
  }

  @Test fun problemsAreNamedByTheFirstLinkThatFails() {
    assertEquals(Problem.NONE, LinkRules.problem(sample(good, good)))
    assertEquals(Problem.NONE, LinkRules.problem(sample(Hop(5, 7), Hop(40, 7))))
    assertEquals(Problem.WIFI, LinkRules.problem(sample(Hop(5, 90), dead)))
    assertEquals(Problem.INTERNET, LinkRules.problem(sample(good, Hop(40, 20))))
    assertEquals(Problem.DOWN, LinkRules.problem(sample(good, dead)))
  }

  @Test fun nothingAnsweringNeverAlertsBecauseAndroidMayBeBlockingHomeNet() {
    assertEquals(Problem.NONE, LinkRules.problem(sample(null, dead)))
  }

  @Test fun oneAlertPerBadSpellAndAtMostOneAnHour() {
    val hour = LinkRules.ALERT_GAP_MS
    val (a, first) = LinkRules.after(on, sample(good, dead, hour))
    assertEquals(Problem.DOWN, first)
    val (b, again) = LinkRules.after(a, sample(good, dead, hour * 3))
    assertNull(again)
    val (c, _) = LinkRules.after(b, sample(good, good, hour * 3 + 1))
    assertEquals(Problem.DOWN, LinkRules.after(c, sample(good, dead, hour * 3 + 2)).second)
    val (soon, _) = LinkRules.after(a, sample(good, good, hour + 1))
    assertNull(LinkRules.after(soon, sample(good, dead, hour + 2)).second)
  }

  @Test fun historyIsCappedAndNothingIsSavedWhenOff() {
    var s = on
    repeat(LinkRules.KEEP + 5) { s = LinkRules.after(s, sample(good, good, it.toLong())).first }
    assertEquals(LinkRules.KEEP, s.samples.size)
    assertEquals(5L, s.samples.first().at)
    assertEquals(0, LinkRules.after(LinkRules.State(), sample(good, good)).first.samples.size)
  }

  @Test fun channelsAndSignal() {
    assertEquals(1, LinkRules.channel(2412))
    assertEquals(6, LinkRules.channel(2437))
    assertEquals(149, LinkRules.channel(5745))
    assertEquals(1, LinkRules.channel(5955))
    assertNull(LinkRules.channel(-1))
    assertNull(LinkRules.signal(-127))
    assertEquals(-44, LinkRules.signal(-44))
  }
}
