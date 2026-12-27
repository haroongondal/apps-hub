package expo.modules.inflowcore.core

import java.time.Instant
import java.time.ZoneId
import kotlin.random.Random
import org.junit.Test

/**
 * Seeded state machine of the weekly and monthly reports on their schedule (ReportRun.runDue, as the 30-minute run calls it):
 * the clock moves on in small and large steps (the phone off for days), the phone's time zone changes, the owner makes "so far"
 * and finished reports by hand, and AI is off, not ready, refusing or failing.
 *
 * After every run: no two announced weekly (or monthly) reports cover mostly the same time (after a time zone change
 * neighbouring weeks may share some hours); a period is announced at most once and
 * never once the owner made it ready; a scheduled period never uses more than three tries; and while the phone stays in one time zone
 * and runs at least daily, the last ended week and month are ready. Every report has its numbers, whatever the AI did.
 */
class ReportScheduleStateMachineTest {
  private val zones = listOf("Asia/Karachi", "Europe/London", "America/New_York", "Australia/Lord_Howe", "Pacific/Chatham", "Asia/Tokyo", "America/Los_Angeles").map(ZoneId::of)
  private val hour = 3_600_000L

  private fun play(seed: Int) {
    val r = Random(seed)
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(12).joinToString("\n  "))
    val store = MemoryReportStore()
    var zone = zones[r.nextInt(zones.size)]
    var now = Instant.parse("2026-01-01T00:00:00Z").toEpochMilli() + r.nextLong(0, 300 * 24 * hour)
    var mode = 0 // 0 AI off (numbers only), 1 not ready, 2 refuses, 3 fails
    var zoneChangedAt = Long.MIN_VALUE / 2
    var lastRun = now
    val announced = HashMap<Long, Period>() // report id -> period it covered when announced
    val manualPeriods = HashSet<Pair<ReportKind, Long>>()

    val provider = object : TextAi {
      override fun complete(system: String, user: String, maxTokens: Int): AiReply = when (mode) {
        1 -> throw AiError(AiError.Kind.HUB_MISSING, "hub")
        2 -> throw AiError(AiError.Kind.BAD_REQUEST, "refused")
        else -> throw AiError(AiError.Kind.SERVER, "down")
      }
    }
    fun runner() = ReportRun(store, { if (mode == 0) null else provider }, {}, { false }, { now }, zone, notify = { id, _ ->
      val row = store.rows.first { it.id == id }
      val p = Period(row.kind, row.periodStart, row.periodEnd, row.partial)
      if (announced.containsKey(id)) fail("report $id announced twice")
      if (p.kind to p.start in manualPeriods) fail("a report the owner made was announced: $p")
      for (q in announced.values) if (q.kind == p.kind && 2 * (minOf(q.end, p.end) - maxOf(q.start, p.start)) > minOf(q.end - q.start, p.end - p.start)) {
        fail("${p.kind} ${Instant.ofEpochMilli(p.start)}..${Instant.ofEpochMilli(p.end)} overlaps ${Instant.ofEpochMilli(q.start)}..${Instant.ofEpochMilli(q.end)}")
      }
      announced[id] = p
      trace += "announce ${p.kind} ${Instant.ofEpochMilli(p.start)}..${Instant.ofEpochMilli(p.end)}"
    })

    repeat(300) {
      when (r.nextInt(12)) {
        in 0..5 -> now += r.nextLong(1, 7 * hour)
        6 -> now += r.nextLong(1, 10 * 24 * hour) // the phone was off
        7 -> { zone = zones[r.nextInt(zones.size)]; zoneChangedAt = now; trace += "zone ${zone.id}" }
        8 -> { mode = r.nextInt(4); trace += "mode $mode" }
        9 -> { // the owner makes the week so far, or presses Try again on a finished period
          val p = if (r.nextBoolean()) ReportSchedule.weekSoFar(now, zone) else listOf(ReportSchedule.lastWeek(now, zone), ReportSchedule.lastMonth(now, zone))[r.nextInt(2)]
          runner().make(p, manual = true)
          if (!p.partial && store.row(p)?.status == ReportRun.READY) manualPeriods += p.kind to p.start
          trace += "manual ${p.kind} partial ${p.partial}"
        }
        else -> {
          val gap = now - lastRun
          runner().runDue()
          lastRun = now
          trace += "runDue ${Instant.ofEpochMilli(now)} ${zone.id} mode $mode"
          for (row in store.rows) if (row.status != ReportRun.READY) fail("${row.kind} has no numbers: ${row.status}")
          for (row in store.rows) if (!row.partial && row.tries > ReportRun.MAX_TRIES) fail("${row.kind} used ${row.tries} tries")
          // Liveness: in one zone, run daily: the last ended week and month are there, whatever the AI does.
          if (gap < 24 * hour && zoneChangedAt < now - 40 * 24 * hour) {
            for (p in listOf(ReportSchedule.lastWeek(now, zone), ReportSchedule.lastMonth(now, zone))) {
              store.row(p) ?: fail("no row for the ended ${p.kind} ${Instant.ofEpochMilli(p.start)}")
            }
          }
        }
      }
    }
  }

  @Test fun eachPeriodIsAnnouncedOnceAndNoTwoAnnouncedReportsOverlap() {
    for (seed in 1..400) play(seed)
  }
}
