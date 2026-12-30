package expo.modules.aihubcore.android

import expo.modules.aihubcore.core.DroppedException
import expo.modules.aihubcore.core.HttpReply
import expo.modules.aihubcore.core.Transport
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.EventListener
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

class OkHttpTransport(
  private val client: OkHttpClient = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(60, TimeUnit.SECONDS)
    .callTimeout(120, TimeUnit.SECONDS)
    .retryOnConnectionFailure(false)
    // Groq and Gemini never redirect an API call. OkHttp would re-send a 307 or 308 POST, the prompt with it, to whatever host
    // the reply names (only the Authorization header is dropped), so a redirect is an error reply instead.
    .followRedirects(false)
    .followSslRedirects(false)
    // OkHttp sends a request again by itself on a 503 with "Retry-After: 0", whatever retryOnConnectionFailure says, and each send may be
    // billed. The hub reads that header only on a 429, so a 503 loses it before OkHttp looks.
    .addNetworkInterceptor { chain ->
      chain.proceed(chain.request()).let { if (it.code == 503) it.newBuilder().removeHeader("Retry-After").build() else it }
    }
    // No idle reuse: a pooled connection the server closed would use up the request's one retry.
    .connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS))
    .build(),
) : Transport {
  @Volatile private var call: Call? = null
  @Volatile private var cancelled = false

  /** The same settings for one request, so that [cancel] ends that one alone. */
  fun forOneRequest() = OkHttpTransport(client)

  /** Closes the call that is out: a request nobody waits for must not keep its place in the queue until it times out. */
  fun cancel() {
    cancelled = true
    call?.cancel()
  }

  override fun post(url: String, headers: Map<String, String>, body: ByteArray, contentType: String): HttpReply {
    val request = Request.Builder().url(url).apply { headers.forEach { (k, v) -> header(k, v) } }
      .post(body.toRequestBody(contentType.toMediaType())).build()
    val progress = Progress()
    try {
      val out = client.newBuilder().eventListener(progress).build().newCall(request)
      call = out
      if (cancelled) out.cancel()
      out.execute().use { r ->
        val wait = r.header("retry-after")
        val ms = wait?.trim()?.toDoubleOrNull()?.let { (it * 1_000).toLong() }
          ?: r.headers.getDate("retry-after")?.let { it.time - System.currentTimeMillis() }
        return HttpReply(r.code, r.body?.string().orEmpty(), ms?.coerceAtLeast(0))
      }
    } catch (e: IOException) {
      throw when {
        !progress.sent -> IOException(e.message, e)
        // OkHttp's whole-call limit is a plain InterruptedIOException, its read limit the SocketTimeoutException below it.
        e is InterruptedIOException -> e as? SocketTimeoutException ?: SocketTimeoutException(e.message).apply { initCause(e) }
        else -> DroppedException(progress.answered, e)
      }
    }
  }

  // How far one call got: the exception alone can't tell a refused connection from one lost while the answer was awaited.
  private class Progress : EventListener() {
    @Volatile var sent = false
    @Volatile var answered = false

    override fun requestHeadersStart(call: Call) {
      sent = true
    }

    override fun responseHeadersEnd(call: Call, response: Response) {
      answered = true
    }
  }
}
