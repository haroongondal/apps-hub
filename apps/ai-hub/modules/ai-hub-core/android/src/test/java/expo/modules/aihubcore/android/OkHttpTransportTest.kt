package expo.modules.aihubcore.android

import expo.modules.aihubcore.core.DroppedException
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.net.SocketFactory
import kotlin.concurrent.thread
import okhttp3.Dns
import okhttp3.OkHttpClient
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

  @Test fun aConnectionDroppedAfterTheRequestWasSentIsADropWithNoneOfTheAnswer() = server(drop = setOf(1)) { port, accepted ->
    assertFalse(assertThrows(DroppedException::class.java) { post(port) }.answered)
    assertEquals(1, accepted.get())
  }

  // OkHttp sends a request again by itself for a 503 with "Retry-After: 0", even with retryOnConnectionFailure off.
  @Test fun aBusyServiceThatSaysRetryAtOnceIsStillAskedOnlyOnce() {
    for ((code, wait) in listOf(503 to "0", 503 to "5", 429 to "0", 408 to "0")) {
      ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { api ->
        val asked = AtomicInteger()
        thread(isDaemon = true) {
          while (true) {
            val s = try { api.accept() } catch (e: IOException) { break }
            runCatching {
              s.use {
                readRequest(it.getInputStream())
                asked.incrementAndGet()
                it.getOutputStream().apply { write("HTTP/1.1 $code Busy\r\nRetry-After: $wait\r\nContent-Length: 4\r\nConnection: close\r\n\r\nbusy".toByteArray()); flush() }
              }
            }
          }
        }
        val reply = post(api.localPort)
        assertEquals("$code body", "busy", reply.body)
        assertEquals("$code", code, reply.code)
        assertEquals("$code with Retry-After: $wait", 1, asked.get())
        // Only a rate limit's wait is used, so that is the one that must survive.
        if (code == 429) assertEquals(0L, reply.retryAfterMs)
      }
    }
  }

  @Test fun aSecondRequestThatDropsIsNotSilentlyResent() = server(drop = setOf(2)) { port, accepted ->
    assertEquals(200, post(port).code)
    assertFalse(assertThrows(DroppedException::class.java) { post(port) }.answered)
    assertEquals(2, accepted.get())
  }

  // One connection, handled by `serve` and then closed.
  private fun once(serve: (Socket) -> Unit, block: (port: Int) -> Unit) = ServerSocket(0, 50, InetAddress.getLoopbackAddress()).use { api ->
    thread(isDaemon = true) { runCatching { api.accept().use(serve) } }
    block(api.localPort)
  }

  @Test fun aConnectionDroppedPartWayThroughTheAnswerIsADropWithSomeOfTheAnswer() = once({
    readRequest(it.getInputStream())
    it.getOutputStream().apply { write("HTTP/1.1 200 OK\r\nContent-Length: 500\r\n\r\n{".toByteArray()); flush() }
  }) { port ->
    assertTrue(assertThrows(DroppedException::class.java) { post(port) }.answered)
  }

  // The headers alone, or half the body: either way the wait ran out, and a wait that ran out is never a drop.
  @Test fun aWaitThatRunsOutIsATimeoutHoweverMuchOfTheAnswerCame() {
    for (start in listOf("", "HTTP/1.1 200 OK\r\nContent-Length: 500\r\n\r\n{")) {
      for (client in listOf(client().readTimeout(200, TimeUnit.MILLISECONDS), client().callTimeout(200, TimeUnit.MILLISECONDS))) {
        once({
          readRequest(it.getInputStream())
          it.getOutputStream().apply { write(start.toByteArray()); flush() }
          Thread.sleep(1_000)
        }) { port ->
          assertThrows(SocketTimeoutException::class.java) { OkHttpTransport(client.build()).post("http://127.0.0.1:$port/v1/chat", emptyMap(), "{}".toByteArray(), "application/json") }
        }
      }
    }
  }

  // Two such requests would fill the queue's two places and keep the next one waiting for up to a minute.
  @Test fun aCancelledCallEndsAtOnceAndLeavesTheOthersAlone() = once({
    readRequest(it.getInputStream())
    Thread.sleep(5_000)
  }) { port ->
    val one = transport.forOneRequest()
    thread(isDaemon = true) { Thread.sleep(300); one.cancel() }
    val began = System.nanoTime()
    val e = assertThrows(IOException::class.java) { one.post("http://127.0.0.1:$port/v1/chat", emptyMap(), "{}".toByteArray(), "application/json") }
    assertTrue("$e", TimeUnit.NANOSECONDS.toSeconds(System.nanoTime() - began) < 3)
    assertFalse("$e is no timeout", e is SocketTimeoutException)
    assertThrows(IOException::class.java) { one.post("http://127.0.0.1:$port/v1/chat", emptyMap(), "{}".toByteArray(), "application/json") }
    server(drop = emptySet()) { other, _ -> assertEquals(200, post(other).code) }
  }

  private fun client() = OkHttpClient.Builder().retryOnConnectionFailure(false)

  private class SlowSockets : SocketFactory() {
    override fun createSocket(): Socket = object : Socket() {
      override fun connect(endpoint: SocketAddress?, timeout: Int) { throw SocketTimeoutException("failed to connect") }
    }
    override fun createSocket(host: String?, port: Int): Socket = error("unused")
    override fun createSocket(host: String?, port: Int, local: InetAddress?, localPort: Int): Socket = error("unused")
    override fun createSocket(host: InetAddress?, port: Int): Socket = error("unused")
    override fun createSocket(host: InetAddress?, port: Int, local: InetAddress?, localPort: Int): Socket = error("unused")
  }

  @Test fun aConnectThatRunsOutOfTimeNeverSentTheRequestSoItIsNoReadTimeout() {
    val slow = OkHttpTransport(client().socketFactory(SlowSockets()).build())
    val e = assertThrows(IOException::class.java) { slow.post("http://127.0.0.1:9/v1/chat", emptyMap(), "{}".toByteArray(), "application/json") }
    assertFalse(e.toString(), e is SocketTimeoutException || e is DroppedException)
    assertTrue("the wait it already cost is kept as the cause", e.cause is SocketTimeoutException)
  }

  @Test fun aNameThatIsNotFoundIsKeptAsTheCause() {
    val nowhere = OkHttpTransport(client().dns(object : Dns { override fun lookup(hostname: String) = throw UnknownHostException(hostname) }).build())
    val e = assertThrows(IOException::class.java) { nowhere.post("https://api.groq.com/v1/chat", emptyMap(), "{}".toByteArray(), "application/json") }
    assertTrue("$e", e !is DroppedException && e.cause is UnknownHostException)
  }

  // The far end hangs up before the secure connection is ready, with a close or a reset: nothing of the request was sent.
  @Test fun aSecureConnectionLostBeforeItIsReadyNeverSentTheRequest() {
    for (reset in listOf(false, true)) {
      once({
        it.getInputStream().read()
        if (reset) it.setSoLinger(true, 0)
      }) { port ->
        val e = assertThrows(IOException::class.java) { transport.post("https://127.0.0.1:$port/v1/chat", emptyMap(), "{}".toByteArray(), "application/json") }
        assertFalse("reset=$reset $e", e is SocketTimeoutException || e is DroppedException)
      }
    }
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
