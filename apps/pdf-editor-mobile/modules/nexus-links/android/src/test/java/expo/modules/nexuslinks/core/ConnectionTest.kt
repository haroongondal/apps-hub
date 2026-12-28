package expo.modules.nexuslinks.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class ConnectionTest {
  private val wifi = Net(internet = true, vpn = false)
  private val vpn = Net(internet = true, vpn = true)
  private val calls = Net(internet = false, vpn = false)

  @Test
  fun aPhoneWithNoNetworkIsOffline() {
    assertFalse(Connection.online(emptyList()))
  }

  @Test
  fun aNetworkThatCarriesNoInternetIsNotAConnection() {
    assertFalse(Connection.online(listOf(calls)))
    assertTrue(Connection.online(listOf(calls, wifi)))
  }

  @Test
  fun aVpnWithNothingUnderItIsNotAConnection() {
    assertFalse(Connection.online(listOf(vpn)))
    assertTrue(Connection.online(listOf(vpn, wifi)))
  }

  @Test
  fun aCheckThatFailsIsNeitherOnlineNorOffline() {
    val refused = SecurityException("no permission")
    var told: Exception? = null
    assertNull(Connection.check({ told = it }) { throw refused })
    assertSame(refused, told)
  }

  @Test
  fun aCheckThatWorksAnswers() {
    val failed: (Exception) -> Unit = { throw AssertionError(it) }
    assertEquals(true, Connection.check(failed) { listOf(wifi) })
    assertEquals(false, Connection.check(failed) { emptyList() })
  }
}
