package expo.modules.aihubcore.android

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import expo.modules.aihubcore.IAiHub
import expo.modules.aihubcore.IAiHubCallback
import expo.modules.aihubcore.core.JarvisRequest
import expo.modules.kotlin.exception.CodedException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Jarvis asks through the same service as every other app, so its request waits in the same queue and shows in the same list.
 * Not `ai-hub-client`: that package carries its own copy of this module's AIDL classes, so the two can't be in one app.
 */
object OwnHub {
  private const val CONNECT_MS = 5_000L
  private const val REPLY_MS = 45_000L

  suspend fun ask(context: Context, json: String): String {
    val request = JarvisRequest.check(json)
    val hub = CompletableDeferred<IAiHub>()
    val reply = CompletableDeferred<String>()
    val link = object : ServiceConnection {
      override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
        hub.complete(IAiHub.Stub.asInterface(service))
      }

      // The service lives in this process, so it can't go away alone.
      override fun onServiceDisconnected(name: ComponentName?) = Unit
    }
    val callback = object : IAiHubCallback.Stub() {
      override fun onResult(requestId: String?, resultJson: String?) {
        reply.complete(resultJson.orEmpty())
      }

      override fun onError(requestId: String?, kind: String?, message: String?) {
        reply.completeExceptionally(failure(kind ?: "internal", message ?: "AI hub hit an unexpected error. Try again."))
      }
    }
    try {
      context.bindService(Intent(context, AiHubService::class.java), link, Context.BIND_AUTO_CREATE)
      val service = withTimeoutOrNull(CONNECT_MS) { hub.await() } ?: throw failure("internal", "AI hub didn't start. Try again.")
      service.submit(json, null, callback)
      return withTimeoutOrNull(REPLY_MS) { reply.await() } ?: run {
        service.cancel(request.requestId)
        throw failure("timeout", "Groq took too long to answer. Try again.")
      }
    } finally {
      runCatching { context.unbindService(link) }
    }
  }

  private fun failure(kind: String, message: String) = CodedException(kind, message, null)
}
