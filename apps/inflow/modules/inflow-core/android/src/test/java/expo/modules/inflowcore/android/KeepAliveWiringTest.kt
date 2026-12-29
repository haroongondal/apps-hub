package expo.modules.inflowcore.android

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// P11 "Inflow keeps listening": the glue needs a device, so this pins its source text (the decision has its own tests in KeepAliveTest and BillRemindersTest).
class KeepAliveWiringTest {
  private val src = File("src/main/java/expo/modules/inflowcore")   // Gradle runs module unit tests from the module's android/ folder

  private fun text(name: String) = File(src, name).also { assertTrue("$name not found from ${File(".").absoluteFile}", it.isFile) }.readLines().filterNot { it.trimStart().startsWith("//") || it.trimStart().startsWith("*") || it.trimStart().startsWith("/*") }.joinToString("\n")

  @Test fun theKeepAliveIsInexactExplicitArmedAgainInFinallyAndPostsNothing() {
    val t = text("android/KeepAliveAlarm.kt")
    assertTrue(t.contains("setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, KeepAlive.nextAt(System.currentTimeMillis()), pi)"))
    assertTrue(!t.contains("setExact") && !t.contains("setAlarmClock") && !t.contains("SCHEDULE_EXACT") && !t.contains("setRepeating"))
    assertTrue(t.contains("Intent(ctx, KeepAliveReceiver::class.java)"))
    val fire = t.substringAfter("internal fun fire").substringBefore("class KeepAliveReceiver")
    assertTrue(fire.substringAfter("finally {").contains("arm(ctx)"))
    // Ruling: no notification of its own (the in-app "lost its connection" notice already exists).
    assertTrue("the keep-alive posts nothing", !Regex("Notification(Compat)?\\.Builder|\\.notify\\(|Notifier\\.").containsMatchIn(t))
    val r = t.substringAfter("class KeepAliveReceiver")
    assertTrue(r.contains("goAsync()") && r.contains("KeepAliveAlarm.fireExecutor.execute") && r.indexOf("KeepAliveAlarm.fire(app)") < r.indexOf("pending.finish()"))
  }

  @Test fun eachActionGoesThroughTheDecisionAndTheExistingOneShotEntryPoints() {
    val fire = text("android/KeepAliveAlarm.kt").substringAfter("internal fun fire").substringBefore("class KeepAliveReceiver")
    assertTrue(fire.contains("KeepAlive.decide("))
    assertTrue(fire.contains("if (KeepAlive.Action.REBIND in actions) InflowListener.rebind(ctx)"))
    assertTrue(fire.contains("if (KeepAlive.Action.GMAIL in actions) waits += GmailSync.runSoon(ctx)"))
    assertTrue(fire.contains("if (KeepAlive.Action.AI in actions) waits += AiRunner.runIfDueSoon(ctx)"))
    assertTrue("the wait is bounded", fire.contains("w.get(maxOf(deadline - System.currentTimeMillis(), 0L), TimeUnit.MILLISECONDS)") && fire.contains("KeepAlive.WAIT_MS"))
    // No direct sync, no "Send now": both one-shots coalesce with a run that is waiting and are refused while one is running.
    assertTrue(!fire.contains("GmailSync.sync(") && !fire.contains("runNow(") && !fire.contains("execute("))
    val gmail = text("android/GmailSync.kt").substringAfter("fun runSoon(").substringBefore("fun scheduledReady(")
    assertTrue(gmail, gmail.contains("schedule(ctx, 0)") && gmail.contains("return executor.submit {}"))
    val ai = text("android/AiRunner.kt").substringAfter("fun runIfDueSoon(").substringBefore("fun runNow(")
    assertTrue(ai, ai.contains("runIfDue(ctx)") && ai.contains("return executor.submit {}"))
  }

  @Test fun theHeartbeatArmsTheKeepAliveAndTheBillReminders() {
    val beat = text("android/StoreHolder.kt").substringAfter("fun heartbeat").substringBefore("fun storeError")
    assertTrue(beat.contains("KeepAliveAlarm.rearm(app)") && beat.contains("BillReminderAlarm.rearm(app)"))
  }

  @Test fun billRemindersAreRememberedWhenSetAndForgottenWhenFired() {
    val n = text("android/SuggestionNotifier.kt")
    assertTrue(n.contains("BillReminderAlarm.set(ctx, store, s.id, s.title, settings.bankApp, p.at)"))
    assertTrue("the shortcut is gone", !File(src, "android/SuggestionNotifier.kt").readText().contains("shortcut: reminders are lost on reboot"))
    assertTrue("only BillReminderAlarm sets a bill alarm", !n.contains("AlarmManager"))
    val r = text("android/SuggestionReminderReceiver.kt")
    assertTrue(r.indexOf("SuggestionNotifier.remindNow(") in 0 until r.indexOf("BillReminderAlarm.forget(app, id)"))
    assertTrue(r.contains("goAsync()"))
    val a = text("android/BillReminderAlarm.kt")
    assertTrue(a.contains("setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)") && !a.contains("setExact") && !a.contains("setAlarmClock"))
    assertTrue("one alarm per suggestion, replaced when set again", a.contains("PendingIntent.getBroadcast(ctx, id.toInt(), i, FLAGS)"))
    assertTrue(a.contains("Intent(ctx, SuggestionReminderReceiver::class.java)"))
    assertTrue("a gone suggestion is not armed", a.substringAfter("fun rearmNow").contains("suggestions.get(r.id)?.let"))
    assertEquals(1, Regex("setAndAllowWhileIdle").findAll(a).count())
    val rang = a.substringAfter("fun forget(").substringBefore("fun rearm(")
    assertTrue("Jarvis still knows the bill was reminded, not paid", rang.contains("store.setMeta(BillReminders.RUNG_META, BillReminders.rung(store.meta(BillReminders.RUNG_META), it))"))
  }
}
