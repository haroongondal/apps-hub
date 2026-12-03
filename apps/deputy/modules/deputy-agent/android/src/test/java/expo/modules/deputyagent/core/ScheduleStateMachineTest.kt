package expo.modules.deputyagent.core

import java.time.DayOfWeek
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import kotlin.random.Random
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * Seeded state-machine test of repeating tasks. A model of WorkManager (one unique item per task, fired once the wall clock
 * reaches it, sometimes late, never while the phone is off) runs the same steps as `Schedules.fire`, `save` and `sync` on
 * the Android side, while the clock jumps, the time zone and DST change, the phone locks, sleeps and switches off, Deputy is
 * busy and the owner edits, switches off and runs tasks by hand. After every step it checks: a run time starts at most once,
 * only at one of the owner's times in the zone of the moment, never more than 30 minutes late, never while a blocker holds,
 * nothing is caught up, a switched-on task always has its next run queued, and the history stays within its limits.
 */
class ScheduleStateMachineTest {
  @get:Rule val tmp = TemporaryFolder()

  private val zones = listOf("Asia/Karachi", "Europe/London", "America/New_York", "Australia/Lord_Howe", "Pacific/Chatham", "UTC", "America/Sao_Paulo").map(ZoneId::of)

  private inner class Sim(val seed: Int) {
    val r = Random(seed)
    var wall: Instant = Instant.parse("2026-03-01T00:00:00Z").plusSeconds(r.nextLong(0, 300L * 86_400))
    var zone: ZoneId = zones.random(r)
    var locked = false
    var busy = false
    var serviceOn = true
    var keySet = true
    val schedules = linkedMapOf<String, Schedule>()
    /** WorkManager's unique work: one item per task, its due time. */
    val queue = linkedMapOf<String, Instant>()
    /** The zone each item was queued in. */
    val queuedIn = mutableMapOf<String, ZoneId>()
    val log = ScheduleLog(tmp.newFolder("s$seed"), { wall.toEpochMilli() })
    /** Scheduled starts: task id and due time. */
    val started = mutableListOf<Pair<String, Instant>>()
    /** Every fire that ran or skipped a run time. */
    val handled = mutableSetOf<Pair<String, Instant>>()
    var runs = 0

    val trace = mutableListOf<String>()
    private fun fail(what: String): Nothing = throw AssertionError("seed $seed at $wall in $zone: $what\n  last steps: " + trace.takeLast(12).joinToString("\n  "))

    fun randomSchedule(id: String) = Schedule(
      id, "Task $id", if (r.nextInt(6) == 0) "pay the electricity bill" else "check my alarms",
      if (r.nextInt(3) == 0) listOf(0, 1, 2, 3).random(r) else r.nextInt(0, 24), listOf(0, 15, 30, 45, 59).random(r),
      DayOfWeek.entries.shuffled(r).take(r.nextInt(1, 8)).toSet(), r.nextInt(5) != 0, wall.toEpochMilli(),
    )

    // Schedules.enqueue
    fun enqueue(s: Schedule, after: Instant?) {
      val next = if (after == null) s.nextRun(wall, zone) else s.nextAfter(after, wall, zone)
      if (next == null) queue.remove(s.id) else queue[s.id] = next
      queuedIn[s.id] = zone
    }

    // Schedules.save: REPLACE
    fun save(s: Schedule) {
      schedules[s.id] = s
      enqueue(s, null)
    }

    // Schedules.sync on start: KEEP
    fun sync() = schedules.values.forEach { if (it.id !in queue) enqueue(it, null) }

    // Schedules.fire
    fun fire(id: String, due: Instant) {
      trace += "fire $id $due at $wall in $zone"
      val s = schedules[id]?.takeIf { it.enabled } ?: return
      try {
        if (s.isRunTime(due, zone)) start(s, due)
      } finally {
        enqueue(s, due)
      }
      if (queue[id]?.let { it > wall && it > due } != true) fail("after the $due run, ${s.id}'s next run is ${queue[id]}")
    }

    // Schedules.start
    fun start(s: Schedule, due: Instant) {
      if (!handled.add(s.id to due)) fail("${s.id}'s $due run was handled twice")
      val blocker = ScheduledRun.blocker(serviceOn, keySet, busy, !locked)
      when (val b = ScheduledRun.begin(s, due.toEpochMilli(), wall.toEpochMilli(), zone, blocker) { _, _, _ -> "run${++runs}" }) {
        is Begin.Started -> {
          if (blocker != null) fail("started while blocked: $blocker")
          if (ScheduledRun.readsLikePayment(s.task)) fail("a payment-like task started on its schedule")
          val late = Duration.between(due, wall)
          if (late.isNegative || late.toMillis() > ScheduledRun.LATE_MS) fail("started ${late.toMinutes()} min after its time")
          if (started.any { it == s.id to due }) fail("${s.id}'s $due run started twice")
          started += s.id to due
          log.started(s.id, b.runId)
          if (r.nextBoolean()) log.ended(s.id, b.runId, RunResult(RunStatus.entries.random(r), "done ".repeat(r.nextInt(0, 100))))
        }
        is Begin.Failed -> {
          if (b.message.isBlank()) fail("a skip with no reason")
          log.skipped(s.id, b.message)
        }
      }
    }

    /** Time passes with the phone on; WorkManager fires what is due, a little late, or very late while dozing. */
    fun advance(by: Duration, live: Boolean = true) {
      val end = wall.plus(by)
      val before = queue.toMap()
      val beforeZones = queuedIn.toMap()
      while (true) {
        val (id, due) = queue.entries.filter { it.value <= end }.minByOrNull { it.value }?.toPair() ?: break
        queue.remove(id)
        val late = if (r.nextInt(8) == 0) r.nextLong(0, 90L * 60) else r.nextLong(0, 90)
        wall = maxOf(wall, due.plusSeconds(late))
        fire(id, due)
      }
      wall = maxOf(wall, end)
      // Liveness: with the clock and zone steady, every run time from the one queued on is handled (run or skipped), none lost.
      // Not after a boot: the time the phone was off gets one late skip at most, by design.
      // Nor for an item queued in another zone: a new-zone time before that stale slot is not run that day (ruling, Wave 17),
      // which is what keeps a flight from running the task twice in one local day.
      if (live) for ((id, first) in before) {
        val s = schedules[id]?.takeIf { it.enabled && beforeZones[id] == zone } ?: continue
        var t: Instant? = first
        while (t != null && t <= end.minusSeconds(90L * 60 + 1)) {
          if ((id to t) !in handled && s.isRunTime(t, zone)) fail("$id's $t run was neither run nor skipped")
          t = s.nextRun(t, zone)
        }
      }
    }

    fun check() {
      for (s in schedules.values) {
        if (s.enabled && s.id !in queue) fail("switched-on ${s.id} has nothing queued")
        if (!s.enabled && s.id in queue && queue[s.id]!! <= wall) fail("switched-off ${s.id} still due")
        val history = log.list(s.id, null, false)
        if (history.size > ScheduleLog.MAX) fail("${history.size} history lines")
        if (history.any { it.at < wall.toEpochMilli() - ScheduleLog.KEEP_MS - 1 }) fail("history older than 30 days")
        if (history.any { it.summary.length > ScheduleLog.SUMMARY_MAX && it.outcome != Outcome.SKIPPED }) fail("a long summary was kept")
      }
      if (started.size != started.toSet().size) fail("a run time started twice")
    }

    fun step() {
      val k = r.nextInt(20)
      trace += "step $k at $wall in $zone queue=$queue"
      when (k) {
        0 -> save(randomSchedule("t${schedules.size}"))
        1 -> schedules.values.randomOrNull(r)?.let { save(it.copy(enabled = !it.enabled)) }
        2 -> schedules.values.randomOrNull(r)?.let { save(it.copy(hour = r.nextInt(0, 24), name = "Edited")) }
        3 -> wall = wall.plus(Duration.ofMinutes(r.nextLong(-180, 180))) // the owner or the network sets the clock
        4 -> zone = zones.random(r) // travel, or the owner picks a zone
        5 -> locked = !locked
        6 -> busy = !busy
        7 -> serviceOn = r.nextInt(4) != 0
        8 -> keySet = r.nextInt(6) != 0
        9 -> { // switched off: nothing fires, then the boot sync and whatever is overdue fires once
          wall = wall.plus(Duration.ofMinutes(r.nextLong(1, 4 * 1440)))
          sync()
          advance(Duration.ZERO, live = false)
        }
        10 -> schedules.values.randomOrNull(r)?.let { s -> // Run now: not a scheduled run, so not counted against run times
          val blocker = ScheduledRun.blocker(serviceOn, keySet, busy, !locked)
          val b = ScheduledRun.begin(s, wall.toEpochMilli(), wall.toEpochMilli(), zone, blocker, byOwner = true) { _, _, _ -> "run${++runs}" }
          // The owner's tap starts any task, a payment-like one too, once nothing is in the way.
          if ((b is Begin.Started) != (blocker == null)) fail("Run now with blocker $blocker gave $b")
        }
        11 -> { schedules.keys.randomOrNull(r)?.let { schedules.remove(it); queue.remove(it); log.delete(it) } }
        else -> advance(Duration.ofMinutes(r.nextLong(1, if (r.nextBoolean()) 120 else 3 * 1440)))
      }
      check()
    }
  }

  @Test fun eachRunTimeRunsAtMostOnceOnTimeAndNothingIsCaughtUp() {
    for (seed in 1..300) {
      val sim = Sim(seed)
      repeat(3) { sim.save(sim.randomSchedule("t$it")) }
      repeat(150) { sim.step() }
    }
  }
}
