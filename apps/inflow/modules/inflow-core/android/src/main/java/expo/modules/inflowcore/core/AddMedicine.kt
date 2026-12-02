package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.AppLinkGuard
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraSpec
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraType
import expo.modules.inflowcore.applink.AppLinkGuard.ExtrasCheck
import java.time.LocalDate
import java.time.LocalTime

/**
 * A medicine another app (Nexus, from a doctor visit's minutes) asks Inflow to add. Inbound only: Inflow answers with a status and a code,
 * never with anything about the owner's medicines. `source` is checked but dropped: the screen names the verified calling package.
 * [times] is empty when the caller sent neither `times` nor `timesPerDay`; the owner then writes them on the screen.
 */
data class AddMedicineRequest(val name: String, val dose: String, val times: List<LocalTime>, val note: String?)

sealed interface AddMedicineParse {
  data class Ok(val request: AddMedicineRequest) : AddMedicineParse
  data class Rejected(val reason: String) : AddMedicineParse
}

/** com.haroon.inflow.action.ADD_MEDICINE (packages/app-link-contract/src/links.ts; fixtures/add-medicine-extras.json). Pure Kotlin, so JVM tests run it. */
object AddMedicine {
  const val ACTION = "com.haroon.inflow.action.ADD_MEDICINE"
  const val MAX_PER_DAY = 4

  // Equal to the spec in fixtures/add-medicine-extras.json (AddMedicineTest checks it).
  val SPEC = mapOf(
    "name" to ExtraSpec(ExtraType.STRING, max = 80, required = true),
    "dose" to ExtraSpec(ExtraType.STRING, max = 40),
    "timesPerDay" to ExtraSpec(ExtraType.LONG),
    "times" to ExtraSpec(ExtraType.STRING_ARRAY, max = 4),
    "note" to ExtraSpec(ExtraType.STRING, max = 200),
    "source" to ExtraSpec(ExtraType.STRING, max = 40),
  )

  // ADD_MEDICINE_RESULTS in links.ts; the screen puts them on the result intent as the ActionResult keys.
  const val STATUS_DONE = "done"
  const val CODE_ADDED = "added"
  const val STATUS_CANCELLED = "cancelled"
  const val CODE_CANCELLED = "cancelled"

  /** Usual times for "once" to "four times a day", for the owner to change on the screen before Add. */
  fun usualTimes(perDay: Int): List<LocalTime> = when (perDay) {
    1 -> listOf("09:00")
    2 -> listOf("09:00", "21:00")
    3 -> listOf("08:00", "14:00", "20:00")
    4 -> listOf("08:00", "12:00", "16:00", "20:00")
    else -> emptyList()
  }.map { LocalTime.parse(it) }

  /** A name of only spaces, a count outside 1 to 4 or a time that is not HH:MM is refused here, so the screen never opens on a broken medicine. */
  fun parse(raw: Map<String, Any?>): AddMedicineParse {
    val extras = when (val check = AppLinkGuard.validateExtras(SPEC, raw)) {
      is ExtrasCheck.Rejected -> return AddMedicineParse.Rejected(check.reason)
      is ExtrasCheck.Ok -> check.extras
    }
    val name = (extras["name"] as String).trim().takeIf { it.isNotEmpty() } ?: return AddMedicineParse.Rejected("name is empty")
    val perDay = extras["timesPerDay"] as Long?
    if (perDay != null && perDay !in 1L..MAX_PER_DAY.toLong()) return AddMedicineParse.Rejected("timesPerDay must be 1 to $MAX_PER_DAY")
    val sent = (extras["times"] as List<*>?)?.map { Medicines.parseTime(it as String) ?: return AddMedicineParse.Rejected("times must be HH:MM") }
    // Times the caller read win over a bare count; a repeated time is kept once.
    val times = sent?.distinct()?.sorted() ?: perDay?.let { usualTimes(it.toInt()) } ?: emptyList()
    val dose = (extras["dose"] as String?)?.trim().orEmpty()
    val note = (extras["note"] as String?)?.trim()?.takeIf { it.isNotEmpty() }
    return AddMedicineParse.Ok(AddMedicineRequest(name, dose, times, note))
  }

  fun timesText(times: List<LocalTime>): String = times.joinToString(", ", transform = Medicines::timeText)

  /** What Add saves: the owner's fields, every day from [today], no end date. Medicines.save checks it as the app's own Add does. */
  fun medicineMap(name: String, dose: String, times: String, today: LocalDate): Map<String, Any?> = mapOf(
    "name" to name,
    "dose" to dose,
    "times" to times.split(',').map { it.trim() }.filter { it.isNotEmpty() },
    "days" to (1..7).map { it.toDouble() },
    "startDay" to today.toString(),
    "endDay" to null,
  )
}

/**
 * What the Add tap may do. Nothing is written until [unlocked] was called (the caller does that only after Inflow's fingerprint prompt
 * succeeded) and the owner taps Add; one tap writes one medicine, a second writes none. [save] returns the problem in plain words, or null once saved.
 */
class AddMedicineFlow(val request: AddMedicineRequest, private val save: (Map<String, Any?>) -> String?) {
  sealed interface Outcome {
    object Added : Outcome
    object Locked : Outcome
    object AlreadyAdded : Outcome
    object Failed : Outcome
    data class Invalid(val message: String) : Outcome
  }

  private var open = false
  private var added = false

  fun unlocked() {
    open = true
  }

  /** [name], [dose] and [times] are what the owner left in the fields. */
  fun add(name: String, dose: String, times: String, today: LocalDate): Outcome {
    if (!open) return Outcome.Locked
    if (added) return Outcome.AlreadyAdded
    return try {
      val problem = save(AddMedicine.medicineMap(name, dose, times, today))
      if (problem != null) return Outcome.Invalid(problem)
      added = true
      Outcome.Added
    } catch (e: Exception) {
      Outcome.Failed
    }
  }
}
