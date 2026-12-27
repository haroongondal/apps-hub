package expo.modules.aihubcore.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LedgerTest {
  @Test fun pendingKeepsOneRowPerAppNewestFirst() {
    val a = PendingApps.record(emptyList(), "a", 1_000)!!
    val ab = PendingApps.record(a, "b", 2_000)!!
    assertEquals(listOf(PendingApp("b", 2_000), PendingApp("a", 1_000)), ab)
    val again = PendingApps.record(ab, "a", 2_000 + PendingApps.QUIET_MS)!!
    assertEquals(listOf(PendingApp("a", 2_000 + PendingApps.QUIET_MS), PendingApp("b", 2_000)), again)
  }

  @Test fun pendingSkipsTheWriteWhenTheAppAskedMomentsAgo() {
    val a = PendingApps.record(emptyList(), "a", 1_000)!!
    assertNull(PendingApps.record(a, "a", 1_000 + PendingApps.QUIET_MS - 1))
  }

  @Test fun pendingIsCapped() {
    var list = emptyList<PendingApp>()
    repeat(PendingApps.CAP + 5) { list = PendingApps.record(list, "app$it", it.toLong())!! }
    assertEquals(PendingApps.CAP, list.size)
    assertEquals("app${PendingApps.CAP + 4}", list.first().pkg)
  }

  @Test fun pendingRoundTripsAndDropsAnAppOnceDecided() {
    val list = listOf(PendingApp("b", 2), PendingApp("a", 1))
    assertEquals(list, PendingApps.parse(PendingApps.toJson(list)))
    assertEquals(listOf(PendingApp("a", 1)), PendingApps.remove(list, "b"))
    assertEquals(emptyList<PendingApp>(), PendingApps.parse("{broken"))
    assertEquals(listOf(PendingApp("a", 0)), PendingApps.parse("""{"apps":[{"pkg":"a"},{"pkg":""},{"lastMs":3},5]}"""))
  }

  @Test fun callLogIsNewestFirstAndCappedAt200() {
    var log = emptyList<LoggedCall>()
    repeat(CallLog.CAP + 10) { log = CallLog.add(log, LoggedCall("app", "chat", "groq", it.toLong())) }
    assertEquals(200, log.size)
    assertEquals(CallLog.CAP + 9L, log.first().timeMs)
    assertEquals(10L, log.last().timeMs)
  }

  @Test fun aFailedCallKeepsTheKindTheStatusAndTheFallbackButNoText() {
    val log = listOf(LoggedCall("com.haroon.inflow", "chat", "groq", 9, "bad_request", 413, true), LoggedCall("a", "chat", "groq", 8))
    val text = CallLog.toJson(log)
    val rows = Json.parseToJsonElement(text).jsonObject["calls"]!!.jsonArray.map { it.jsonObject }
    assertEquals(setOf("pkg", "job", "service", "timeMs", "error", "code", "fellBack"), rows[0].keys)
    assertEquals(setOf("pkg", "job", "service", "timeMs"), rows[1].keys)
    assertEquals(log, CallLog.parse(text))
  }

  @Test fun aFailedCallKeepsItsReplyShape() {
    val log = listOf(LoggedCall("a", "embed", "gemini", 9, "server", 200, false, "fields data, data 1 of 8 texts"))
    val text = CallLog.toJson(log)
    assertEquals(log, CallLog.parse(text))
    assertTrue(Json.parseToJsonElement(text).jsonObject["calls"]!!.jsonArray.single().jsonObject.keys.contains("detail"))
  }

  @Test fun aRemovedAppLeavesTheCallLogAndTheOthersKeepTheirOrder() {
    val log = listOf("a", "b", "a", "c").mapIndexed { i, pkg -> LoggedCall(pkg, "chat", "groq", i.toLong()) }
    assertEquals(listOf(log[1], log[3]), CallLog.remove(log, "a"))
  }

  @Test fun callLogStoresOnlyAppJobServiceAndTime() {
    val log = listOf(LoggedCall("com.haroon.nexus", "embed", "gemini", 5))
    val text = CallLog.toJson(log)
    val row = Json.parseToJsonElement(text).jsonObject["calls"]!!.jsonArray.single().jsonObject
    assertEquals(setOf("pkg", "job", "service", "timeMs"), row.keys)
    assertEquals(log, CallLog.parse(text))
    assertEquals(emptyList<LoggedCall>(), CallLog.parse(null))
    assertEquals(emptyList<LoggedCall>(), CallLog.parse("""{"calls":[{"pkg":"a","job":"chat"}]}"""))
  }

  // A clock set back makes the gap negative; that is not "moments ago", so the row is written with the new time.
  @Test fun pendingWritesAgainWhenTheClockWentBack() {
    val a = PendingApps.record(emptyList(), "a", 10_000_000)!!
    assertEquals(listOf(PendingApp("a", 5_000)), PendingApps.record(a, "a", 5_000))
  }

  @Test fun theOwnerDecidingRemovesOnlyThatAppAndALongDamagedListIsCappedOnTheNextAsk() {
    val many = (1..30).map { PendingApp("app$it", it.toLong()) }
    val stored = PendingApps.toJson(many)
    assertEquals(30, PendingApps.parse(stored).size)
    val next = PendingApps.record(PendingApps.parse(stored), "new", 1_000_000)!!
    assertEquals(PendingApps.CAP, next.size)
    assertEquals("new", next.first().pkg)
    assertEquals(many.filter { it.pkg != "app3" }, PendingApps.remove(many, "app3"))
  }

  @Test fun damagedLogRowsAreDroppedAndTheRestKept() {
    val text = """{"calls":[{"pkg":"a","job":"chat","service":"groq","timeMs":1},7,{"pkg":"","job":"chat","service":"groq"},{"pkg":"b","job":"embed","service":"gemini","timeMs":"2","code":"x"},{"pkg":5,"job":"chat","service":"groq"}]}"""
    assertEquals(listOf(LoggedCall("a", "chat", "groq", 1), LoggedCall("b", "embed", "gemini", 0)), CallLog.parse(text))
    for (bad in listOf("", "[]", "{\"calls\":{}}", "{\"calls\":null}", "not json")) assertEquals(bad, emptyList<LoggedCall>(), CallLog.parse(bad))
  }

  @Test fun theLogStaysAt200NewestFirstEvenWhenTheStoredOneIsLonger() {
    val stored = (1..250).map { LoggedCall("a", "chat", "groq", it.toLong()) }
    val next = CallLog.add(CallLog.parse(CallLog.toJson(stored)), LoggedCall("b", "chat", "gemini", 999))
    assertEquals(CallLog.CAP, next.size)
    assertEquals(999L, next.first().timeMs)
    assertEquals(199L, next.last().timeMs)
  }
}
