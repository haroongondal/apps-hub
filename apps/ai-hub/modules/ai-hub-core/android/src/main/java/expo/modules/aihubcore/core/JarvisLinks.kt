package expo.modules.aihubcore.core

import expo.modules.aihubcore.applink.AppLinkGuard
import expo.modules.aihubcore.applink.AppLinkGuard.ExtraSpec
import expo.modules.aihubcore.applink.AppLinkGuard.ExtraType
import expo.modules.aihubcore.applink.SiblingPackages

/** What Jarvis may hand to another app. Each opens that app's own screen, which changes nothing until the owner taps there. */
object JarvisLinks {
  const val NOT_INSTALLED = "not_installed"
  const val REFUSED = "refused"
  const val CANCELLED = "cancelled"

  /** The apps whose Jarvis button may open the card, and what the card calls them. */
  val BUTTONS = mapOf(SiblingPackages.INFLOW to "inflow", SiblingPackages.DEPUTY to "deputy", SiblingPackages.NEXUS to "nexus")

  data class Target(val pkg: String, val spec: Map<String, ExtraSpec>)

  val TARGETS: Map<String, Target> = mapOf(
    "com.haroon.inflow.action.ADD_TODO" to Target(
      SiblingPackages.INFLOW,
      mapOf(
        "title" to ExtraSpec(ExtraType.STRING, max = 200, required = true),
        "dueAt" to ExtraSpec(ExtraType.LONG),
        "note" to ExtraSpec(ExtraType.STRING, max = 500),
        "source" to ExtraSpec(ExtraType.STRING, max = 40),
      ),
    ),
    "com.haroon.deputy.action.PROPOSE_TASK" to Target(
      SiblingPackages.DEPUTY,
      mapOf(
        "task" to ExtraSpec(ExtraType.STRING, max = 300, required = true),
        "context" to ExtraSpec(ExtraType.STRING, max = 2000),
        "apps" to ExtraSpec(ExtraType.STRING_ARRAY, max = 20),
        "ref" to ExtraSpec(ExtraType.LONG),
      ),
    ),
    "com.haroon.pdfeditor.action.ASK_NEXUS" to Target(
      SiblingPackages.NEXUS,
      mapOf(
        "question" to ExtraSpec(ExtraType.STRING, max = 300, required = true),
      ),
    ),
  )

  data class Start(val pkg: String, val extras: Map<String, Any>)

  /** Null for an unknown action or extras its app would refuse. */
  fun plan(action: String, raw: Map<String, Any?>): Start? {
    val target = TARGETS[action] ?: return null
    val check = AppLinkGuard.validateExtras(target.spec, raw) as? AppLinkGuard.ExtrasCheck.Ok ?: return null
    return Start(target.pkg, check.extras)
  }

  private val DONE = setOf("added", "handed_over")

  /** The other app's answer: `added` or `handed_over` only with RESULT_OK, else `cancelled` or, for any other code, `refused`. */
  fun outcome(resultOk: Boolean, code: String?): String = when {
    resultOk && code in DONE -> code!!
    code == null || code == CANCELLED -> CANCELLED
    else -> REFUSED
  }
}

object JarvisRequest {
  /** Jarvis asks Groq and only Groq, in text: Gemini may use what a free key sends, so its fallback stays off (the pinned service has none). */
  fun check(json: String): Request = Request.parse(json).also {
    require(it.job == Job.CHAT && it.service == Service.GROQ) { "Jarvis asks Groq only." }
  }
}
