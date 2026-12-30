package expo.modules.strongroomvault.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject

/** What the unlock screen is asked to do, or for suggest, SuggestActivity. fill names its entry; the others never do. */
data class AuthRequest(val mode: String, val entryId: String?, val requester: Requester, val label: String) {
  init {
    require(mode in MODES) { "unknown mode" }
    require((entryId != null) == (mode == "fill")) { "only fill names an entry" }
    require(entryId == null || entryId.isNotBlank()) { "blank entry id" }
    require(requester.hostsAreReadable()) { "unreadable host" }
  }

  fun extras(): Map<String, String> = buildMap {
    put(MODE, mode)
    put(REQUESTER, requester.toJson().toString())
    put(LABEL, label)
    entryId?.let { put(ENTRY_ID, it) }
  }

  companion object {
    private const val MODE = "strongroom.mode"
    private const val REQUESTER = "strongroom.requester"
    private const val LABEL = "strongroom.label"
    private const val ENTRY_ID = "strongroom.entryId"
    private val MODES = setOf("fill", "pick", "cards", "suggest")

    // Catches StackOverflowError too: kotlinx recurses on nesting, and an Error would slip past callers' catch (e: Exception).
    fun parse(get: (String) -> String?): AuthRequest? = try {
      val mode = get(MODE) ?: return null
      val requester = get(REQUESTER) ?: return null
      val label = get(LABEL) ?: return null
      AuthRequest(mode, get(ENTRY_ID), Json.parseToJsonElement(requester).jsonObject.requester(), label)
    } catch (e: RuntimeException) {
      null
    } catch (e: StackOverflowError) {
      null
    }
  }
}

fun shouldServe(pkg: String, ownPkg: String): Boolean = pkg != ownPkg

/** Answers a fill or save request exactly once: the fallback when work throws anything (an Error included, handed to onError), and nothing crashes if the system has already given up. */
fun <T> answerOnce(fallback: T, work: () -> T, onError: (Throwable) -> Unit, answer: (T) -> Unit) {
  val result = try {
    work()
  } catch (e: Throwable) {
    runCatching { onError(e) } // a report that fails must not cost the answer
    fallback
  }
  runCatching { answer(result) } // throws when the request timed out or its caller died; there is no one left to tell
}

private fun Requester.hostsAreReadable(): Boolean = when (this) {
  is Requester.Web -> Matching.normalizeHost(site.host) != null
  is Requester.App -> reportedDomain == null || Matching.normalizeHost(reportedDomain) != null
}
