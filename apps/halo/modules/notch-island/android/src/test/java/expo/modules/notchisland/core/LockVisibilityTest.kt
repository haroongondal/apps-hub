package expo.modules.notchisland.core

import org.junit.Assert.assertEquals
import org.junit.Test

class LockVisibilityTest {
  private val secret = LockVisibility.SECRET
  private val private = LockVisibility.PRIVATE
  private val public = LockVisibility.PUBLIC
  private val none = LockVisibility.NO_OVERRIDE

  // A message the app marks public, in a channel the owner set to "don't show on the lock screen", peeked and rang with full text.
  @Test fun theOwnersChannelSettingWinsWhenItIsStricter() {
    assertEquals(secret, LockVisibility.effective(public, secret))
    assertEquals(private, LockVisibility.effective(public, private))
    assertEquals(secret, LockVisibility.effective(private, secret))
  }

  @Test fun theChannelSettingNeverLoosensTheAppsOwn() {
    assertEquals(secret, LockVisibility.effective(secret, public))
    assertEquals(private, LockVisibility.effective(private, public))
  }

  @Test fun noOverrideKeepsTheAppsOwn() {
    for (v in listOf(secret, private, public)) assertEquals(v, LockVisibility.effective(v, none))
  }

  @Test fun anUnreadRankingOrAnUnknownValueFailsClosed() {
    assertEquals(private, LockVisibility.effective(public, null))
    assertEquals(secret, LockVisibility.effective(secret, null))
    assertEquals(private, LockVisibility.effective(7, none))
    assertEquals(secret, LockVisibility.effective(-5, none))
    assertEquals(private, LockVisibility.effective(public, 42))
    assertEquals(secret, LockVisibility.effective(public, -2))
  }
}
