package expo.modules.deputyagent.core

/**
 * A page can go quiet with a spinner, a "0" or "No packages" up and fill in seconds later (the mobile data scenario, 2026-12-27), so the
 * loop reads such a page again before the model sees it.
 * shortcut: the words are English; add others when an app in another language is answered from too early.
 */
object PageCheck {
  const val STEP_MS = 500L
  /** A zero, a "none" or an empty page counts once it has stayed the same this long. */
  const val STILL_MS = 3_000L
  /** The longest wait for one page, and for all pages of a run together; the broker app's get STILL_MS even after that. */
  const val PAGE_MS = 10_000L
  const val RUN_MS = 30_000L

  private const val LABEL_MAX = 120 // longer text is a message or an article, not a page's state
  private val LOADING = Regex("(?i)(?:^|, )(?:loading|please wait|just a moment|fetching|refreshing|updating|syncing)\\b")
  // A zero on its own: not part of 07:30, 1,000, 0.9, 0300 or a date.
  private val ZERO = Regex("(?<![\\d.,:/-])0(?:[.,]0+)?(?![\\d:/-]|[.,]\\d)")
  private val NONE = Regex(
    "(?i)(?:^|, )(?:no (?!thanks)\\p{L}|none\\b|nothing\\b|empty\\b|(?:--+|—|n/a|\\.\\.\\.|…)(?:$|,))|\\bnot found\\b|\\bis empty\\b|" +
      "\\bno (?:active|new|results|data|packages|items|records|transactions|orders|messages)\\b",
  )

  fun loading(o: Observation) = o.all.any { it.busy && it.visible && it.pkg == o.context.pkg } || labels(o).any(LOADING::containsMatchIn)

  /** How long this page must stay unchanged before it is believed: 0 for one with content, no end (so PAGE_MS) for one still loading. */
  fun patience(o: Observation): Long = when {
    o.context.pkg == SYSTEM_UI -> 0 // never read, so always empty
    loading(o) -> Long.MAX_VALUE
    o.labelled == 0 || labels(o).any { ZERO.containsMatchIn(it) || NONE.containsMatchIn(it) } -> STILL_MS
    else -> 0
  }

  /**
   * What of a page has to stand still. In the broker app figures tick all through market hours, so there every number but a zero counts as the same one:
   * a zero that fills in and a new line still show.
   */
  fun steady(o: Observation) =
    if (o.context.pkg == DefaultTrust.BROKER) NUMBER.replace(o.text) { n -> if (n.value.any { it in '1'..'9' }) "#" else n.value } else o.text

  // [0-9], not \d: on Android that takes every script's digits.
  private val NUMBER = Regex("[-+\u2212]?[0-9][0-9,]*(?:\\.[0-9]+)?")

  private fun labels(o: Observation) = o.nodes.values.filter { !it.editable }.flatMap { listOfNotNull(it.text, it.desc, it.childText) }.map(String::trim).filter { it.length <= LABEL_MAX }
}
