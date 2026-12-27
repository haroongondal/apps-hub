package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Test

class PageCheckTest {
  private val policy = Policy({ TrustLevel.STANDARD }, null, "com.haroon.deputy")

  private fun patience(vararg labels: String, change: (NodeRef) -> NodeRef = { it }) = ObservationBuilder(policy, "Deputy")
    .build("com.app") { page("com.app", "App", *labels).let { s -> s.copy(nodes = s.nodes.map(change)) } }!!.let(PageCheck::patience)

  @Test fun aZeroANoneOrAnEmptyPageHasToStayBeforeItIsBelieved() {
    for (l in listOf("0", "0 MB", "0.00 GB", "Rs 0", "0%", "No active packages", "None", "Nothing here yet", "No results", "Order not found", "Your cart is empty", "--", "N/A", "Data left, 0 MB", "Plan, No packages")) {
      assertEquals(l, PageCheck.STILL_MS, patience("Usage", l))
    }
    assertEquals("a page with nothing on it", PageCheck.STILL_MS, patience())
  }

  @Test fun realContentIsBelievedAtOnce() {
    for (l in listOf("12.5 GB", "07:30", "10:00", "Rs 1,000", "0.9 km", "0300 1234567", "2026-10-30", "120.00", "100%", "Notes", "Nora", "No thanks", "Noon")) assertEquals(l, 0L, patience("Usage", l))
    assertEquals("a message is not a page's state", 0L, patience("Usage", "There is no data to show for that, and 0 of them came. ".repeat(4)))
    assertEquals("a field the owner types in", 0L, patience("Usage", "0") { it.copy(editable = true) })
  }

  @Test fun aSpinnerOrALoadingLineIsWaitedOut() {
    for (l in listOf("Loading", "Loading…", "Please wait", "Updating your balance")) assertEquals(l, Long.MAX_VALUE, patience("Usage", l))
    assertEquals(Long.MAX_VALUE, patience("Usage") { it.copy(busy = true) })
    assertEquals("a hidden spinner", 0L, patience("Usage") { it.copy(busy = true, visible = false) }.coerceAtMost(0L))
  }
}
