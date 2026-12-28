package expo.modules.strongroomvault.android

import expo.modules.strongroomvault.core.FixReminder
import java.io.File
import java.time.Duration
import java.time.Instant
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** When to remind is tested in the core (FixReminderTest). This is what is stored, what the phone is asked to do, and, from the source as KeptPasswordWiringTest does, where it is hooked in. */
class FixRemindersTest {
  private val some = FixReminder(minute = 1215, last = Instant.ofEpochMilli(1_935_000_000_123), nothingLeft = true)

  @Test fun offUntilSwitchedOnAndNothingStaysBehindWhenSwitchedOff() {
    val p = MemoryPrefs()
    val prefs = FixReminderPrefs(p)
    assertNull(prefs.load())
    prefs.save(some)
    assertEquals(some, prefs.load())
    prefs.save(null)
    assertNull(prefs.load())
    assertEquals(emptyMap<String, Any?>(), p.data)
  }

  // These settings can be read while the vault is locked.
  @Test fun theSettingsHoldATimeADayAndAYesOrNoOnly() {
    val p = MemoryPrefs()
    FixReminderPrefs(p).save(some)
    assertEquals(mapOf<String, Any?>("fixReminderMinute" to 1215, "fixReminderLast" to 1_935_000_000_123, "fixReminderNothingLeft" to true), p.data)
  }

  private val prefs = MemoryPrefs()
  private var now = ZonedDateTime.parse("2031-05-01T20:15:00+01:00[Europe/London]")
  private val asked = mutableListOf<String>()
  private var onShow = {}

  private val reminder = DailyReminder(FixReminderPrefs(prefs), object : ReminderPhone {
    override fun show() {
      asked += "show"
      onShow()
    }
    override fun clear() { asked += "clear" }
    override fun wake(after: Duration) { asked += "wake ${after.toHours()}" }
    override fun sleep() { asked += "sleep" }
  }, { now })

  private fun asks(does: () -> Unit): List<String> {
    asked.clear()
    does()
    return asked.toList()
  }

  // A killed app must find that it has reminded, or it does it twice.
  @Test fun theReminderIsOnDiskBeforeItShows() {
    assertEquals(listOf("wake 24"), asks { reminder.set(true) })
    now = now.plusDays(1)
    prefs.committed = false
    var shown = false
    onShow = {
      shown = true
      assertTrue("written, not only queued", prefs.committed)
      assertEquals(now.toInstant(), FixReminderPrefs(prefs).load()!!.last)
    }
    assertEquals(listOf("show", "wake 24"), asks { reminder.check() })
    assertTrue(shown)
    assertEquals(listOf("wake 24"), asks { reminder.check() })
  }

  @Test fun whenNothingIsLeftTheJobAndTheNotificationGo() {
    reminder.set(true)
    assertEquals(listOf("sleep", "clear"), asks { reminder.refresh { true } })
    now = now.plusDays(3)
    assertEquals(listOf("sleep", "clear"), asks { reminder.check() })
    assertEquals("a weak password was saved: from tomorrow", listOf("wake 24"), asks { reminder.refresh { false } })
  }

  @Test fun switchingItOffDropsTheJobAndTheNotification() {
    reminder.set(true)
    assertEquals(listOf("sleep", "clear"), asks { reminder.set(false) })
    assertEquals(emptyList<String>(), asks { reminder.refresh { error("the vault is not read while it is off") } })
    assertEquals(emptyList<String>(), asks { reminder.opened() })
  }

  @Test fun openingTheListTakesTheNotificationAway() {
    reminder.set(true)
    now = now.plusDays(1).minusHours(2)
    assertEquals(listOf("clear", "wake 24"), asks { reminder.opened() })
  }

  private fun source(path: String) = File("src/main/java/expo/modules/strongroomvault/$path").also { assertTrue("${it.absolutePath} not found", it.isFile) }.readText()

  private fun String.part(from: String, to: String): String {
    assertTrue("$from not found", from in this)
    return substringAfter(from).substringBefore(to)
  }

  private val reminders = source("android/FixReminders.kt")

  // It shows on a lock screen.
  @Test fun theNotificationSaysTheSameWhateverIsInTheVault() {
    val note = reminders.part("Notification.Builder(context, CHANNEL)", ".build()")
    assertTrue(".setContentTitle(\"Your five passwords for today are ready.\")" in note)
    for (more in listOf("setContentText", "setStyle", "setSubText", "setTicker", "setNumber", "setExtras", "addExtras", "$")) assertFalse(more, more in note)
    assertTrue("a paired watch is not this phone", ".setLocalOnly(true)" in note)
    assertTrue("NotificationChannel(CHANNEL, \"Daily password reminder\", NotificationManager.IMPORTANCE_DEFAULT)" in reminders)
  }

  @Test fun theReminderNeverOpensTheVaultAndLogsNothing() {
    for (use in listOf("VaultHolder.get(", "contents()", "import expo.modules.strongroomvault.core.Vault", "Log.", "println")) assertFalse(use, use in reminders)
  }

  @Test fun itIsSetAgainWhenStrongroomStartsAndAfterEveryUnlockAndChange() {
    val holder = source("android/VaultHolder.kt")
    assertTrue("FixReminders.check(ctx)" in holder.part("fun get(context: Context): Vault", "fun sync("))
    assertTrue("refreshReminder(context, v)" in holder.part("private fun rebuildIndex(", "/** Password check with"))
    assertTrue("Fixes.nothingLeft(" in holder.part("private fun refreshReminder(", "\n  }\n"))
  }

  // Whoever holds the notification can only do what its tap does, and what opens is what the icon opens: the unlock screen.
  @Test fun theTapCarriesNothingAndGoesToThePrivateActivity() {
    assertTrue("PendingIntent.getActivity(context, 0, Intent(context, OpenFixesActivity::class.java), PendingIntent.FLAG_IMMUTABLE)" in reminders)
    assertEquals(1, reminders.split("PendingIntent.get").size - 1)
    val open = source("android/OpenFixesActivity.kt")
    assertTrue("packageManager.getLaunchIntentForPackage(packageName)?.let(::startActivity)" in open)
    for (use in listOf("Extra", "getIntent", " intent.", "setData", "setAction", "VaultHolder", "unlock(")) {
      assertFalse(use, use in open)
      assertFalse(use, use in reminders.part("private fun show(", "private fun store("))
    }
  }

  @Test fun openingTheListCountsAsTheDaysReminder() {
    assertTrue("FixReminders.opened(context)" in source("StrongroomVaultModule.kt").part("AsyncFunction(\"fixToday\")", "Function(\"skipFix\")"))
  }
}
