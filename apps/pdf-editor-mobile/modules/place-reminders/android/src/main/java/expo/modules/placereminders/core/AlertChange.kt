package expo.modules.placereminders.core

/** What has to change in the phone's alerts. `blocked`: something new could not be registered because precise location is off. */
data class AlertChange(val remove: List<PlaceReminder>, val add: List<PlaceReminder>, val blocked: Boolean)

/** Removing an alert needs no permission, adding one does. Without it, alerts that stay are left alone: they work again once it is given back. */
fun changeAlerts(saved: List<PlaceReminder>, next: List<PlaceReminder>, allowed: Boolean): AlertChange {
  if (allowed) return AlertChange(saved, next, blocked = false)
  val known = saved.map { it.id }.toSet()
  val kept = next.map { it.id }.toSet()
  return AlertChange(saved.filter { it.id !in kept }, emptyList(), blocked = next.any { it.id !in known })
}
