package expo.modules.placereminders.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlertChangeTest {
  private fun place(id: String, title: String = "Note $id") = PlaceReminder(id, "item-$id", title, 1.0, 2.0, 250, "arrive")
  private val a = place("a")
  private val b = place("b")

  @Test fun aDeletedItemsAlertGoesWithoutTheLocationPermissionEvenWhenOthersStay() {
    val change = changeAlerts(saved = listOf(a, b), next = listOf(b), allowed = false)
    assertEquals(listOf(a), change.remove)
    assertTrue(change.add.isEmpty())
    assertFalse(change.blocked)
  }

  @Test fun aNewReminderStillNeedsThePermission() {
    val change = changeAlerts(saved = listOf(a), next = listOf(b), allowed = false)
    assertEquals(listOf(a), change.remove)
    assertTrue(change.blocked)
  }

  @Test fun aRenamedItemKeepsItsAlertWithoutThePermission() {
    assertEquals(AlertChange(emptyList(), emptyList(), false), changeAlerts(listOf(a), listOf(place("a", "New name")), allowed = false))
  }

  @Test fun withThePermissionEveryAlertIsMadeAgain() {
    assertEquals(AlertChange(listOf(a), listOf(a, b), false), changeAlerts(listOf(a), listOf(a, b), allowed = true))
  }

  @Test fun nothingLeftNeedsNothing() {
    assertEquals(AlertChange(listOf(a), emptyList(), false), changeAlerts(listOf(a), emptyList(), allowed = false))
  }
}
