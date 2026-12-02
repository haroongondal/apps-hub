package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Wave 14: child labels lifted onto a row, and nodes from another app embedded inside an allowed app's row. */
class ObservationLiftTest {
  private val self = "com.haroon.deputy"
  private val policy = Policy(trust = { if (it == "com.vault") TrustLevel.BLOCKED else TrustLevel.STANDARD }, allowedApps = null, self = self)
  private val viewport = Bounds(0, 0, 1000, 2000)

  private fun node(text: String? = null, pkg: String = "com.launcher", depth: Int = 0, clickable: Boolean = false) =
    NodeRef(pkg, text, null, null, null, Bounds(0, 990, 1000, 1010), clickable = clickable, depth = depth)

  private fun build(vararg nodes: NodeRef) =
    ObservationBuilder(policy, selfLabel = "Deputy").build("com.launcher") { Screen("com.launcher", "Launcher", null, false, viewport, nodes.toList()) }!!

  @Test fun aBlockedAppsTextInsideAnAllowedRowIsNeverLiftedOntoTheRow() {
    // A home-screen widget: the launcher's clickable frame holds views that report the widget app's package.
    val obs = build(node(clickable = true), node("Vault code 123456", pkg = "com.vault", depth = 1), node("Clock", depth = 0))
    assertFalse(obs.text, obs.text.contains("123456"))
    assertTrue(obs.all.none { it.label.orEmpty().contains("123456") })
    assertNull(obs.all[0].childText)
  }

  @Test fun deputysOwnTextInsideAnotherAppsRowIsNeverLiftedEither() {
    val obs = build(node(clickable = true), node("Deputy step log: paid Ali", pkg = self, depth = 1))
    assertFalse(obs.text, obs.text.contains("paid Ali"))
  }

  @Test fun theRowStillTakesTheLabelsOfItsOwnAppsChildren() {
    val obs = build(node(clickable = true), node("Weather", depth = 1), node("123456", pkg = "com.vault", depth = 1), node("21°", depth = 1))
    assertEquals("Weather, 21°", obs.nodes[0]?.childText)
    assertFalse(obs.text, obs.text.contains("123456"))
  }
}
