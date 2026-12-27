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

  // Inflow's and Nexus's widgets show amounts, to-dos and titles: on the home screen Deputy must not send them to the AI provider.
  @Test fun inflowsAndNexusWidgetsOnTheHomeScreenAreNeverRead() {
    for (pkg in listOf("com.haroon.inflow", "com.haroon.pdfeditor")) {
      val obs = build(node(clickable = true), node("Spent today PKR 4,250", pkg = pkg, depth = 1, clickable = true), node("PKR 99", pkg = pkg, depth = 1), node("Clock"))
      assertFalse(obs.text, obs.text.contains("PKR"))
      assertTrue(obs.text, obs.text.contains("Clock"))
      assertTrue(obs.all.none { it.label.orEmpty().contains("PKR") })
      assertFalse("a screenshot would show it too", obs.screenshotSafe)
    }
    assertTrue(build(node("Clock")).screenshotSafe)
  }

  @Test fun insideInflowItselfDeputyStillReadsIt() {
    val inflow = "com.haroon.inflow"
    val obs = ObservationBuilder(policy, selfLabel = "Deputy").build(inflow) { Screen(inflow, "Inflow", null, false, viewport, listOf(node("Call the bank", pkg = inflow))) }!!
    assertTrue(obs.text, obs.text.contains("Call the bank"))
    assertTrue(obs.screenshotSafe)
  }

  // A shop card is one clickable row: with a long title the price fell past the 120 characters a row keeps, and it was on no line at all.
  @Test fun aRowsPriceIsStillReadWhenItsTitleIsLong() {
    val title = "Compact 20W USB-C fast wall charger with foldable plug for phones and tablets, white, one year warranty, 1 piece"
    val obs = build(node(clickable = true), node(title, depth = 1), node("4.6 out of 5", depth = 1), node("Rs 990", depth = 1))
    assertTrue(obs.text, obs.text.contains("Rs 990"))
    assertTrue(obs.text, obs.text.contains("4.6 out of 5"))
    assertEquals("a tap on the price still lands on the card", obs.all[0], obs.clickTarget(3))
  }
}
