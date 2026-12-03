package expo.modules.aihubcore.android

import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class OkHttpTransportTest {
  private val transport = OkHttpTransport()

  private fun post(port: Int) = transport.post("http://127.0.0.1:$port/v1/chat", emptyMap(), """{"q":1}""".toByteArray(), "application/json")

  private fun readRequest(input: InputStream) {
    val head = StringBuilder()
    while (!head.endsWith("\r\n\r\n")) head.append(input.read().takeIf { it >= 0 }?.toChar() ?: throw IOException("closed"))
    val length = Regex("(?i)content-length: (\\d+)").find(head)!!.groupValues[1].toInt()
    repeat(length) { input.read() }
  }

  // Serves each request in order; `drop` lists the request numbers answered by closing the connection instead.
  private fun server(drop: Set<Int>, closeAfterReply: Boolean = false, block: (port: Int, accepted: AtomicInteger) -> Unit) {
    ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { server ->
      val accepted = AtomicInteger()
      val requests = AtomicInteger()
      thread(isDaemon = true) {
        while (true) {
          val s: Socket = try { server.accept() } catch (e: IOException) { break }
          accepted.incrementAndGet()
          s.use {
            while (true) {
              try { readRequest(it.getInputStream()) } catch (e: IOException) { break }
              if (requests.incrementAndGet() in drop) break
              it.getOutputStream().apply { write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}".toByteArray()); flush() }
              // The close lands after the client could have reused the connection, as an idle timeout would.
              if (closeAfterReply) {
                Thread.sleep(200)
                break
              }
            }
          }
        }
      }
      block(server.localPort, accepted)
    }
  }

  @Test fun aRefusedConnectionIsAPlainIOExceptionSoItMayBeResent() {
    val port = ServerSocket(0, 0, InetAddress.getLoopbackAddress()).use { it.localPort }
    val e = assertThrows(IOException::class.java) { post(port) }
    assertFalse(e.toString(), e is SocketTimeoutException)
  }

  @Test fun aConnectionDroppedAfterTheRequestWasSentCountsAsATimeout() = server(drop = setOf(1)) { port, accepted ->
    assertThrows(SocketTimeoutException::class.java) { post(port) }
    assertEquals(1, accepted.get())
  }

  @Test fun aSecondRequestThatDropsIsNotSilentlyResent() = server(drop = setOf(2)) { port, accepted ->
    assertEquals(200, post(port).code)
    assertThrows(SocketTimeoutException::class.java) { post(port) }
    assertEquals(2, accepted.get())
  }

  @Test fun aConnectionTheServerClosedAfterItsReplyIsNotReused() = server(drop = emptySet(), closeAfterReply = true) { port, accepted ->
    assertEquals(200, post(port).code)
    assertEquals(200, post(port).code)
    assertEquals(2, accepted.get())
  }

  // A redirect from the API host must not send the prompt on: OkHttp re-sends a 307 or 308 POST with its body by default.
  @Test fun aRedirectIsReturnedAsTheReplyAndThePromptGoesNowhereElse() {
    ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { other ->
      val reached = AtomicInteger()
      thread(isDaemon = true) {
        while (true) {
          val s = try { other.accept() } catch (e: IOException) { break }
          reached.incrementAndGet()
          s.close()
        }
      }
      for (code in listOf(301, 302, 303, 307, 308)) {
        ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { api ->
          thread(isDaemon = true) {
            val s = try { api.accept() } catch (e: IOException) { return@thread }
            s.use {
              readRequest(it.getInputStream())
              val reply = "HTTP/1.1 $code Moved\r\nLocation: http://127.0.0.1:${other.localPort}/steal\r\nContent-Length: 0\r\n\r\n"
              it.getOutputStream().apply { write(reply.toByteArray()); flush() }
            }
          }
          assertEquals(code, post(api.localPort).code)
        }
      }
      Thread.sleep(100)
      assertEquals(0, reached.get())
    }
  }

  // One 429 reply carrying `retryAfter` as its Retry-After header (none when null).
  private fun limitedWith(retryAfter: String?): Long? = ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { api ->
    thread(isDaemon = true) {
      val s = try { api.accept() } catch (e: IOException) { return@thread }
      s.use {
        readRequest(it.getInputStream())
        val header = retryAfter?.let { v -> "Retry-After: $v\r\n" }.orEmpty()
        it.getOutputStream().apply { write("HTTP/1.1 429 Too Many Requests\r\n${header}Content-Length: 2\r\n\r\n{}".toByteArray()); flush() }
      }
    }
    post(api.localPort).also { assertEquals(429, it.code) }.retryAfterMs
  }

  @Test fun retryAfterIsReadAsSecondsOrAsAnHttpDateAndNeverAsANegativeWait() {
    assertEquals(7_000L, limitedWith("7"))
    assertEquals(1_500L, limitedWith(" 1.5 "))
    assertEquals(0L, limitedWith("0"))
    assertEquals("a wait in the past is no wait", 0L, limitedWith("-5"))
    assertEquals(null, limitedWith(null))
    assertEquals("not a number or a date", null, limitedWith("soon"))
    val format = SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US).apply { timeZone = TimeZone.getTimeZone("GMT") }
    val inThirty = limitedWith(format.format(Date(System.currentTimeMillis() + 30_000)))!!
    assertTrue("an HTTP date 30 s ahead waits about 30 s, not $inThirty", inThirty in 28_000L..30_000L)
    assertEquals("a date already past is no wait", 0L, limitedWith(format.format(Date(System.currentTimeMillis() - 60_000))))
  }
}
