package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class TextCutTest {
  private val face = "😀"

  @Test fun anEmojiAtTheLimitIsDroppedWholeNeverHalved() {
    assertEquals("ab", TextCut.take("ab$face", 3))
    assertEquals("ab$face", TextCut.take("ab${face}c", 4))
    assertEquals("abc", TextCut.take("abc", 3))
    assertEquals("abc", TextCut.take("abc", 10))
    assertEquals("", TextCut.take(face, 1))
    assertEquals("", TextCut.take("abc", 0))
    assertEquals("", TextCut.take("abc", -1))
    assertEquals("آپ", TextCut.take("آپ کا", 2))
  }

  private fun whole(s: String) = assertFalse("a lone half in '$s'", Regex("[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]").containsMatchIn(s))

  @Test fun everyCutOfOwnerOrModelTextKeepsEmojisWhole() {
    whole(Edits.todoText("x".repeat(Edits.MAX_TODO - 1) + face)!!)
    whole(Edits.label("x".repeat(Edits.MAX_LABEL - 1) + face)!!)
    whole(ProposeTaskExtras.cleanPayee("x".repeat(ProposeTaskExtras.PAYEE_MAX - 1) + face)!!)
    whole(DoctorPayload.cleanReply("x".repeat(DoctorPayload.MAX_REPLY - 1) + face))
    val longText = "x".repeat(AiBatch.MAX_ITEM_CHARS - 1) + face + "TAIL"
    whole(AiBatch.user(listOf(AiInput(1, "SMS", "Ali", null, longText, 0)), emptyList(), 0, java.time.ZoneId.of("Asia/Karachi")))
    val summary = "s".repeat(199) + face
    val reply = """{"items":[{"id":1,"kind":"message","summary":"$summary","importance":"normal","money":null,"todos":[],"tags":[]}]}"""
    val parsed = AiBatch.parse(reply, listOf(AiInput(1, "SMS", "Ali", null, "hello", 0)), java.time.ZoneId.of("Asia/Karachi")).single()
    assertEquals("s".repeat(199), parsed.summary)
  }
}
