package expo.modules.inflowcore.core

import jakarta.mail.AuthenticationFailedException
import jakarta.mail.MessagingException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GmailPolicyTest {
  @Test fun authCopyOnlyForARefusedPassword() {
    assertEquals(GmailPolicy.AUTH_ERROR, GmailPolicy.errorCopy(AuthenticationFailedException("[AUTHENTICATIONFAILED] Invalid credentials (Failure)")))
    assertEquals(GmailPolicy.NETWORK_ERROR, GmailPolicy.errorCopy(AuthenticationFailedException("[UNAVAILABLE] Temporary system error")))
    assertEquals(GmailPolicy.NETWORK_ERROR, GmailPolicy.errorCopy(AuthenticationFailedException()))
    assertEquals(GmailPolicy.NETWORK_ERROR, GmailPolicy.errorCopy(MessagingException("AUTHENTICATIONFAILED")))
    assertEquals(GmailPolicy.NETWORK_ERROR, GmailPolicy.errorCopy(java.io.IOException("reset")))
  }

  @Test fun aRequiredAppPasswordHasItsOwnCopy() {
    val alert = AuthenticationFailedException("[ALERT] Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)")
    assertEquals(GmailPolicy.APP_PASSWORD_ERROR, GmailPolicy.errorCopy(alert))
    assertEquals("Gmail needs a new app password. Add it in Settings.", GmailPolicy.APP_PASSWORD_ERROR)
    assertEquals(GmailPolicy.NETWORK_ERROR, GmailPolicy.errorCopy(MessagingException("[ALERT] Application-specific password required")))
    // No scheduled retries until the owner connects again with a new password (connecting clears the error).
    assertFalse(GmailPolicy.scheduledMayRun(GmailPolicy.APP_PASSWORD_ERROR))
  }

  @Test fun scheduledRunsStopWhileThePasswordIsRefused() {
    assertFalse(GmailPolicy.scheduledMayRun(GmailPolicy.AUTH_ERROR))
    assertTrue(GmailPolicy.scheduledMayRun(null))
    assertTrue(GmailPolicy.scheduledMayRun(GmailPolicy.NETWORK_ERROR))
  }
}
