package expo.modules.notchisland.core

import org.junit.Assert.assertEquals
import org.junit.Test

// The alarm card took its title by the lock state when the alarm was posted, so a private alarm that started ringing on an
// unlocked phone kept its own title on the pill after the phone locked. Both titles are kept now and the lock is read at bind.
class AlarmCardLockTest {
  private val ringing = AlarmSnapshot("k", "Take Sertraline", 0, 0, 0, 1, lockedTitle = "Alarm")

  @Test fun aPrivateTitleTakenWhileUnlockedIsNotShownOnceThePhoneLocks() {
    assertEquals("Alarm", AlarmCard.shownTitle(ringing, locked = true))
    assertEquals("a lock that cannot be read counts as locked", "Alarm", AlarmCard.shownTitle(ringing, locked = null))
    assertEquals("Take Sertraline", AlarmCard.shownTitle(ringing, locked = false))
  }

  @Test fun eachVisibilityKeepsItsOwnTitleForTheUnlockedPhoneAndItsPublicOneForTheLockScreen() {
    assertEquals("Wake up" to "Wake up", AlarmCard.titles(LockVisibility.PUBLIC, "Wake up", null))
    assertEquals("Take Sertraline" to "Reminder", AlarmCard.titles(LockVisibility.PRIVATE, "Take Sertraline", "Reminder"))
    assertEquals("a private alarm with no public title says Alarm", "Take Sertraline" to "Alarm", AlarmCard.titles(LockVisibility.PRIVATE, "Take Sertraline", null))
    assertEquals("Alarm" to "Alarm", AlarmCard.titles(LockVisibility.SECRET, "Take Sertraline", "Reminder"))
  }
}
