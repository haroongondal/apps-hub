package expo.modules.inflowcore.core

import jakarta.mail.AuthenticationFailedException

object GmailPolicy {
  const val AUTH_ERROR = "Gmail refused the sign-in. Check the address, make a new app password and try again."
  const val APP_PASSWORD_ERROR = "Gmail needs a new app password. Add it in Settings."
  const val NETWORK_ERROR = "Inflow could not reach Gmail. It will try again in a few minutes."

  /**
   * Only a refused password gets the auth copy; a transient LOGIN "NO" (Gmail says [UNAVAILABLE] and so on) is a network problem.
   * Gmail's "[ALERT] Application-specific password required" (the app password was revoked, or 2-Step Verification is off) gets its own copy.
   */
  fun errorCopy(e: Exception): String {
    if (e !is AuthenticationFailedException) return NETWORK_ERROR
    val message = e.message.orEmpty()
    return when {
      message.contains("Application-specific password required", ignoreCase = true) -> APP_PASSWORD_ERROR
      message.contains("AUTHENTICATIONFAILED") -> AUTH_ERROR
      else -> NETWORK_ERROR
    }
  }

  /** A refused or missing app password is retried only when the owner asks ("Check now") or connects again with a new one, never by the schedule. */
  fun scheduledMayRun(error: String?): Boolean = error != AUTH_ERROR && error != APP_PASSWORD_ERROR
}
