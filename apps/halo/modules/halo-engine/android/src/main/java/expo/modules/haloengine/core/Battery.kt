package expo.modules.haloengine.core

import kotlin.math.abs

/** One reading. tempTenths is tenths of a degree, as Android gives it; mah is null when this phone's counter cannot be used. */
data class BatteryReading(val at: Long, val percent: Int, val plugged: Boolean, val tempTenths: Int, val mah: Double? = null)

/**
 * One charge, from cable in to cable out. end is null while it goes on. basePercent and baseMah are the counter at the first percent
 * step above 20%, topPercent and topMah at the last step so far: both sides sit on a step, because a level in whole percent can be
 * almost one point off anywhere else.
 */
data class Charge(
  val start: Long,
  val end: Long? = null,
  val lastAt: Long,
  val from: Int,
  /** The highest level reached; lastPercent can be lower, when the phone holds a full battery. */
  val to: Int,
  val lastPercent: Int,
  val lastTemp: Int,
  val hottest: Int,
  val fullMs: Long = 0,
  val hotMs: Long = 0,
  val basePercent: Int? = null,
  val baseMah: Double? = null,
  val topPercent: Int? = null,
  val topMah: Double? = null,
  val lastMah: Double? = null,
  /** The counter moved inside one percent, so the phone measures it and does not work it out from the percentage. */
  val moved: Boolean = false,
  val unplugTold: Boolean = false,
  val heatTold: Boolean = false,
  val morningTold: Boolean = false,
) {
  /** Points and mAh between the two steps; what the size of the battery is worked out from. */
  val points: Int get() = if (topPercent != null && basePercent != null) topPercent - basePercent else 0
  val gainedMah: Double? get() = if (topMah != null && baseMah != null) topMah - baseMah else null
}

enum class BatteryAlert { UNPLUG, HEAT, LOW, MORNING }

/** loud false: it shows without a sound. */
data class BatterySay(val alert: BatteryAlert, val loud: Boolean)

/** Charges, wear hours and alerts from the readings Android sends. No clock and no timer of its own. */
object Battery {
  const val HOT_TENTHS = 400
  const val LOW_PERCENT = 20
  private const val LOW_CLEAR_PERCENT = 25
  /** This far below "Warn at" the heat note goes; less would let it flicker. */
  private const val HEAT_CLEAR_DEGREES = 2
  private const val MINUTE = 60_000L
  private const val HOUR = 60 * MINUTE
  private const val DAY_MS = 24 * HOUR
  /** Below this gap a temperature is believed to have held; after a longer silence only this much counts as hot. */
  const val HOT_GAP_MS = 15 * MINUTE
  /** A cable that comes back within this time never really left. */
  private const val LOOSE_CABLE_MS = 2 * MINUTE
  private const val NIGHT_FULL_MS = 2 * HOUR
  private val MORNING = 4 * 60 until 12 * 60

  /**
   * The charge counter in mAh. Android documents millionths of an amp-hour and some phones give thousandths, so the unit is told by the
   * full size it would mean. Null at 20% or less, where that sum is too rough, and for anything that fits neither.
   */
  fun mah(raw: Long?, percent: Int): Double? {
    if (raw == null || raw <= 0 || percent <= 20) return null
    return when (raw.toDouble() * 100 / percent) {
      in 1_000.0..30_000.0 -> raw.toDouble()
      in 1_000_000.0..30_000_000.0 -> raw / 1000.0
      else -> null
    }
  }

  /** Charging speed in watts; null when the current could be either unit (a trickle in millionths looks like a flood in thousandths). */
  fun watts(current: Long, millivolts: Int): Double? {
    if (current == 0L || current == Long.MIN_VALUE || millivolts <= 0) return null
    val c = abs(current)
    val amps = if (c >= 30_000) c / 1_000_000.0 else if (c < 5_000) c / 1_000.0 else return null
    return amps * millivolts / 1000
  }

  /**
   * closed ended with this reading; open goes on. The rest is what the day's totals grow by. unseen: open begins here, but Halo was not
   * running before, so the cable may have been in for hours and from is only where Halo came back.
   */
  data class Step(val closed: Charge? = null, val open: Charge? = null, val fullMs: Long = 0, val hotMs: Long = 0, val points: Int = 0, val unseen: Boolean = false)

  /** last is the newest charge, over or not. live is false for the first reading after Halo started: what happened before it is unknown. */
  fun step(last: Charge?, r: BatteryReading, live: Boolean): Step {
    val open = last?.takeIf { it.end == null }
    if (open == null) {
      if (!r.plugged) return Step()
      val ended = last?.end
      if (ended != null && r.at - ended in 0..LOOSE_CABLE_MS && r.percent >= last.to - 1) return extend(last.copy(end = null, lastAt = r.at), r)
      return Step(open = begin(r), unseen = !live)
    }
    if (!r.plugged) {
      if (!live) return Step(closed = open.copy(end = open.lastAt))
      val s = extend(open, r)
      return s.copy(closed = s.open?.copy(end = r.at), open = null)
    }
    val same = live || (r.percent >= open.lastPercent - 1 && r.at - open.lastAt in 0..DAY_MS)
    return if (same) extend(open, r) else Step(closed = open.copy(end = open.lastAt), open = begin(r), unseen = true)
  }

  private fun begin(r: BatteryReading) =
    Charge(start = r.at, lastAt = r.at, from = r.percent, to = r.percent, lastPercent = r.percent, lastTemp = r.tempTenths, hottest = r.tempTenths, lastMah = r.mah)

  private fun extend(c: Charge, r: BatteryReading): Step {
    // The clock can be set back or forward between two readings.
    val gap = (r.at - c.lastAt).coerceIn(0, DAY_MS)
    val full = if (c.lastPercent >= 100) gap else 0
    val hot = if (c.lastTemp >= HOT_TENTHS) minOf(gap, HOT_GAP_MS) else 0
    val up = r.percent > c.to
    val stepped = up && r.mah != null
    val next = c.copy(
      lastAt = r.at,
      to = maxOf(c.to, r.percent),
      lastPercent = r.percent,
      lastTemp = r.tempTenths,
      hottest = maxOf(c.hottest, r.tempTenths),
      fullMs = c.fullMs + full,
      hotMs = c.hotMs + hot,
      basePercent = c.basePercent ?: r.percent.takeIf { stepped },
      baseMah = c.baseMah ?: r.mah.takeIf { stepped },
      topPercent = if (stepped && c.basePercent != null) r.percent else c.topPercent,
      topMah = if (stepped && c.basePercent != null) r.mah else c.topMah,
      lastMah = r.mah ?: c.lastMah,
      moved = c.moved || (r.percent < 100 && r.percent == c.lastPercent && r.mah != null && c.lastMah != null && r.mah != c.lastMah),
    )
    return Step(open = next, fullMs = full, hotMs = hot, points = r.percent.minus(c.to).coerceAtLeast(0))
  }

  /** Something a person can see changed; the hours in between are in the next save anyway. */
  fun worthSaving(before: Charge?, after: Charge): Boolean =
    before == null || before.start != after.start || before.end != after.end || before.lastPercent != after.lastPercent || before.lastTemp / 10 != after.lastTemp / 10 ||
      before.moved != after.moved || before.unplugTold != after.unplugTold || before.heatTold != after.heatTold

  fun alerts(s: SettingsBattery, step: Step, r: BatteryReading, minuteOfDay: Int, lowTold: Boolean): List<BatterySay> {
    val loud = !QuietHours.active(s.quiet.on, s.quiet.start, s.quiet.end, minuteOfDay)
    val open = step.open
    return buildList {
      // Plugged in at or above the level while Halo watched: the person knows, and the morning note covers a night on the cable.
      if (open != null && s.unplugOn && !open.unplugTold && (open.from < s.unplugAt || step.unseen) && r.percent >= s.unplugAt) add(BatterySay(BatteryAlert.UNPLUG, loud))
      if (open != null && s.heatOn && !open.heatTold && r.tempTenths >= s.heatAt * 10) add(BatterySay(BatteryAlert.HEAT, loud))
      if (s.lowOn && !lowTold && !r.plugged && r.percent <= LOW_PERCENT) add(BatterySay(BatteryAlert.LOW, loud))
      val closed = step.closed
      if (s.morning && closed != null && !closed.morningTold && closed.end == r.at && closed.fullMs >= NIGHT_FULL_MS && minuteOfDay in MORNING) add(BatterySay(BatteryAlert.MORNING, loud = false))
    }
  }

  /** The charge with the alerts it just gave, so none comes twice, also after Halo was closed in between. */
  fun marked(c: Charge?, said: List<BatterySay>): Charge? {
    fun now(a: BatteryAlert) = said.any { it.alert == a }
    return c?.copy(
      unplugTold = c.unplugTold || now(BatteryAlert.UNPLUG),
      heatTold = c.heatTold || now(BatteryAlert.HEAT),
      // Kept on the charge that ended: a loose cable opens it again.
      morningTold = c.morningTold || now(BatteryAlert.MORNING),
    )
  }

  /** The notes that are no longer true and have to go. r is null before the first reading; then only the switches count. */
  fun stale(s: SettingsBattery, r: BatteryReading?): List<BatteryAlert> = BatteryAlert.entries.filter {
    !s.enabled || when (it) {
      BatteryAlert.UNPLUG -> !s.unplugOn || (r != null && (!r.plugged || r.percent < s.unplugAt))
      BatteryAlert.HEAT -> !s.heatOn || (r != null && (!r.plugged || r.tempTenths <= (s.heatAt - HEAT_CLEAR_DEGREES) * 10))
      BatteryAlert.LOW -> !s.lowOn || (r != null && !lowTold(true, r))
      // It tells of the night that was, so no reading makes it untrue.
      BatteryAlert.MORNING -> !s.morning
    }
  }

  /** Whether the low reminder stays given: until the charger comes or the level is clearly higher. */
  fun lowTold(told: Boolean, r: BatteryReading): Boolean = told && !r.plugged && r.percent <= LOW_CLEAR_PERCENT
}
