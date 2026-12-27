package expo.modules.aihubcore.core

import java.io.IOException

// `retryAfterMs` is the server's retry-after, already in milliseconds. A 503 never has one: the transport removes it (see OkHttpTransport).
data class HttpReply(val code: Int, val body: String, val retryAfterMs: Long? = null)

// The connection was lost after the request had started to go out. `answered` is true once the headers of the answer were in.
class DroppedException(val answered: Boolean, cause: Throwable? = null) : IOException("connection lost", cause)

// Throws SocketTimeoutException for a read timeout (never re-sent: the server already has it), DroppedException, and any other IOException when
// the request never left; its cause is an InterruptedIOException when connecting ran out of time.
fun interface Transport {
  fun post(url: String, headers: Map<String, String>, body: ByteArray, contentType: String): HttpReply
}
