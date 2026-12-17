package expo.modules.inflowcore.core

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import kotlin.random.Random
import org.junit.Test

/**
 * Seeded state machine of medicine reminders as MedicineReminders drives them: an inexact alarm (minutes late, or hours late
 * while the phone is off) runs Medicines.tick, the owner taps Taken, Skip or Snooze on a reminder or marks a dose in the app,
 * adds, edits, stops and deletes medicines, and the phone's time zone changes, across daylight-saving changes. Every owner
 * action is followed by a tick, as act() and rearm() do.
 *
 * After every tick: a reminder is only for a dose that is due, still in its window, on the schedule and not marked; one dose is
 * reminded once plus once per snooze granted, never more; one local slot (medicine, date, minute) never fires at two instants;
 * a taken or skipped dose is never turned into missed; at most three snoozes per dose. Where nothing disturbed the schedule
 * (no edit of that medicine and no time zone change in the day before the dose): the first tick at or after the dose and inside
 * its window reminds it, every dose whose window ended is in the log, and the next alarm is never after the next dose.
 */
class MedicineRemindersStateMachineTest {
  private val zones = listOf("Asia/Karachi", "Europe/London", "America/New_York", "Australia/Lord_Howe", "Pacific/Chatham", "Australia/Sydney", "America/St_Johns").map(ZoneId::of)
  private val starts = listOf("2026-03-06", "2026-03-27", "2026-04-03", "2026-10-02", "2026-10-23", "2026-10-30", "2026-06-15").map(LocalDate::parse)
  private val clock = listOf("00:00", "00:30", "01:00", "01:30", "02:00", "02:15", "02:30", "03:00", "08:00", "12:00", "21:45", "23:30", "23:59").map(LocalTime::parse)
  private val min = 60_000L
  private val hour = 60 * min
  private val day = 24 * hour

  private class Sim(val seed: Int) {
    val trace = ArrayList<String>()
    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(14).joinToString("\n  "))
  }

  // The oracle's own schedule: a time skipped by a clock change falls at the change, one that happens twice at the earlier offset.
  private fun dueTimes(m: Medicine, from: Long, to: Long, zone: ZoneId): List<Long> {
    if (!m.active) return emptyList()
    val out = sortedSetOf<Long>()
    var d = maxOf(Instant.ofEpochMilli(from).atZone(zone).toLocalDate().minusDays(1), m.startDay)
    val last = Instant.ofEpochMilli(to).atZone(zone).toLocalDate().plusDays(1)
    while (!d.isAfter(last) && (m.endDay == null || !d.isAfter(m.endDay))) {
      if (d.dayOfWeek in m.days) for (t in m.times) {
        val local = LocalDateTime.of(d, t)
        val offsets = zone.rules.getValidOffsets(local)
        val at = if (offsets.isEmpty()) zone.rules.getTransition(local).instant.toEpochMilli() else local.atOffset(offsets.minByOrNull { -it.totalSeconds }!!).toInstant().toEpochMilli()
        if (at in from until to) out += at
      }
      d = d.plusDays(1)
    }
    return out.toList()
  }

  private fun windowEnd(m: Medicine, due: Long, zone: ZoneId) = dueTimes(m, due + 1, due + Medicines.WINDOW_MS, zone).firstOrNull() ?: (due + Medicines.WINDOW_MS)

  private fun randomMedicine(r: Random, start: LocalDate): Medicine {
    val times = clock.shuffled(r).take(1 + r.nextInt(3)).sorted()
    val days = if (r.nextInt(10) < 7) DayOfWeek.values().toSet() else DayOfWeek.values().filter { r.nextBoolean() }.toSet().ifEmpty { setOf(DayOfWeek.MONDAY) }
    val end = if (r.nextInt(6) == 0) start.plusDays(r.nextLong(1, 6)) else null
    return Medicine(0, "M", "1", times, days, start.plusDays(r.nextLong(-1, 2)), end)
  }

  private fun play(seed: Int) {
    val r = Random(seed)
    val sim = Sim(seed)
    val store = MemoryMedicineStore()
    var zone = zones[r.nextInt(zones.size)]
    val startDay = starts[r.nextInt(starts.size)]
    var now = startDay.atTime(r.nextInt(24), r.nextInt(60)).atZone(zone).toInstant().toEpochMilli()
    val testStart = now
    var lastTick = now
    var alarm: Long? = null
    var zoneChangedAt = Long.MIN_VALUE / 2
    val editedAt = HashMap<Long, Long>()
    val reminded = HashMap<Pair<Long, Long>, Int>() // tick reminders per dose
    val snoozed = HashMap<Pair<Long, Long>, Int>() // snoozes granted per dose
    val slotAt = HashMap<Triple<Long, LocalDate, Int>, Long>() // local slot of a reminder -> its instant
    val shown = LinkedHashMap<Pair<Long, Long>, Long>() // reminders on screen -> their window end

    fun disturbedSince(id: Long) = maxOf(zoneChangedAt, editedAt[id] ?: Long.MIN_VALUE / 2)

    fun tick() {
      val before = store.marks.toMap()
      val prev = lastTick
      val plan = Medicines.tick(store, now, zone)
      lastTick = now
      alarm = plan.nextAlarm
      sim.trace += "tick ${Instant.ofEpochMilli(now)} ${zone.id}: notify ${plan.notify.map { it.medicineId to Instant.ofEpochMilli(it.dueAt) }} missed ${plan.missed.size} next ${plan.nextAlarm?.let(Instant::ofEpochMilli)}"
      for ((k, v) in before) if (v.status != Medicines.MISSED && store.marks[k] != v) sim.fail("a ${v.status} dose changed to ${store.marks[k]}")
      for (mk in plan.missed) {
        if (before[mk.medicineId to mk.dueAt]?.let { it.status != Medicines.MISSED } == true) sim.fail("a marked dose was logged missed")
        if (mk.dueAt >= now) sim.fail("a dose not yet due was logged missed: $mk")
      }
      for (d in plan.notify) {
        val key = d.medicineId to d.dueAt
        val m = store.get(d.medicineId) ?: sim.fail("a reminder for a deleted medicine")
        if (!m.active) sim.fail("a reminder for a stopped medicine")
        if (d.dueAt > now || now >= d.windowEnd) sim.fail("a reminder outside its window: due ${Instant.ofEpochMilli(d.dueAt)} end ${Instant.ofEpochMilli(d.windowEnd)}")
        if (d.dueAt !in dueTimes(m, d.dueAt, d.dueAt + 1, zone)) sim.fail("a reminder for a dose not on the schedule")
        if (before.containsKey(key)) sim.fail("a reminder for a dose already logged ${before[key]}")
        val n = (reminded[key] ?: 0) + 1
        reminded[key] = n
        if (n > 1 + (snoozed[key] ?: 0)) sim.fail("dose $key reminded $n times with ${snoozed[key] ?: 0} snoozes")
        val local = Instant.ofEpochMilli(d.dueAt).atZone(zone)
        val slot = Triple(d.medicineId, local.toLocalDate(), local.hour * 60 + local.minute)
        val first = slotAt.getOrPut(slot) { d.dueAt }
        if (first != d.dueAt) sim.fail("slot $slot fired at ${Instant.ofEpochMilli(first)} and again at ${Instant.ofEpochMilli(d.dueAt)}")
        shown[key] = d.windowEnd
      }
      plan.missed.forEach { shown.remove(it.medicineId to it.dueAt) }
      shown.entries.removeAll { it.value <= now }
      if (plan.state.snoozes.any { it.count > Medicines.MAX_SNOOZES }) sim.fail("more than three snoozes")
      if (plan.nextAlarm != null && plan.nextAlarm <= now) sim.fail("the next alarm is not in the future")

      for (m in store.medicines().filter { it.active }) {
        // The first tick at or after a dose, inside its window, reminds it.
        for (due in dueTimes(m, maxOf(prev + 1, m.createdAt), now + 1, zone)) {
          if (disturbedSince(m.id) > due - day || due < testStart) continue
          val end = windowEnd(m, due, zone)
          if (now < end && !before.containsKey(m.id to due) && plan.notify.none { it.medicineId == m.id && it.dueAt == due }) {
            sim.fail("dose ${m.id} at ${Instant.ofEpochMilli(due)} was due at this tick but not reminded")
          }
        }
        // Every dose whose window ended is in the log.
        for (due in dueTimes(m, maxOf(prev - Medicines.WINDOW_MS, m.createdAt, testStart), now, zone)) {
          if (disturbedSince(m.id) > due - day) continue
          val end = windowEnd(m, due, zone)
          if (end in (prev + 1)..now && !store.marks.containsKey(m.id to due)) sim.fail("dose ${m.id} at ${Instant.ofEpochMilli(due)} ended unlogged")
        }
        // The alarm comes no later than the next dose.
        if (zoneChangedAt <= now - Medicines.SLOT_KEEP_MS) {
          val next = dueTimes(m, maxOf(now + 1, m.createdAt), now + 7 * day, zone).firstOrNull()
          if (next != null && (plan.nextAlarm == null || plan.nextAlarm > next)) sim.fail("the next alarm ${plan.nextAlarm?.let(Instant::ofEpochMilli)} is after dose ${m.id} at ${Instant.ofEpochMilli(next)}")
        }
      }
    }

    // Time passes; the alarm goes off along the way, a little late (inexact), unless the phone is off.
    fun advance(to: Long, phoneOn: Boolean = true) {
      while (phoneOn) {
        val a = alarm ?: break
        val fire = maxOf(a, now) + r.nextLong(0, 15 * min)
        if (fire > to) break
        now = fire
        tick()
      }
      now = maxOf(now, to)
    }

    repeat(2) { store.insert(randomMedicine(r, startDay).copy(createdAt = now)) }
    tick()
    repeat(260) {
      when (r.nextInt(20)) {
        in 0..6 -> advance(now + r.nextLong(1, 6 * hour))
        7 -> { advance(now + r.nextLong(1, 40 * hour), phoneOn = false); sim.trace += "boot"; tick() }
        8, 9 -> { // the app opens
          advance(now + r.nextLong(0, 2 * hour)); tick()
        }
        10, 11, 12 -> shown.keys.toList().takeIf { it.isNotEmpty() }?.random(r)?.let { (id, due) ->
          advance(now + r.nextLong(0, 30 * min))
          when (r.nextInt(3)) {
            0, 1 -> {
              val s = if (r.nextBoolean()) Medicines.TAKEN else Medicines.SKIPPED
              sim.trace += "reminder $s $id ${Instant.ofEpochMilli(due)}"
              Medicines.markFromReminder(store, id, due, s, now, zone)
              shown.remove(id to due)
            }
            else -> {
              val at = Medicines.snooze(store, id, due, now, zone)
              sim.trace += "snooze $id ${Instant.ofEpochMilli(due)} -> ${at?.let(Instant::ofEpochMilli)}"
              if (at != null) {
                snoozed[id to due] = (snoozed[id to due] ?: 0) + 1
                shown.remove(id to due)
                if (at >= (shown[id to due] ?: Long.MAX_VALUE)) sim.fail("a snooze past the window")
              }
            }
          }
          tick()
        }
        13 -> store.medicines().filter { it.active }.randomOrNull(r)?.let { m -> // marked in the app, up to an hour early
          val due = dueTimes(m, now - day, now + 2 * hour, zone).randomOrNull(r) ?: return@let
          val s = if (r.nextBoolean()) Medicines.TAKEN else Medicines.SKIPPED
          val err = Medicines.markFromApp(store, m.id, due, s, now, zone)
          sim.trace += "app $s ${m.id} ${Instant.ofEpochMilli(due)}: $err"
          if (err == null) shown.remove(m.id to due)
          tick()
        }
        14 -> if (store.meds.size < 5) {
          val id = store.insert(randomMedicine(r, Instant.ofEpochMilli(now).atZone(zone).toLocalDate()).copy(createdAt = now))
          sim.trace += "add $id ${store.get(id)!!.times}"
          tick()
        }
        15 -> store.medicines().filter { it.active }.randomOrNull(r)?.let { m ->
          val times = clock.shuffled(r).take(1 + r.nextInt(3)).sorted()
          store.update(m.copy(times = times))
          editedAt[m.id] = now
          sim.trace += "edit ${m.id} $times"
          tick()
        }
        16 -> store.medicines().randomOrNull(r)?.let { m ->
          if (r.nextBoolean()) store.stop(m.id) else store.delete(m.id)
          shown.keys.removeAll { it.first == m.id }
          sim.trace += "stop or delete ${m.id}"
          tick()
        }
        17 -> {
          zone = zones[r.nextInt(zones.size)]
          zoneChangedAt = now
          sim.trace += "zone ${zone.id}"
          tick()
        }
        else -> advance(now + r.nextLong(1, 20 * min))
      }
    }
  }

  @Test fun remindersFireOncePerDoseAndNoDoseIsLostAcrossClockChanges() {
    for (seed in 1..300) play(seed)
  }
}
