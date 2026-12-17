package expo.modules.opentunnelnative

import java.io.File
import java.util.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The native start re-checks the protocol with VpnPayload.detectProtocol and refuses a config whose sniffed
 * protocol differs from what JS declared, so the two sniffers must agree on every text. protocol-cases.json is a
 * fuzzed corpus (odd spaces, case, line breaks, block tags) with the answers of open-tunnel-core's detectVpnProtocol;
 * fuzz.test.ts there keeps it in step.
 */
class VpnPayloadFuzzTest {
  @Test fun theNativeSnifferAgreesWithTheJsOneOnTheFuzzedCorpus() {
    val f = File("../../../../../packages/open-tunnel-core/fixtures/protocol-cases.json")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    val cases = Json.parseToJsonElement(f.readText()).jsonArray.map { it.jsonObject }
    assertEquals(240, cases.size)
    for (c in cases) {
      val text = c.getValue("text").jsonPrimitive.content
      assertEquals(text, c.getValue("protocol").jsonPrimitive.content, VpnPayload.detectProtocol(text))
    }
  }

  @Test fun anyTextGivesOneOfTheTwoProtocolsInBoundedTime() {
    val r = Random(0x6a11)
    val pieces = listOf("proto ", "udp", "tcp", "\n", "\r", " ", " ", "<ca>", "[interface]", "privatekey", "é", "😀", "x")
    repeat(3000) {
      val text = buildString { repeat(r.nextInt(400)) { append(pieces[r.nextInt(pieces.size)]) } }
      val started = System.nanoTime()
      val protocol = VpnPayload.detectProtocol(text)
      assertTrue((System.nanoTime() - started) < 250_000_000L)
      assertTrue(protocol == VpnPayload.PROTOCOL_OPENVPN || protocol == VpnPayload.PROTOCOL_WIREGUARD)
    }
  }
}
