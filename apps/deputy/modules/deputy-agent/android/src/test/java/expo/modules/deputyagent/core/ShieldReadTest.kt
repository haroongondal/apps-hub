package expo.modules.deputyagent.core

import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ShieldReadTest {
  private val cols = listOf("on", "untrusted_now", "since")
  private fun row(on: Any?, untrusted: Any?, since: Any? = 5L) = listOf(listOf(on, untrusted, since))

  @Test fun oneRowWithShieldsOnAndAnUntrustedNetworkShowsTheLine() {
    assertTrue(ShieldRead.untrusted(cols, row(1L, 1L)))
    assertTrue(ShieldRead.untrusted(cols, row(1, 1, 5)))
    assertTrue(ShieldRead.untrusted(listOf("since", "untrusted_now", "on"), listOf(listOf(5L, 1L, 1L))))
  }

  @Test fun aTrustedNetworkOrShieldsOffShowsNothing() {
    assertFalse(ShieldRead.untrusted(cols, row(1L, 0L)))
    assertFalse(ShieldRead.untrusted(cols, row(0L, 1L)))
    assertFalse(ShieldRead.untrusted(cols, emptyList()))
  }

  @Test fun aBadRowShowsNothing() {
    assertFalse(ShieldRead.untrusted(cols, row(2L, 1L)))
    assertFalse(ShieldRead.untrusted(cols, row(1L, -1L)))
    assertFalse(ShieldRead.untrusted(cols, row(1L, 1L, -1L)))
    assertFalse(ShieldRead.untrusted(cols, row("1", 1L)))
    assertFalse(ShieldRead.untrusted(cols, row(1L, null)))
    assertFalse(ShieldRead.untrusted(cols, row(1L, 1.0)))
    assertFalse(ShieldRead.untrusted(cols, listOf(listOf(1L, 1L))))
    assertFalse(ShieldRead.untrusted(cols, listOf(listOf(1L, 1L, 5L), listOf(1L, 1L, 5L))))
    assertFalse(ShieldRead.untrusted(listOf("on", "untrusted_now"), listOf(listOf(1L, 1L))))
    assertFalse(ShieldRead.untrusted(cols + "ssid", listOf(listOf(1L, 1L, 5L, "Cafe"))))
    assertFalse(ShieldRead.untrusted(listOf("on", "on", "since"), row(1L, 1L)))
  }

  @Test fun anUntrustedProviderIsNeverQueried() {
    val queried = AtomicBoolean(false)
    assertFalse(ShieldRead.read({ false }, { queried.set(true); cols to row(1L, 1L) }))
    assertFalse(ShieldRead.read({ throw SecurityException("no") }, { queried.set(true); cols to row(1L, 1L) }))
    assertFalse(queried.get())
  }

  @Test fun aTrustedProviderIsReadAndAnyFailureIsNoLine() {
    assertTrue(ShieldRead.read({ true }, { cols to row(1L, 1L) }))
    assertFalse(ShieldRead.read({ true }, { null }))
    assertFalse(ShieldRead.read({ true }, { throw SecurityException("Not a signed sibling app") }))
    assertFalse(ShieldRead.read({ true }, { cols to row(1L, 0L) }))
  }

  @Test fun aSlowProviderIsGivenUpAtTheDeadline() {
    val start = System.nanoTime()
    assertFalse(ShieldRead.read({ true }, { Thread.sleep(5_000); cols to row(1L, 1L) }, timeoutMs = 100))
    assertTrue((System.nanoTime() - start) / 1_000_000 < 2_000)
    assertFalse(ShieldRead.read({ Thread.sleep(5_000); true }, { cols to row(1L, 1L) }, timeoutMs = 100))
  }

  @Test fun theReaderMatchesTheShareTunnelWallDeclares() {
    val f = File("../../../../../packages/open-tunnel-core/fixtures/shield.share.json")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    val json = f.readText()
    assertEquals(ShieldRead.AUTHORITY, Regex("\"authority\":\\s*\"([^\"]+)\"").find(json)!!.groupValues[1])
    assertEquals("content://${ShieldRead.AUTHORITY}/" + Regex("\"path\":\\s*\"([^\"]+)\"").find(json)!!.groupValues[1], ShieldRead.URI)
    assertEquals(ShieldRead.COLUMNS, Regex("\"([a-z_]+)\"").findAll(Regex("\"columns\":\\s*\\[([^\\]]*)]").find(json)!!.groupValues[1]).map { it.groupValues[1] }.toList())
    assertEquals(ShieldRead.MAX_ROWS.toString(), Regex("\"maxRows\":\\s*(\\d+)").find(json)!!.groupValues[1])
    assertEquals(2_000L, ShieldRead.TIMEOUT_MS)
  }
}
