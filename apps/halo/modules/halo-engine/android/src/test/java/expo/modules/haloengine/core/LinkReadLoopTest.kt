package expo.modules.haloengine.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LinkReadLoopTest {
  private val briefingRow: RawRow = mapOf("line_id" to 1L, "kind" to "bill", "text" to "Electricity bill due today", "at" to null, "personal" to 0L)
  private val shieldRow: RawRow = mapOf("on" to 1L, "untrusted_now" to 1L, "since" to 1_000L)

  private class Rig(var links: SettingsLinks, rows: Map<ReadShare, List<RawRow>>) {
    var now = 0L
    val background = ArrayDeque<() -> Unit>()
    val main = ArrayDeque<() -> Unit>()
    var posted: Long? = null
    val loop = LinkReadLoop(
      links = { links },
      query = { rows[it] ?: emptyList() },
      background = { background.add(it) },
      main = { main.add(it) },
      postDelayed = { posted = now + it },
      remove = { posted = null },
      clock = { now },
      landed = {},
      cleared = {},
    )

    fun readLanded() {
      loop.read()
      background.removeFirst()()
      main.removeFirst()()
    }
  }

  @Test fun aReadInFlightWhenEverySwitchWentOffDoesNotBringItsRowsBack() {
    val r = Rig(SettingsLinks(briefing = true, shieldPulse = true), mapOf(LinkShares.BRIEFING to listOf(briefingRow), LinkShares.SHIELD to listOf(shieldRow)))
    r.loop.read()
    r.background.removeFirst()()
    r.links = SettingsLinks()
    r.loop.settingsChanged()
    r.main.removeFirst()()
    assertEquals(LinkSnapshot(), r.loop.snapshot)
  }

  @Test fun aSwitchTurnedOffDropsItsSharesRowsAtOnce() {
    val r = Rig(SettingsLinks(briefing = true, shieldPulse = true), mapOf(LinkShares.BRIEFING to listOf(briefingRow), LinkShares.SHIELD to listOf(shieldRow)))
    r.readLanded()
    assertEquals(1, r.loop.snapshot.briefing.size)
    r.links = SettingsLinks(shieldPulse = true)
    r.loop.settingsChanged()
    assertTrue(r.loop.snapshot.briefing.isEmpty())
    assertTrue(r.loop.snapshot.shield != null)
  }

  @Test fun aReadInFlightKeepsOnlyTheSharesWhoseSwitchIsStillOn() {
    val r = Rig(SettingsLinks(briefing = true, shieldPulse = true), mapOf(LinkShares.BRIEFING to listOf(briefingRow), LinkShares.SHIELD to listOf(shieldRow)))
    r.loop.read()
    r.background.removeFirst()()
    r.links = SettingsLinks(shieldPulse = true)
    r.loop.settingsChanged()
    r.main.removeFirst()()
    assertTrue(r.loop.snapshot.briefing.isEmpty())
    assertTrue(r.loop.snapshot.shield != null)
  }
}
