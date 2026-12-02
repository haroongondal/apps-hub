package expo.modules.deputyagent.android

import android.util.Log
import expo.modules.deputyagent.core.HttpReply
import expo.modules.deputyagent.core.RetryAfter
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/** The `post` for `OpenAiCompatProvider`. Safety rule 6: cancelling the coroutine (Stop) cancels the HTTP call. */
object OkHttpTransport {
  // No redirects: OkHttp would re-send a 307 or 308 POST, the screen text and screenshot with it, to whatever host the reply
  // names, and a key in a header other than Authorization too. A redirect is an error reply instead.
  private val client = OkHttpClient.Builder().readTimeout(60, TimeUnit.SECONDS).callTimeout(90, TimeUnit.SECONDS)
    .followRedirects(false).followSslRedirects(false).build()
  private val json = "application/json".toMediaType()
  // Only a 429's wait and quota names are logged, never its whole body, the request or the key.
  private val HINTS = Regex(""""(?:retryDelay|quotaId)"\s*:\s*"[^"]{1,80}"|retry in [\d.]+s""")

  suspend fun post(url: String, headers: Map<String, String>, body: String): HttpReply = suspendCancellableCoroutine { c ->
    val request = Request.Builder().url(url).apply { headers.forEach { (k, v) -> header(k, v) } }.post(body.toRequestBody(json)).build()
    val call = client.newCall(request)
    c.invokeOnCancellation { call.cancel() }
    call.enqueue(
      object : Callback {
        override fun onFailure(call: Call, e: IOException) = c.resumeWithException(e)

        // OkHttp only logs an IOException thrown here and never calls onFailure, so it must be passed on by hand.
        override fun onResponse(call: Call, response: Response) = response.use {
          try {
            val reply = HttpReply(it.code, it.body?.string().orEmpty(), RetryAfter.parse(it.header("retry-after"), System.currentTimeMillis()))
            if (reply.code == 429) Log.w("Deputy", "HTTP 429, retry-after ${it.header("retry-after")}, " + HINTS.findAll(reply.body).joinToString { m -> m.value })
            c.resume(reply)
          } catch (e: IOException) {
            c.resumeWithException(e)
          }
        }
      },
    )
  }
}
