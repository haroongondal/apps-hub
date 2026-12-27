package expo.modules.inflowcore.core

/** A notification's title, text and lock-screen visibility (Notification.VISIBILITY_*, copied so this stays plain JVM). */
data class Notice(val title: String, val text: String?, val visibility: Int)

/**
 * Personal detail (a name, an amount, a medicine, message text) is never in the content of a notification that can show on a
 * secure lock screen. VISIBILITY_PRIVATE is not enough: Android shows a private notification's full content there unless the
 * owner turned off "Show sensitive content", which is on by default. So the detail is left out, or the notification is secret.
 */
object LockScreenNotice {
  const val SECRET = -1
  const val PRIVATE = 0
  const val MEDICINE_TITLE = "Medicine reminder"
  const val SUGGESTION_PUBLIC = "Inflow has a suggestion"
  private val BILL_TITLE = Regex("Bill due (soon|\\d{1,2} [A-Z][a-z]{2})")

  /** No medicine name and no dose: the name shows in the app. [time] is the dose time, already formatted. */
  fun medicine(time: String): Notice = Notice(MEDICINE_TITLE, "Time for your $time dose", PRIVATE)

  /** No title: it shows in the app. [time] is the due time, already formatted; null for a to-do with only a day. */
  fun todo(time: String?): Notice = Notice("To-do reminder", if (time != null) "A to-do is due at $time" else "A to-do is due today", PRIVATE)

  /** Reply and money titles can name a person or a shop, so they are secret; bill and meeting titles carry only a kind and a date (SuggestionTitle). */
  fun suggestion(kind: SuggestionKind, title: String): Notice = Notice(
    title, null,
    when (kind) {
      SuggestionKind.REPLY, SuggestionKind.MONEY -> SECRET
      SuggestionKind.BILL, SuggestionKind.EVENT -> PRIVATE
    },
  )

  /** The title is read back from meta, so only a title SuggestionTitle builds for a bill stays private; anything else fails closed. */
  fun billReminder(title: String): Notice = Notice(title, null, if (BILL_TITLE.matches(title)) PRIVATE else SECRET)

  /** The headline holds amounts, so a report with one is secret. */
  fun report(ready: String, headline: String): Notice =
    if (headline.isBlank()) Notice(ready, null, PRIVATE) else Notice(ready, headline, SECRET)
}
