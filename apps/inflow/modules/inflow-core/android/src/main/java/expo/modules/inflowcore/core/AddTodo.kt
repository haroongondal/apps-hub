package expo.modules.inflowcore.core

import expo.modules.inflowcore.applink.AppLinkGuard
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraSpec
import expo.modules.inflowcore.applink.AppLinkGuard.ExtraType
import expo.modules.inflowcore.applink.AppLinkGuard.ExtrasCheck

/** A to-do another app asks Inflow to add. The `source` extra is checked but dropped: the screen names the asking app from the verified calling package. */
data class AddTodoRequest(val title: String, val dueAt: Long?, val note: String?)

sealed interface AddTodoParse {
  data class Ok(val request: AddTodoRequest) : AddTodoParse
  data class Rejected(val reason: String) : AddTodoParse
}

/** com.haroon.inflow.action.ADD_TODO (packages/app-link-contract/src/links.ts; fixtures/add-todo-extras.json). Pure Kotlin, so JVM tests run it. */
object AddTodo {
  const val ACTION = "com.haroon.inflow.action.ADD_TODO"

  // Equal to the spec in fixtures/add-todo-extras.json (AddTodoTest checks it).
  val SPEC = mapOf(
    "title" to ExtraSpec(ExtraType.STRING, max = 200, required = true),
    "dueAt" to ExtraSpec(ExtraType.LONG),
    "note" to ExtraSpec(ExtraType.STRING, max = 500),
    "source" to ExtraSpec(ExtraType.STRING, max = 40),
  )

  // ADD_TODO_RESULTS in links.ts; the screen puts them on the result intent as the ActionResult keys.
  const val STATUS_DONE = "done"
  const val CODE_ADDED = "added"
  const val STATUS_CANCELLED = "cancelled"
  const val CODE_CANCELLED = "cancelled"

  /** A title that is only spaces is refused here, so the screen never opens on an empty to-do. */
  fun parse(raw: Map<String, Any?>): AddTodoParse = when (val check = AppLinkGuard.validateExtras(SPEC, raw)) {
    is ExtrasCheck.Rejected -> AddTodoParse.Rejected(check.reason)
    is ExtrasCheck.Ok -> {
      val title = Edits.todoText(check.extras["title"] as String)
      if (title == null) AddTodoParse.Rejected("title is empty")
      else AddTodoParse.Ok(AddTodoRequest(title, check.extras["dueAt"] as Long?, (check.extras["note"] as String?)?.trim()?.takeIf { it.isNotEmpty() }))
    }
  }
}

/** com.haroon.inflow.action.ADD_TODOS: several to-dos with one unlock and one Add (links.ts; fixtures/add-todos-extras.json). */
object AddTodos {
  const val ACTION = "com.haroon.inflow.action.ADD_TODOS"

  // Equal to the spec in fixtures/add-todos-extras.json (AddTodoTest checks it).
  val SPEC = mapOf(
    "titles" to ExtraSpec(ExtraType.STRING_ARRAY, max = 20, required = true),
    "dueAts" to ExtraSpec(ExtraType.STRING_ARRAY, max = 20),
    "source" to ExtraSpec(ExtraType.STRING, max = 40),
  )

  /** Item n of `dueAts` is the time of title n: epoch ms in digits, or empty for none. A blank title, another due text or unequal lengths refuse the whole list. */
  fun parse(raw: Map<String, Any?>): List<AddTodoRequest>? {
    val extras = (AppLinkGuard.validateExtras(SPEC, raw) as? ExtrasCheck.Ok)?.extras ?: return null
    val titles = (extras["titles"] as List<*>).map { Edits.todoText(it as String) ?: return null }
    val dues = (extras["dueAts"] as List<*>?)?.map { d -> (d as String).let { if (it.isEmpty()) null else if (DIGITS.matches(it)) it.toLong() else return null } } ?: titles.map { null }
    if (titles.isEmpty() || dues.size != titles.size) return null
    return titles.zip(dues) { title, due -> AddTodoRequest(title, due, null) }
  }

  private val DIGITS = Regex("[0-9]{1,15}")
}

/**
 * What the Add tap may do. Nothing is written until [unlocked] was called (the caller does that only after Inflow's fingerprint prompt
 * succeeded) and the owner taps Add; one tap writes the to-dos it was given, all or none, and a second writes none.
 */
class AddTodoFlow(val requests: List<AddTodoRequest>, private val save: (List<Pair<String, Long?>>) -> Unit) {
  constructor(request: AddTodoRequest, save: (text: String, dueAt: Long?) -> Unit) : this(listOf(request), { rows -> rows.forEach { save(it.first, it.second) } })

  enum class Outcome { ADDED, LOCKED, EMPTY, ALREADY_ADDED, FAILED }

  private var open = false
  private var added = false

  fun unlocked() {
    open = true
  }

  /** [title] is what the owner left in the editable field. */
  fun add(title: String): Outcome = add(listOf(title))

  /** One title per request, null for one the owner unticked. */
  fun add(titles: List<String?>): Outcome {
    if (!open) return Outcome.LOCKED
    if (added) return Outcome.ALREADY_ADDED
    val rows = requests.zip(titles).mapNotNull { (r, title) -> Edits.todoText(title)?.let { it to r.dueAt } }
    if (rows.isEmpty()) return Outcome.EMPTY
    return try {
      save(rows)
      added = true
      Outcome.ADDED
    } catch (e: Exception) {
      Outcome.FAILED
    }
  }
}
