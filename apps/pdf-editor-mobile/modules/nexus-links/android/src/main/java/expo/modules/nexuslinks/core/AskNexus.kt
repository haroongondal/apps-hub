package expo.modules.nexuslinks.core

import expo.modules.nexuslinks.applink.AppLinkGuard
import expo.modules.nexuslinks.applink.AppLinkGuard.ExtraSpec
import expo.modules.nexuslinks.applink.AppLinkGuard.ExtraType

/** com.haroon.pdfeditor.action.ASK_NEXUS (app-link-contract links.ts): the owner's question to Jarvis, for Nexus's question box. */
object AskNexus {
  // Opens Stream, which then takes the question. The link holds none, since any app may open a link. Equal to JARVIS_LINK in src/nexus/shortcuts.ts.
  const val OPENS = "pdfeditor://?capture=jarvis"

  val SPEC: Map<String, ExtraSpec> = mapOf(
    "question" to ExtraSpec(ExtraType.STRING, max = 300, required = true),
  )

  /** Null when the extras are not exactly one readable question. */
  fun question(raw: Map<String, Any?>): String? =
    ((AppLinkGuard.validateExtras(SPEC, raw) as? AppLinkGuard.ExtrasCheck.Ok)?.extras?.get("question") as? String)?.trim()?.ifEmpty { null }
}

/** The question on its way to Stream, in memory. Taken once; a newer one takes its place. */
object QuestionInbox {
  private var waiting: String? = null

  @Synchronized fun put(question: String) {
    waiting = question
  }

  @Synchronized fun take(): String? = waiting.also { waiting = null }
}
