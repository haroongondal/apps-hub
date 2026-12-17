package expo.modules.deputyagent.core

import java.util.Locale

data class Prices(val inputPerM: Double, val cachedPerM: Double, val outputPerM: Double) {
  companion object {
    val geminiFlashLite = Prices(0.30, 0.03, 2.50) // Google's pricing page, 2026-10-29

    // Ceiling for a hub model Deputy can't price (the hub's model id is free text): Gemini 3 Pro's long-context tier per Google's pricing page, 2026-11. Revisit when Google reprices.
    val HUB_CEILING = Prices(4.00, 0.40, 18.00)

    fun dearest(models: List<Prices>) = Prices(models.maxOf { it.inputPerM }, models.maxOf { it.cachedPerM }, models.maxOf { it.outputPerM })
  }
}

data class Caps(
  val maxSteps: Int = 30,
  val maxCostUsd: Double = 1.0,
  val maxMillis: Long = 10 * 60_000L,
  val dailyCostUsd: Double = 5.0,
)

enum class Cap { STEPS, COST, DAILY, TIME }

/** Safety rule 7: caps are counted here, never asked of the model. */
class Guard(private val caps: Caps, private val prices: Prices, private val now: () -> Long, private val spentToday: Double) {
  private val startedAt = now()
  var steps = 0
    private set
  var costUsd = 0.0
    private set

  fun countStep() {
    steps++
  }

  /** A step AI hub served is priced by the model the hub names (the owner's own prices belong to their own model); an unknown one counts at a high ceiling. */
  fun addUsage(u: Usage, hubModel: String? = null): Double {
    val p = if (hubModel == null) prices else Settings.pricesOfHubModel(hubModel, prices)
    val cost = ((u.inputTokens - u.cachedTokens).coerceAtLeast(0) * p.inputPerM + u.cachedTokens * p.cachedPerM + u.outputTokens * p.outputPerM) / 1_000_000
    costUsd += cost
    return cost
  }

  fun tripped(): Cap? = when {
    steps >= caps.maxSteps -> Cap.STEPS
    costUsd >= caps.maxCostUsd -> Cap.COST
    spentToday + costUsd >= caps.dailyCostUsd -> Cap.DAILY
    now() - startedAt >= caps.maxMillis -> Cap.TIME
    else -> null
  }

  /** English copy, so ASCII digits and a dot whatever the phone's language (an Arabic phone wrote "$١٫٥٠", a German one "$1,50"). */
  fun describe(cap: Cap): String = when (cap) {
    Cap.STEPS -> "Stopped at the ${caps.maxSteps}-step limit."
    Cap.COST -> "Stopped at the $%.2f limit for one task.".format(Locale.ROOT, caps.maxCostUsd)
    Cap.DAILY -> "Stopped at the $%.2f daily limit.".format(Locale.ROOT, caps.dailyCostUsd)
    Cap.TIME -> "Stopped at the ${caps.maxMillis / 60_000}-minute limit."
  }
}
