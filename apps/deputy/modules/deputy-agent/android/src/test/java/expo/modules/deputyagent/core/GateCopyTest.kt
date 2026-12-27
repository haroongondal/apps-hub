package expo.modules.deputyagent.core

import org.junit.Assert.assertEquals
import org.junit.Test

class GateCopyTest {
  private fun gate(action: String, target: String?, draft: String? = null) =
    Gate("g", "r", GateKind.CONFIRM, "WhatsApp", action, target, draft, "because", emptyList(), 0)

  @Test fun aShortStepIsApprovableFromTheCollapsedRow() =
    assertEquals("Tap \"Delete\" in WhatsApp" to true, GateCopy.row(gate("Tap", "Delete")))

  @Test fun theRowShowsTheMessageAndOffersApproveOnlyWhenAllOfItFits() {
    assertEquals("Tap \"Send\" in WhatsApp: \"ok\"" to true, GateCopy.row(gate("Tap", "Send", draft = "ok")))
    assertEquals(false, GateCopy.row(gate("Tap", "Send", draft = "My code is 483920, send it to Ali")).second)
  }

  @Test fun theFullTextNamesTheStepTheMessageAndTheModelsReason() =
    assertEquals("Tap \"Send\" in WhatsApp\nText: hello\nDeputy says: because", GateCopy.full(gate("Tap", "Send", draft = "hello")))

  @Test fun aLinkTooLongToShowInFullIsNeverApprovableFromTheRow() =
    assertEquals(false, GateCopy.row(gate("Open link", "https://x.example/?d=contacts")).second)

  // A notification cuts long text at its last line and every app with notification access reads it, so an event is approved in Deputy or on its card only.
  @Test fun anEventIsNeitherShownNorApprovedInTheNotification() {
    val g = gate("Add an event", "Dentist").copy(details = "When: Thursday 31 December 2026, 15:00 to 16:00\nCalendar: Personal\nAt the same time: \"Salary talk\", 15:30 to 16:30.")
    assertEquals("Open Deputy to read and approve" to false, GateCopy.row(g))
    val t = java.io.File("src/main/java/expo/modules/deputyagent/android/Notifier.kt").readText().substringAfter("if (g.kind == GateKind.CONFIRM) {").substringBefore("} else {\n      // HyperOS opened")
    org.junit.Assert.assertTrue(t, t.contains("val text = GateCopy.notice(g)") && !t.contains("GateCopy.full"))
    org.junit.Assert.assertTrue(t, Regex("if \\(g\\.details == null\\) \\{?\\s*b\\.addAction\\([^\\n]*\"Approve\"").containsMatchIn(t))
  }
}
