package expo.modules.opentunnelnative.firewall

import expo.modules.opentunnelnative.TunnelStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FirewallContractTest {

  @Test
  fun theFirewallNeedsAndroid10() {
    assertFalse(FirewallContract.isSupported(24))
    assertFalse(FirewallContract.isSupported(28))
    assertTrue(FirewallContract.isSupported(29))
    assertTrue(FirewallContract.isSupported(36))
  }

  @Test
  fun aRuleIsParsedFromItsEnumName() {
    assertEquals(FirewallRule.BLOCK_ON_MOBILE, FirewallContract.parseRule("BLOCK_ON_MOBILE"))
    assertEquals(FirewallRule.ALLOW, FirewallContract.parseRule("ALLOW"))
    assertEquals(FirewallRule.BLOCK_ALWAYS, FirewallContract.parseRule("BLOCK_ALWAYS"))
  }

  @Test
  fun anythingElseIsNotARule() {
    assertNull(FirewallContract.parseRule("block_on_mobile"))
    assertNull(FirewallContract.parseRule(""))
    assertNull(FirewallContract.parseRule(null))
  }

  @Test
  fun theLogLimitIsBounded() {
    assertFalse(FirewallContract.isLogLimitValid(0))
    assertFalse(FirewallContract.isLogLimitValid(-5))
    assertTrue(FirewallContract.isLogLimitValid(1))
    assertTrue(FirewallContract.isLogLimitValid(FirewallContract.MAX_LOG_LIMIT))
    assertFalse(FirewallContract.isLogLimitValid(FirewallContract.MAX_LOG_LIMIT + 1))
  }

  @Test
  fun aSavedTrueIsStaleWhenTheFirewallProcessIsDead() {
    assertTrue(FirewallContract.isLive("true") { true })
    assertFalse(FirewallContract.isLive("true") { false })
    assertFalse(FirewallContract.isLive("false") { true })
    assertFalse(FirewallContract.isLive(null) { true })
  }

  @Test
  fun theProcessIsNotCheckedWhenNothingSaysTheFirewallIsUp() {
    var checked = false
    FirewallContract.isLive("false") { checked = true; true }
    assertFalse(checked)
  }

  @Test
  fun aServerConnectionHoldsTheSlotUntilItEnds() {
    assertFalse(FirewallContract.serverHoldsSlot(TunnelStatus.DISCONNECTED))
    assertFalse(FirewallContract.serverHoldsSlot(TunnelStatus.ERROR))
    assertTrue(FirewallContract.serverHoldsSlot(TunnelStatus.CONNECTING))
    assertTrue(FirewallContract.serverHoldsSlot(TunnelStatus.CONNECTED))
    assertTrue(FirewallContract.serverHoldsSlot(TunnelStatus.DISCONNECTING))
    assertTrue(FirewallContract.serverHoldsSlot(TunnelStatus.REASSERTING))
  }

  private fun packages(vararg byUid: Pair<Int, Array<String>>): (Int) -> Array<String>? {
    val map = byUid.toMap()
    return { map[it] }
  }

  @Test
  fun aRuleFollowsTheAppItWasSetForNotAReusedUid() {
    // Shop was blocked and uninstalled; Android gave its UID to Bank, which must not inherit the block.
    val rows = listOf(Triple(10_123, "com.shop", "BLOCK_ALWAYS"), Triple(10_124, "com.game", "BLOCK_ON_MOBILE"))
    val live = FirewallContract.liveRules(rows, packages(10_123 to arrayOf("com.bank"), 10_124 to arrayOf("com.game")))
    assertEquals(mapOf(10_124 to FirewallRule.BLOCK_ON_MOBILE), live)
  }

  @Test
  fun aSharedUidKeepsItsRuleWhileThePackageIsAnyOfItsPackages() {
    val rows = listOf(Triple(1_000, "com.android.settings", "BLOCK_ALWAYS"))
    val live = FirewallContract.liveRules(rows, packages(1_000 to arrayOf("android", "com.android.settings")))
    assertEquals(mapOf(1_000 to FirewallRule.BLOCK_ALWAYS), live)
  }

  @Test
  fun aUidNoAppHoldsNowKeepsItsRuleSoABlockNeverFailsOpen() {
    val rows = listOf(Triple(10_200, "com.gone", "BLOCK_ALWAYS"), Triple(10_201, null, "BLOCK_ALWAYS"))
    val live = FirewallContract.liveRules(rows, packages(10_201 to emptyArray()))
    assertEquals(mapOf(10_200 to FirewallRule.BLOCK_ALWAYS, 10_201 to FirewallRule.BLOCK_ALWAYS), live)
  }

  @Test
  fun aRowWithAnUnknownRuleIsSkippedNotFatal() {
    val rows = listOf(Triple(10_300, "com.a", "block_always"), Triple(10_301, "com.b", null), Triple(10_302, "com.c", "ALLOW"))
    val live = FirewallContract.liveRules(rows, packages(10_300 to arrayOf("com.a"), 10_301 to arrayOf("com.b"), 10_302 to arrayOf("com.c")))
    assertEquals(mapOf(10_302 to FirewallRule.ALLOW), live)
  }

  @Test
  fun aStoredRuleForTheAppsOwnUidIsIgnored() {
    // TunnelWall fetches the VPN Gate list through the firewall's tun; a block on itself would stop that.
    val rows = listOf(Triple(10_400, "com.opentunnel.open_tunnel_vpn", "BLOCK_ALWAYS"), Triple(10_401, "com.shop", "BLOCK_ALWAYS"))
    val live = FirewallContract.liveRules(
      rows,
      packages(10_400 to arrayOf("com.opentunnel.open_tunnel_vpn"), 10_401 to arrayOf("com.shop")),
      ownUid = 10_400,
    )
    assertEquals(mapOf(10_401 to FirewallRule.BLOCK_ALWAYS), live)
  }

  @Test
  fun noRuleCanBeSetForTheAppsOwnUid() {
    assertFalse(FirewallContract.canSetRule(10_400, ownUid = 10_400))
    assertFalse(FirewallContract.canSetRule(-1, ownUid = 10_400))
    assertTrue(FirewallContract.canSetRule(10_401, ownUid = 10_400))
    assertTrue(FirewallContract.canSetRule(1_000, ownUid = 10_400))
  }
}
