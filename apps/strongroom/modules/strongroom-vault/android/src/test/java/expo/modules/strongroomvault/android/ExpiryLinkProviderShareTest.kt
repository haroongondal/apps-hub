package expo.modules.strongroomvault.android

import expo.modules.strongroomvault.core.ExpiryLink
import expo.modules.strongroomvault.core.ExpiryIndex
import expo.modules.strongroomvault.core.ExpiryItem
import java.time.LocalDate
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** Binds the provider's columns, authority and row cap to EXPIRY_SHARE (apps/strongroom/src/expiry-share.ts), which expiry-share.test.ts pins to the same file. */
class ExpiryLinkProviderShareTest {
  private fun json(name: String) = Json.parseToJsonElement(javaClass.getResourceAsStream("/$name")!!.readBytes().decodeToString())

  private val share = json("expiry.share.json").jsonObject

  @Test fun theRowColumnsEqualTheShareColumnsInOrder() =
    assertEquals(share.getValue("columns").jsonArray.map { it.jsonPrimitive.content }, ExpiryLink.ROW_COLUMNS.toList())

  @Test fun theAuthorityAndPathEqualTheShare() {
    assertEquals(share.getValue("authority").jsonPrimitive.content, ExpiryLink.AUTHORITY)
    assertEquals(share.getValue("path").jsonPrimitive.content, ExpiryLink.PATH)
  }

  @Test fun theListLimitIsWithinTheShareRowCap() = assertTrue(ExpiryLink.LIST_LIMIT <= share.getValue("maxRows").jsonPrimitive.int)

  @Test fun aRowHasOneValueOfTheSampleShapePerColumn() {
    val sample = json("expiry-rows.sample.json").jsonArray.map { it.jsonObject }
    val today = LocalDate.of(2026, 11, 23)
    for (s in sample) {
      val item = ExpiryItem(s.text("kind"), s.text("label"), LocalDate.parse(s.text("expires_on")))
      val row = ExpiryIndex.row(item, today)
      assertEquals(ExpiryLink.ROW_COLUMNS.size, row.size)
      assertEquals(listOf(s.text("kind"), s.text("label"), s.text("expires_on"), s.getValue("days_left").jsonPrimitive.long), row.toList())
    }
  }

  @Test fun theProviderAnswersAtMostTheListLimitOfRows() {
    val today = LocalDate.of(2026, 11, 23)
    val items = (1..ExpiryLink.LIST_LIMIT + 5).map { ExpiryItem("card", "Card", today.plusMonths(it.toLong())) }
    assertEquals(ExpiryLink.LIST_LIMIT, ExpiryLink.answer(listOf(ExpiryLink.PATH), { null }, { items }, today).rows.size)
  }

  @Test fun anyOtherPathIsRefused() {
    val today = LocalDate.of(2026, 11, 23)
    for (path in listOf(emptyList(), listOf("other"), listOf(ExpiryLink.PATH, ExpiryLink.HEALTH_PATH), listOf(ExpiryLink.HEALTH_PATH, "1"), listOf(ExpiryLink.PATH, "1")))
      assertThrows(IllegalArgumentException::class.java) { ExpiryLink.answer(path, { 1L }, { listOf(ExpiryItem("card", "Card", today)) }, today) }
  }

  private fun JsonObject.text(k: String) = getValue(k).jsonPrimitive.content
}
