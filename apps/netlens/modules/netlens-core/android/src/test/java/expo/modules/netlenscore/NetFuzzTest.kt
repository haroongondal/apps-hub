package expo.modules.netlenscore

import java.io.File
import java.util.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Deterministic fuzzing of the pure Kotlin that reads what other LAN devices send: the gateway's PTR reply
 * (compression pointers included), the router description's UDN and URL, mDNS type names, and the sweep and
 * Wake-on-LAN address rules. Fixed seeds; a failure always repeats.
 */
class NetFuzzTest {
  private val spice = listOf(
    "\n", "\r", "\t", " ", "\u0000", "\u00a0", "\u2028", "\u202e", "\ufeff", "ہوم", "مرحبا", "😀", "<", ">", "</", ":", ".",
    "..", "_", "-", "0", "00", "256", "65536", "\u0661", "+", "@", "uuid:", "<UDN>", "</UDN>", "http://", "._tcp", "._udp", ".local.",
  )

  private fun Random.pick(items: List<String>) = items[nextInt(items.size)]

  private fun mutate(r: Random, input: String): String {
    var s = input
    repeat(1 + r.nextInt(4)) {
      val at = r.nextInt(s.length + 1)
      s = when (r.nextInt(5)) {
        0 -> s.substring(0, at) + s.substring(minOf(s.length, at + 1 + r.nextInt(8)))
        1 -> s.substring(0, at) + s.substring(at, minOf(s.length, at + 1 + r.nextInt(12))).repeat(1 + r.nextInt(5)) + s.substring(at)
        2 -> s.substring(0, at) + r.pick(spice) + s.substring(at)
        3 -> s.substring(0, at) + r.nextInt(0x80).toChar() + s.substring(at)
        else -> if (s.isEmpty()) s else s.substring(0, minOf(at, s.length - 1)) + (s[minOf(at, s.length - 1)].code xor (1 shl r.nextInt(7))).toChar() + s.substring(minOf(at, s.length - 1) + 1)
      }
    }
    return s
  }

  private fun mutate(r: Random, input: ByteArray): ByteArray {
    val b = input.toMutableList()
    repeat(1 + r.nextInt(4)) {
      val at = if (b.isEmpty()) 0 else r.nextInt(b.size)
      when (r.nextInt(5)) {
        0 -> if (b.isNotEmpty()) b[at] = (b[at].toInt() xor (1 shl r.nextInt(8))).toByte()
        1 -> repeat(minOf(b.size - at, 1 + r.nextInt(16))) { b.removeAt(at) }
        2 -> b.addAll(at, b.subList(at, minOf(b.size, at + 1 + r.nextInt(16))).toList().let { run -> List(1 + r.nextInt(6)) { run }.flatten() })
        3 -> b.addAll(at, List(1 + r.nextInt(8)) { r.nextInt(256).toByte() })
        else -> if (b.isNotEmpty()) b[at] = listOf(0x00, 0xc0, 0xff, 0x3f, 0x40, 0x0c).let { it[r.nextInt(it.size)] }.toByte()
      }
    }
    return b.toByteArray()
  }

  private inline fun <T> bounded(what: String, run: () -> T): T {
    val started = System.nanoTime()
    val out = run()
    val ms = (System.nanoTime() - started) / 1_000_000
    assertTrue("$what took $ms ms", ms < 250)
    return out
  }

  private val ptrSeeds = run {
    val f = File("../../../../../packages/core/fixtures/ptr-cases.json")
    assertTrue("fixture not found from ${File(".").absoluteFile}", f.isFile)
    Json.parseToJsonElement(f.readText()).jsonArray.map { it.jsonObject }
      .filter { it.getValue("replyHex") !is JsonNull }
      .map { c ->
        val hex = c.getValue("replyHex").jsonPrimitive.content
        c.getValue("id").jsonPrimitive.int to ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
      }
  }

  /** A reply whose answer is a chain of compression pointers, sometimes a loop, sometimes past the end. */
  private fun pointerReply(r: Random, id: Int): ByteArray {
    val out = mutableListOf(id shr 8, id and 0xff, 0x81, 0x80, 0, 0, 0, 1, 0, 0, 0, 0)
    repeat(r.nextInt(40)) {
      if (r.nextInt(10) < 3) out += listOf(3, 'a'.code, 'b'.code, 'c'.code)
      val target = if (r.nextInt(10) < 7) out.size + 2 + r.nextInt(6) else r.nextInt(80)
      out += listOf(0xc0 or ((target shr 8) and 0x3f), target and 0xff)
    }
    out += listOf(0, 0, 12, 0, 1, 0, 0, 0, 0, 0, 2, 0xc0, 12 + r.nextInt(out.size))
    return ByteArray(out.size) { out[it].toByte() }
  }

  @Test fun anyPtrReplyGivesASafeNameOrNoneInBoundedWork() {
    val r = Random(0x4e11)
    val safe = Regex("^[A-Za-z0-9_-]{1,${DeviceNameLookup.NAME_MAX}}$")
    var named = 0
    repeat(4000) {
      val (id, seed) = ptrSeeds[r.nextInt(ptrSeeds.size)]
      val bytes = if (r.nextInt(3) == 0) pointerReply(r, id) else mutate(r, seed)
      val why = bytes.joinToString(",") { (it.toInt() and 0xff).toString() }
      val ptr = bounded("parsePtrAnswer") { DeviceNameLookup.parsePtrAnswer(bytes, id) }
      assertTrue(why, ptr == null || ptr.isNotEmpty())
      val name = DeviceNameLookup.displayName(ptr)
      if (name != null) named++
      assertTrue(why, name == null || (safe.matches(name) && name.any { it.isLetter() }))
    }
    assertTrue("only $named of the mutated replies gave a name: the generator is too rough", named > 20)
  }

  @Test fun aPointerLoopEndsAtTheJumpLimit() {
    val loop = byteArrayOf(0x4e, 0x44, 0x81.toByte(), 0x80.toByte(), 0, 0, 0, 1, 0, 0, 0, 0, 0xc0.toByte(), 12)
    assertNull(DeviceNameLookup.nameFrom(loop))
    val chain = mutableListOf(0x4e, 0x44, 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0)
    for (i in 0 until 2000) chain += listOf(0xc0 or (((14 + 2 * i) shr 8) and 0x3f), (14 + 2 * i) and 0xff)
    chain += 0
    assertNull(bounded("a long pointer chain") { DeviceNameLookup.nameFrom(ByteArray(chain.size) { chain[it].toByte() }) })
  }

  @Test fun theRouterIdAndAddressComeOnlyFromWellFormedText() {
    val r = Random(0x4e12)
    val description = "<?xml version=\"1.0\"?><root><device><UDN>uuid:2fac1234-31f8-11b4-a222-08002b34c003</UDN>" +
      "<deviceList><device><UDN>uuid:wan-1</UDN></device></deviceList></device></root>"
    val urls = listOf("http://192.168.1.1:5000/rootDesc.xml", "http://192.168.1.1/", "http://192.168.1.1:49152/a?b=c")
    repeat(4000) {
      val xml = mutate(r, description)
      val id = bounded("routerId") { HomeRouter.routerId(xml) }
      assertTrue(xml, id == null || (HomeRouter.validId(id) && id.length <= 133 && id.none { it == '<' || it == '>' || it in " \t\n\r\u000b\u000c" }))
      val url = mutate(r, urls[r.nextInt(urls.size)])
      val t = bounded("target") { HomeRouter.target(url, "192.168.1.1") } ?: return@repeat
      assertEquals(url, "192.168.1.1", t.ip)
      assertTrue(url, t.port in 1..65535 && t.path.startsWith("/") && t.path.all { it.code in 0x21..0x7e })
      assertEquals(url, 4, HomeRouter.request(t).split("\r\n").size - 1)
    }
    val huge = "<UDN>" + "uuid:".repeat(50_000) + "<UDN>".repeat(50_000)
    bounded("routerId on a huge body") { HomeRouter.routerId(huge) }
  }

  @Test fun theSweepNeverLeavesTheSlash24AndWakeOnLanOnlyGoesToPrivateAddresses() {
    val r = Random(0x4e13)
    val seeds = listOf("192.168.1.5", "10.0.0.1", "172.16.4.2", "8.8.8.8", "255.255.255.255")
    repeat(4000) {
      val ip = mutate(r, seeds[r.nextInt(seeds.size)])
      val hosts = HomeSubnet.sweepHosts(ip)
      assertTrue(ip, hosts.isEmpty() || hosts.size == 254)
      if (hosts.isNotEmpty()) {
        val base = hosts[0].substringBeforeLast('.')
        assertTrue(ip, hosts.withIndex().all { (k, h) -> h == "$base.${k + 1}" })
        assertTrue(ip, base.split('.').all { it.toInt() in 0..255 && it == it.toInt().toString() })
        assertTrue(ip, HomeSubnet.sameSlash24(ip, hosts[0]))
      }
      if (UdpBroadcast.validate(ip, 9, listOf(0xff)) == null) {
        val o = ip.split('.').map { it.toInt() }
        assertTrue(ip, ip == o.joinToString("."))
        assertTrue(ip, o[0] == 10 || (o[0] == 172 && o[1] in 16..31) || (o[0] == 192 && o[1] == 168) || (o[0] == 169 && o[1] == 254))
      }
    }
  }

  @Test fun onlyListedMdnsTypesAreEverBrowsed() {
    val r = Random(0x4e14)
    val names = listOf("_googlecast", "_airplay", "_http", "_ipp", "")
    val types = listOf("_tcp.local.", "_udp.local.", "_tcp", "._tcp.local", "_sctp.local.")
    val browsed = mutableSetOf<String>()
    repeat(4000) {
      val type = MdnsProbe.browsableType(mutate(r, names[r.nextInt(names.size)]), mutate(r, types[r.nextInt(types.size)]))
      if (type != null) assertTrue(type, Regex("_[^._][^.]*\\._(tcp|udp)").matches(type))
      if (MdnsProbe.shouldBrowse(type, browsed)) {
        assertTrue(type, type in MdnsProbe.BROWSE_TYPES)
        browsed += type!!
      }
      assertTrue(browsed.size <= MdnsProbe.MAX_BROWSERS)
    }
  }
}
