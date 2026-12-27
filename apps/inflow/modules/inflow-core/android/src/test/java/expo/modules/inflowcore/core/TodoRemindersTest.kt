package expo.modules.inflowcore.core

import java.io.File
import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TodoRemindersTest {
  private val karachi = ZoneId.of("Asia/Karachi")
  private fun at(s: String, zone: ZoneId = karachi) = LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli()

  /** The phone: open to-dos, the armed time, and each run as TodoAlarm.run does it. */
  private inner class Phone(var zone: ZoneId = karachi) {
    val todos = LinkedHashMap<Long, Long>()
    var armedFor: Long? = null
    private var savedIn = zone

    fun run(now: String): List<Long> {
      if (savedIn != zone) todos.replaceAll { _, due -> TodoReminders.moved(due, savedIn, zone) ?: due }
      savedIn = zone
      val t = at(now, zone)
      val open = todos.map { (id, due) -> OpenTodo(id, "t$id", due) }.filter { it.dueAt >= minOf(armedFor ?: t, t) }
      val plan = TodoReminders.plan(open, armedFor, t, zone)
      armedFor = plan.next
      return plan.ring.map { it.id }
    }
  }

  @Test fun aTimedToDoRingsOnceAtItsExactTime() {
    val p = Phone()
    p.todos[1] = at("2027-01-09T15:00")
    assertEquals(emptyList<Long>(), p.run("2026-12-27T17:00"))
    assertEquals(at("2027-01-09T15:00"), p.armedFor)
    assertEquals(emptyList<Long>(), p.run("2027-01-09T14:59"))
    assertEquals(listOf(1L), p.run("2027-01-09T15:00"))
    assertEquals(emptyList<Long>(), p.run("2027-01-09T15:00"))
    assertNull(p.armedFor)
  }

  @Test fun aDayWithNoTimeRingsOnceThatMorningAtTheSummarysHourNotAt2359() {
    for (due in listOf(at("2026-12-30T23:59"), at("2026-12-31T00:00") - 1)) {   // as Inflow writes a day, and as Nexus does
      assertTrue(TodoReminders.allDay(due, karachi))
      val p = Phone()
      p.todos[1] = due
      p.run("2026-12-27T17:00")
      assertEquals(at("2026-12-30T08:00"), p.armedFor)
      assertEquals(listOf(1L), p.run("2026-12-30T08:07"))   // the inexact alarm comes a little late
      assertEquals(emptyList<Long>(), p.run("2026-12-30T23:59"))
    }
    assertFalse(TodoReminders.allDay(at("2026-12-30T23:58"), karachi))
  }

  @Test fun aDayAddedInTheEveningForTodayDoesNotRing() {
    val p = Phone()
    p.todos[1] = at("2026-12-28T10:00")
    p.run("2026-12-27T07:00")
    p.todos[2] = at("2026-12-27T23:59")
    p.todos[3] = at("2026-12-27T18:00")   // a timed one already past
    assertEquals(emptyList<Long>(), p.run("2026-12-27T19:00"))
    assertEquals(at("2026-12-28T10:00"), p.armedFor)
    assertEquals(listOf(1L), p.run("2026-12-28T10:00"))
  }

  @Test fun aDoneOrDeletedToDoNeverRingsAndAMovedOneRingsAtItsNewTime() {
    val p = Phone()
    p.todos[1] = at("2026-12-28T10:00")
    p.todos[2] = at("2026-12-28T10:00")
    p.run("2026-12-27T17:00")
    p.todos.remove(1L)   // done or deleted: the store lists only open ones
    p.todos[2] = at("2026-12-28T12:00")
    assertEquals(emptyList<Long>(), p.run("2026-12-28T10:00"))
    assertEquals(listOf(2L), p.run("2026-12-28T12:00"))
  }

  @Test fun aPhoneThatWasOffRingsATimedOneForADayAndADayOneOnlyWhileTheMorningSummaryWouldStillCome() {
    fun afterOff(now: String) = Phone().let { p ->
      p.todos[1] = at("2026-12-28T10:00")
      p.todos[2] = at("2026-12-28T23:59")
      p.run("2026-12-27T17:00")
      p.run(now)
    }
    assertEquals(listOf(1L, 2L), afterOff("2026-12-28T10:30"))
    assertEquals(listOf(1L), afterOff("2026-12-28T20:00"))
    assertEquals(emptyList<Long>(), afterOff("2026-12-29T10:01"))
  }

  @Test fun aNewTimeZoneKeepsTheDayOfADayToDoAndTheMomentOfATimedOne() {
    for (city in listOf("Asia/Tokyo", "Europe/London", "America/Los_Angeles")) {
      val there = ZoneId.of(city)
      val p = Phone()
      p.todos[1] = at("2026-12-30T23:59")
      p.todos[2] = at("2026-12-31T00:00") - 1
      p.todos[3] = at("2027-01-09T15:00")
      p.run("2026-12-27T17:00")
      p.zone = there
      p.run("2026-12-28T12:00")
      assertEquals(city, at("2026-12-30T23:59", there), p.todos[1])
      assertEquals(city, at("2026-12-31T00:00", there) - 1, p.todos[2])
      assertEquals(city, at("2027-01-09T15:00"), p.todos[3])
      assertEquals(city, at("2026-12-30T08:00", there), p.armedFor)
      assertEquals(city, listOf(1L, 2L), p.run("2026-12-30T08:00"))
      assertEquals(city, at("2027-01-09T15:00"), p.armedFor)
    }
  }

  // The alarm needs a device, so its wiring is pinned in the source.
  @Test fun everyChangeToTheToDosAndEveryStartArmsTheAlarmAndTheNotificationHoldsNoTitle() {
    fun src(f: String) = File("src/main/java/expo/modules/inflowcore/$f").also { assertTrue(it.isFile) }.readText()
    val module = src("InflowCoreModule.kt")
    for ((fn, call) in listOf("setTodoDone" to "closed", "addTodo" to "rearm", "updateTodo" to "closed", "deleteTodo" to "closed")) {
      assertTrue(fn, module.substringAfter("Function(\"$fn\")").substringBefore("\n    }\n").contains(if (call == "closed") "TodoAlarm.closed(context, id)" else "TodoAlarm.rearm(context)"))
    }
    assertTrue(src("android/StoreHolder.kt").substringAfter("fun heartbeat(").substringBefore("\n  }\n").contains("TodoAlarm.rearm(app)"))
    assertTrue(src("android/AddTodoActivity.kt").contains("TodoAlarm.rearm(applicationContext)"))
    assertEquals(2, Regex("TodoAlarm\\.rearm\\(ctx\\)").findAll(src("android/AiRunner.kt")).count())
    val alarm = src("android/TodoAlarm.kt")
    assertFalse("only the count and the time may reach the notification", Regex("(it|todo|due\\w*|ring)(\\[0\\]|\\.first\\(\\))?\\.text").containsMatchIn(alarm))
    // One notification for each to-do, so finishing one leaves the reminders of the others.
    assertTrue(alarm.contains("plan.ring.forEachIndexed { i, todo -> post(ctx, todo, zone, silent = i > 0) }"))
    assertTrue(alarm.contains("manager.notify(tag(todo.id), 0, b.build())") && alarm.contains("NotificationManagerCompat.from(ctx).cancel(tag(id), 0)"))
    assertTrue(alarm.contains("private fun tag(id: Long) = \"todo:\$id\""))
    assertFalse(alarm.contains("setExact") || alarm.contains("setAlarmClock"))
  }
}
