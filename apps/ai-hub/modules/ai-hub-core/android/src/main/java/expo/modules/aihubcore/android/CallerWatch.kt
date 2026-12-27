package expo.modules.aihubcore.android

import android.os.IBinder
import android.os.RemoteException

// Tells when the app waiting behind `binder` dies. The hub itself lives on while another app keeps it bound, so nothing else would notice.
class CallerWatch(private val binder: IBinder, private val onDeath: () -> Unit) : IBinder.DeathRecipient {
  // False when the app is already gone.
  fun start(): Boolean = try {
    binder.linkToDeath(this, 0)
    true
  } catch (e: RemoteException) {
    false
  }

  override fun binderDied() = onDeath()

  // Android throws when the link is gone already, as it is once the app has died.
  fun stop() {
    runCatching { binder.unlinkToDeath(this, 0) }
  }
}
