package expo.modules.aihubcore.android

import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import expo.modules.aihubcore.core.OwnerAnswer
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The phone's own fingerprint or screen lock prompt, as Inflow asks for it (its Lock.kt). A yes is worth nothing by itself: CardTurn says for which card. */
object Fingerprint {
  suspend fun ask(activity: FragmentActivity): OwnerAnswer = withContext(Dispatchers.Main) {
    // BiometricPrompt silently drops a request made after onSaveInstanceState (no callback), which would wait forever.
    if (activity.supportFragmentManager.isStateSaved || !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
      return@withContext OwnerAnswer.FAILED
    }
    suspendCancellableCoroutine { cont ->
      val callback = object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          if (cont.isActive) cont.resume(OwnerAnswer.YES)
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
          if (cont.isActive) cont.resume(OwnerAnswer.error(errorCode))
        }
      }
      val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), callback)
      cont.invokeOnCancellation { prompt.cancelAuthentication() }
      prompt.authenticate(
        BiometricPrompt.PromptInfo.Builder()
          .setTitle("Show it in Jarvis")
          .setAllowedAuthenticators(BIOMETRIC_STRONG or DEVICE_CREDENTIAL)
          .build(),
      )
    }
  }
}
