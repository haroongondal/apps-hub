package expo.modules.netlenscore

import org.junit.Assert.assertEquals
import org.junit.Test

/** startTcpScan's timeout rule; NetlensCoreModule.swift has the same constants and function (ios-parity.test.ts). */
class TcpSweepTimeoutTest {

  @Test
  fun `a missing timeout is the 350 ms default`() {
    assertEquals(350, TcpProbe.sweepTimeoutMs(null))
    assertEquals(TcpProbe.DEFAULT_TIMEOUT_MS, TcpProbe.sweepTimeoutMs(null))
  }

  @Test
  fun `a timeout inside 50 to 2000 ms is kept`() {
    for (ms in listOf(50, 51, 350, 1999, 2000)) assertEquals(ms, TcpProbe.sweepTimeoutMs(ms))
  }

  @Test
  fun `zero, negative and huge timeouts are clamped, never infinite or minutes long`() {
    assertEquals(50, TcpProbe.sweepTimeoutMs(0)) // Socket.connect(0) would wait forever
    assertEquals(50, TcpProbe.sweepTimeoutMs(-1)) // Socket.connect(-1) throws
    assertEquals(50, TcpProbe.sweepTimeoutMs(49))
    assertEquals(50, TcpProbe.sweepTimeoutMs(Int.MIN_VALUE))
    assertEquals(2000, TcpProbe.sweepTimeoutMs(2001))
    assertEquals(2000, TcpProbe.sweepTimeoutMs(Int.MAX_VALUE))
  }
}
