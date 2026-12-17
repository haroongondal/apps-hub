package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/**
 * Seeded fuzzing of the Authenticator export: mutated and generated protobuf payloads are read or refused with ImportError only,
 * in bounded time, and what is read keeps the batch bounds; the review counts every code once and only stores URIs Otp.parse reads.
 */
class MigrationImportFuzzTest {
  private fun varint(v: Long): ByteArray {
    var x = v
    val out = ArrayList<Byte>()
    while (true) {
      val b = (x and 0x7F).toInt()
      x = x ushr 7
      out.add((if (x == 0L) b else b or 0x80).toByte())
      if (x == 0L) return out.toByteArray()
    }
  }

  private fun num(field: Int, v: Long) = varint((field.toLong() shl 3) or 0) + varint(v)

  private fun len(field: Int, data: ByteArray) = varint((field.toLong() shl 3) or 2) + varint(data.size.toLong()) + data

  private fun FuzzKit.entry(): ByteArray {
    val parts = ArrayList<ByteArray>()
    parts += len(1, bytes(pick(listOf(0, 9, 10, 16, 20, 32, 64, 65, 128, 129))))
    if (chance(0.8)) parts += len(2, junk(10).toByteArray(Charsets.UTF_8))
    if (chance(0.7)) parts += len(3, pick(listOf("Acme", "گوگل", "A:B", " ", "", junk(6))).toByteArray(Charsets.UTF_8))
    if (chance(0.5)) parts += num(4, int(6).toLong())
    if (chance(0.5)) parts += num(5, int(4).toLong())
    if (chance(0.7)) parts += num(6, pick(listOf(0L, 1L, 2L, 2L, 3L)))
    if (chance(0.2)) parts += num(7, r.nextLong())
    if (chance(0.5)) parts += len(8, bytes(19))
    if (chance(0.1)) parts += len(1 + int(9), entryOfDepth(int(40))) // a nested message where none belongs
    parts.shuffle(r)
    return parts.fold(ByteArray(0)) { a, b -> a + b }
  }

  private fun FuzzKit.entryOfDepth(depth: Int): ByteArray = if (depth == 0) bytes(int(4)) else len(1, entryOfDepth(depth - 1))

  private fun FuzzKit.payload(): ByteArray {
    val size = 1 + int(3)
    var p = List(int(5)) { len(1, entry()) }.fold(ByteArray(0)) { a, b -> a + b } +
      num(2, 2) + num(3, size.toLong()) + num(4, int(size + 1).toLong())
    if (chance(0.1)) p += varint((9L shl 3) or 0) + ByteArray(12) { 0x80.toByte() } // a varint that never ends
    if (chance(0.1)) p += varint((9L shl 3) or 2) + varint(Long.MAX_VALUE) // a length past the end
    if (chance(0.1)) p += varint((9L shl 3) or pick(listOf(3L, 4L, 6L, 7L)))
    repeat(int(3)) { p = mutate(p) }
    return p
  }

  private fun FuzzKit.uri(p: ByteArray): String {
    val b64 = if (chance(0.3)) Base64.getUrlEncoder().withoutPadding().encodeToString(p) else Base64.getEncoder().encodeToString(p)
    val u = "otpauth-migration://offline?data=" + java.net.URLEncoder.encode(b64, "UTF-8")
    return if (chance(0.15)) mutate(u, junk(6)) else u
  }

  @Test fun migrationFuzzRefusesOnlyWithImportErrorAndKeepsBatchBounds() {
    val f = FuzzKit(0x5eed0010)
    val batches = ArrayList<MigrationImport.Batch>()
    var read = 0
    repeat(4000) {
      val uri = f.uri(f.payload())
      val batch = try {
        FuzzKit.timed(1000, { uri }) { MigrationImport.parse(uri) }
      } catch (e: MigrationImport.ImportError) {
        assertTrue(uri, e.message!!.isNotBlank())
        return@repeat
      }
      read++
      assertTrue(batch.entries.size <= 100)
      assertTrue(batch.batchSize in 1..500)
      assertTrue(batch.batchIndex in 0 until batch.batchSize)
      for (e in batch.entries) {
        assertTrue(e.secret.size <= 128)
        for (s in listOf(e.name, e.issuer)) assertTrue(s == null || s.isNotBlank())
      }
      batches += batch
    }
    assertTrue("only $read read", read > 300)

    // The review: every code lands in exactly one count, and every stored URI is one Otp.parse reads.
    val existing = listOf(
      MigrationImport.Existing("1", "Acme", "", null),
      MigrationImport.Existing("2", "گوگل", "me", null),
      MigrationImport.Existing("3", "Held", "x", "otpauth://totp/Held:x?secret=" + "A".repeat(32)),
    )
    for (chunk in batches.chunked(7)) {
      val review = MigrationImport.review(chunk, existing)
      val total = chunk.sumOf { it.entries.size }
      assertEquals(total, review.created + review.attached + review.duplicates + review.hotp + review.bad)
      assertEquals(review.created + review.attached, review.items.size)
      for (item in review.items) {
        val totp = when (item) {
          is MigrationImport.Item.Attach -> item.totp
          is MigrationImport.Item.Create -> item.totp.also { assertTrue(item.loginName.isNotBlank()) }
        }
        assertNotNull(totp, Otp.parse(totp))
      }
    }
  }

  @Test fun aLongRunOfContinuationBytesOrDeepNestingIsRefusedQuickly() {
    for (p in listOf(
      ByteArray(100_000) { 0x80.toByte() },
      ByteArray(100_000) { 0xFF.toByte() },
      (1..2000).fold(byteArrayOf()) { inner, _ -> len(1, inner) }, // 2000 levels: only the top two are ever read
    )) {
      val uri = "otpauth-migration://offline?data=" + java.net.URLEncoder.encode(Base64.getEncoder().encodeToString(p), "UTF-8")
      FuzzKit.timed(1000, { "${p.size} bytes" }) {
        try {
          MigrationImport.parse(uri)
        } catch (e: MigrationImport.ImportError) {
          null
        }
      }
    }
  }

  @Test fun uriOfFuzzEveryUriItBuildsParsesBackToTheSameNames() {
    val f = FuzzKit(0x5eed0011)
    repeat(3000) {
      val issuer = if (f.chance(0.2)) null else f.junk(8)
      val name = if (f.chance(0.2)) null else if (f.chance(0.3) && issuer != null) "$issuer:${f.junk(6)}" else f.junk(10)
      val p = MigrationImport.Params(f.bytes(10 + f.int(55)), name, issuer, f.int(5).toLong(), f.int(3).toLong(), 2, 0)
      val uri = MigrationImport.uriOf(p) ?: return@repeat
      val t = Otp.parse(uri)
      assertNotNull("uriOf built $uri from issuer=$issuer name=$name", t)
      val i = issuer?.trim()?.takeIf { it.isNotEmpty() } ?: return@repeat // with no issuer the name's own "Issuer:" prefix names it
      // An unpaired surrogate cannot be written as UTF-8 and reads back as "?", so only well-formed names are compared.
      if (listOfNotNull(issuer, name).any { s -> !Charsets.UTF_8.newEncoder().canEncode(s) }) return@repeat
      val n = name?.trim()?.takeIf { it.isNotEmpty() }
      val account = if (n != null && n.length > i.length + 1 && n.startsWith(i, ignoreCase = true) && n[i.length] == ':') n.substring(i.length + 1) else n
      // The names shown drop control and format characters (the stored URI keeps them).
      fun shown(s: String?) = s?.let { t ->
        buildString { t.codePoints().forEach { if (Character.getType(it) != Character.CONTROL.toInt() && Character.getType(it) != Character.FORMAT.toInt()) appendCodePoint(it) } }
      }?.trim()?.takeIf { it.isNotEmpty() }
      assertEquals(uri, shown(i), t!!.issuer)
      assertEquals(uri, shown(account), t.account)
    }
  }
}
