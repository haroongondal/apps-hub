package expo.modules.strongroomvault.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The 15-minute download job runs only while it can do something; otherwise it is a wake-up for nothing. */
class SyncBackgroundJobTest {
  private val fast = KdfParams(1024, 1, 1)
  private val password = "correct horse battery staple".toCharArray()
  private val newPassword = "a brand new master password".toCharArray()
  private val recoveryKey = ByteArray(20) { (it + 1).toByte() }
  private val w = FakeWorker()

  @Before fun lowerKdfFloor() {
    KdfParams.testFloor = fast
  }

  @After fun clearKdfFloor() {
    KdfParams.testFloor = null
  }

  @Test fun offAndWaitingForSetupKeepNoJob() {
    val p = TestPhone(w.t)
    p.vault.setUp(password, recoveryKey, fast)
    assertFalse(p.session.keepsBackgroundJob)
    w.offline = true
    assertThrows(SyncOfflineError::class.java) { p.session.enable(SETUP_TOKEN, password, recoveryKey) }
    assertEquals(SyncMode.PENDING_SETUP, p.settings.state.mode)
    assertFalse(p.session.keepsBackgroundJob)
    w.offline = false
    p.session.enable(SETUP_TOKEN, password, recoveryKey)
    assertTrue(p.session.keepsBackgroundJob)
  }

  @Test fun aRefusedTokenDropsTheJobUntilSignIn() {
    val a = TestPhone(w.t)
    a.vault.setUp(password, recoveryKey, fast)
    a.vault.put(null, testLogin("Bank"))
    val ak = a.session.enable(SETUP_TOKEN, password, recoveryKey)!!
    val b = TestPhone(w.t).also { it.session.signIn(password, ak) }
    assertTrue(b.session.keepsBackgroundJob)
    assertTrue(a.session.changePassword(password, newPassword))
    a.session.sync()
    assertThrows(SyncAuthError::class.java) { b.session.sync() }
    assertEquals("needsSignIn", b.session.status().state)
    // Every later fire would only return 0 without a call: no reason to keep waking the phone for it.
    assertEquals(0, b.session.download())
    assertFalse(b.session.keepsBackgroundJob)
    b.session.signIn(newPassword, ak)
    assertTrue(b.session.keepsBackgroundJob)
  }

  @Test fun noServerAddressKeepsNoJob() {
    val p = TestPhone(null)
    p.vault.setUp(password, recoveryKey, fast)
    assertFalse(p.session.keepsBackgroundJob)
  }
}
