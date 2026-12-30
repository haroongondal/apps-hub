package expo.modules.aihubcore.android

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import expo.modules.aihubcore.IAiHub
import expo.modules.aihubcore.IAiHubCallback
import expo.modules.aihubcore.core.CallLog
import expo.modules.aihubcore.core.JarvisRequest
import expo.modules.aihubcore.core.Job
import expo.modules.aihubcore.core.Outcome
import expo.modules.aihubcore.core.Service
import expo.modules.kotlin.exception.CodedException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Jarvis asks through the same service as every other app, so its request waits in the same queue and shows in the same list.
 * Not `ai-hub-client`: that package carries its own copy of this module's AIDL classes, so the two can't be in one app.
 */
object OwnHub {
  private const val CONNECT_MS = 5_000L
  private const val REPLY_MS = 20_000L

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
        note(context, "timeout")
        throw failure("timeout", "No answer came. Check the phone's connection, then try again.")
      }
    } finally {
      runCatching { context.unbindService(link) }
    }
  }

  /** For Recent requests: the worker writes down nothing that was cancelled. */
  private fun note(context: Context, kind: String) {
    val row = Outcome(error = kind).row(context.packageName, Job.CHAT, Service.GROQ, System.currentTimeMillis())
    runCatching { HubStore.get(context).update("call_log") { CallLog.toJson(CallLog.add(CallLog.parse(it), row)) } }
  }

  private fun failure(kind: String, message: String) = CodedException(kind, message, null)
}
