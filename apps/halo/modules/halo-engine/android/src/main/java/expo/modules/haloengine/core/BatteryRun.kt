package expo.modules.haloengine.core

/** Where the charges are kept; BatteryStore on the phone. Both calls throw when the storage is full or damaged. */
interface ChargeBook {
  /** Goes up when the person deletes the history. */
  val cleared: Int

  fun newest(): Charge?

  /** All of it or nothing; a charge with a known start replaces the one that is there. */
  fun save(charges: List<Charge>, grown: Battery.Step)
}

/** Takes the readings one after another, keeps the charges up to date and says what to tell the person. One thread at a time. */
class BatteryRun(private val book: ChargeBook) {
  private var live = false
  private var last: Charge? = null
  private var saved: Charge? = null
  private var grown = Battery.Step()
  /** Ended, but not in the book yet. */
  private var owed = emptyList<Charge>()
  private var cleared = 0

  /** closed is the charge this reading ended. failed: why nothing was saved; says holds all the same. */
  data class Taken(val says: List<BatterySay>, val closed: Charge?, val failed: Exception?)

  /** The watch stopped: what happens until the next reading is unknown. */
  fun pause() {
    live = false
  }

  fun take(r: BatteryReading, s: SettingsBattery, minuteOfDay: Int, lowTold: Boolean): Taken {
    // An alarm must never wait for the storage, so a call to the book that fails is noted and the reading goes on.
    var failed: Exception? = null
    if (cleared != book.cleared || (!live && last == null)) {
      cleared = book.cleared
      last = try {
        book.newest()
      } catch (e: Exception) {
        failed = e
        null
      }
      saved = last
      owed = emptyList()
      grown = Battery.Step()
    }
    val step = Battery.step(last, r, live)
    live = true
    val says = Battery.alerts(s, step, r, minuteOfDay, lowTold)
    val open = Battery.marked(step.open, says)
    val closed = Battery.marked(step.closed, says)
    last = open ?: closed ?: last
    grown = Battery.Step(fullMs = grown.fullMs + step.fullMs, hotMs = grown.hotMs + step.hotMs, points = grown.points + step.points)
    closed?.let { c -> owed = owed.filter { it.start != c.start } + c }
    if (owed.isNotEmpty() || (open != null && Battery.worthSaving(saved, open))) {
      try {
        // open last: after a loose cable it is the newer version of a charge that is still owed.
        book.save(owed + listOfNotNull(open), grown)
        saved = open
        owed = emptyList()
        grown = Battery.Step()
      } catch (e: Exception) {
        failed = e
      }
    }
    return Taken(says, closed, failed)
  }
}
