package expo.modules.aihubcore.core

import kotlin.random.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The hub's setting files (aihub-settings/<name>.json) in random shapes earlier and later builds wrote: usage before day counts
 * and before image, text and audio counts, call logs before error fields, key health before service holds, switches and model
 * choices with values a broken or older screen left, and a later build's extra keys. Invariants: every count, switch and choice
 * that reads is kept exactly; an app switched off never reads as on and an app never switched reads as not allowed; Strongroom is
 * refused whatever the file says; and writing back what was read, then reading again, gives the same settings (nothing is lost
 * on the next save).
 */
class StoredSettingsPropertyTest {
  private val pkgs = listOf("com.haroon.inflow", "com.haroon.pdfeditor", "com.haroon.designeditor", "com.haroon.deputy", "com.haroon.strongroom", "com.haroon.strongroom.synctest", "com.other")
  private val extra = listOf("", ",\"later\":{\"x\":1}", ",\"v\":3")

  private fun Random.num() = listOf(0L, 1L, 412L, 1_764_000_000_000L, Long.MAX_VALUE / 2).let { it[nextInt(it.size)] }

  private fun usage(r: Random, expect: MutableMap<String, MutableMap<String, UsageCount>>, days: MutableMap<String, MutableMap<Long, MutableMap<String, JobCount>>>): String {
    val apps = pkgs.shuffled(r).take(r.nextInt(4)).joinToString(",") { pkg ->
      "\"$pkg\":{" + listOf("groq", "gemini").filter { r.nextBoolean() }.joinToString(",") { s ->
        val c = UsageCount(r.num(), r.num(), r.num(), if (r.nextInt(4) == 0) 0 else r.num())
        expect.getOrPut(pkg) { mutableMapOf() }[s] = c
        // The oldest builds wrote no lastUsedMs.
        "\"$s\":{\"calls\":${c.calls},\"inputTokens\":${c.inputTokens},\"outputTokens\":${c.outputTokens}" + (if (c.lastUsedMs == 0L) "" else ",\"lastUsedMs\":${c.lastUsedMs}") + "}"
      } + "}"
    }
    val dayPart = if (r.nextInt(3) == 0) "" else ",\"days\":{" + pkgs.shuffled(r).take(r.nextInt(3)).joinToString(",") { pkg ->
      "\"$pkg\":{" + (0 until r.nextInt(3)).map { 20_400L + it * 3 + r.nextInt(3) }.distinct().joinToString(",") { d ->
        "\"$d\":{" + listOf("chat", "vision", "embed", "transcribe").filter { r.nextBoolean() }.joinToString(",") { job ->
          // Before images, texts and audio were counted, only calls and tokens were written.
          val older = r.nextBoolean()
          val c = JobCount(r.num(), r.num(), r.num(), if (older) 0 else r.num(), if (older) 0 else r.num(), if (older) 0 else r.num())
          days.getOrPut(pkg) { mutableMapOf() }.getOrPut(d) { mutableMapOf() }[job] = c
          "\"$job\":{\"calls\":${c.calls},\"inputTokens\":${c.inputTokens},\"outputTokens\":${c.outputTokens}" +
            (if (older) "" else ",\"images\":${c.images},\"texts\":${c.texts},\"audioSeconds\":${c.audioSeconds}") + "}"
        } + "}"
      } + "}"
    } + "}"
    return "{\"apps\":{$apps}$dayPart${extra[r.nextInt(extra.size)]}}"
  }

  @Test fun usageFilesOfEveryShapeKeepEveryCountAndSurviveBeingWrittenBack() {
    val r = Random(22)
    repeat(1500) { k ->
      val apps = mutableMapOf<String, MutableMap<String, UsageCount>>()
      val days = mutableMapOf<String, MutableMap<Long, MutableMap<String, JobCount>>>()
      val text = usage(r, apps, days)
      val u = Usage.fromJson(text)
      assertEquals("#$k $text", apps.filterValues { it.isNotEmpty() }, u.apps.filterValues { it.isNotEmpty() })
      assertEquals("#$k $text", days.mapValues { (_, d) -> d.filterValues { it.isNotEmpty() } }.filterValues { it.isNotEmpty() },
        u.days.mapValues { (_, d) -> d.filterValues { it.isNotEmpty() } }.filterValues { it.isNotEmpty() })
      assertEquals("#$k written back", u, Usage.fromJson(u.toJson()))
    }
  }

  @Test fun switchesKeepTheOwnersChoicesAndAnOffOrUnknownAppIsNeverLetIn() {
    val r = Random(23)
    val values = listOf("true", "false", "\"true\"", "\"false\"", "\"yes\"", "1", "0", "null", "{}", "[true]", "\"TRUE\"")
    repeat(3000) { k ->
      val chosen = pkgs.shuffled(r).take(r.nextInt(pkgs.size)).associateWith { values[r.nextInt(values.size)] }
      val text = "{" + chosen.entries.joinToString(",") { (p, v) -> "\"$p\":$v" } + extra[r.nextInt(extra.size)].let { if (chosen.isEmpty()) it.removePrefix(",") else it } + "}"
      val s = Settings.switches(text)
      for (pkg in pkgs) {
        // kotlinx reads true and false in any case, quoted or not (the hub only ever writes plain booleans).
        val raw = chosen[pkg]?.lowercase()?.removeSurrounding("\"")
        val on = raw == "true"
        val off = raw == "false"
        assertEquals("#$k $pkg in $text", if (on) true else if (off) false else null, s[pkg])
        val d = CallerPolicy.decide(pkg, sameSignature = true, switches = s, hubPackage = "com.haroon.aihub")
        if (CallerPolicy.isStrongroom(pkg) || !on) assertTrue("#$k $pkg let in with $raw", d is Decision.Deny)
        if (!CallerPolicy.isStrongroom(pkg) && on) assertTrue("#$k $pkg refused with $raw", d is Decision.Allow)
        assertFalse("#$k another signer let in", CallerPolicy.decide(pkg, false, s, "com.haroon.aihub") is Decision.Allow)
      }
      // The screen writes the switches back as read plus the one it changed (AiHubCoreModule.setAppEnabled): nothing else moves.
      val target = pkgs[r.nextInt(pkgs.size)]
      val next = buildString {
        append('{')
        append((s.filterKeys { it != target } + (target to r.nextBoolean())).entries.joinToString(",") { (p, v) -> "\"$p\":$v" })
        append('}')
      }
      val again = Settings.switches(next)
      assertEquals("#$k rewritten", s.filterKeys { it != target }, again.filterKeys { it != target })
    }
  }

  @Test fun modelChoicesReadAJobOnlyOnAServiceItCanRunOnAndSurviveBeingWrittenBack() {
    val r = Random(24)
    val services = listOf("groq", "gemini", "GROQ", "Gemini", "openai", "", "1")
    val models = listOf("openai/gpt-oss-20b", "gemini-3.5-flash-lite", "", "  ", "whisper-large-v3")
    repeat(2000) { k ->
      val jobs = listOf("chat", "CHAT", "vision", "embed", "Transcribe", "summarize").shuffled(r).take(r.nextInt(5))
      val text = "{" + jobs.joinToString(",") { j -> "\"$j\":{\"service\":\"${services[r.nextInt(services.size)]}\",\"model\":\"${models[r.nextInt(models.size)]}\"}" } + "}"
      val m = Settings.models(text)
      assertEquals("#$k", Job.entries.toSet(), m.keys)
      for ((job, c) in m) assertTrue("#$k $job on ${c.service}", Settings.allowed(job, c.service) && c.model.isNotBlank())
      // Written back as the screen writes it (lower-case job and service), read again: the same choices.
      val back = "{" + m.entries.joinToString(",") { (j, c) -> "\"${j.name.lowercase()}\":{\"service\":\"${Settings.key(c.service)}\",\"model\":${JsonPrimitive(c.model)}}" } + "}"
      assertEquals("#$k written back", m, Settings.models(back))
      val status = Json.parseToJsonElement(Settings.status(emptyMap(), emptyMap(), m)).jsonObject
      assertEquals("#$k status", Job.entries.size, status["models"]!!.jsonObject.size)
    }
  }

  @Test fun callLogsPendingAppsAndKeyHealthOfEveryShapeSurviveBeingWrittenBack() {
    val r = Random(25)
    repeat(1500) { k ->
      val calls = (0 until r.nextInt(6)).map {
        val older = r.nextBoolean()
        LoggedCall(pkgs[r.nextInt(pkgs.size)], "chat", "groq", r.num(), if (older) null else "busy", if (older || r.nextBoolean()) null else 429, !older && r.nextBoolean(), if (older) null else "rate")
      }
      val logText = CallLog.toJson(calls).let { if (r.nextBoolean()) it.dropLast(1) + extra[r.nextInt(extra.size)] + "}" else it }
      assertEquals("#$k", calls, CallLog.parse(logText))
      assertEquals("#$k", calls, CallLog.parse(CallLog.toJson(CallLog.parse(logText))))

      val pending = pkgs.shuffled(r).take(r.nextInt(5)).map { PendingApp(it, r.num()) }
      assertEquals("#$k", pending, PendingApps.parse(PendingApps.toJson(pending)))

      val keys = (0 until r.nextInt(4)).associate { "Groq key ending ${it}a2b" to KeyResult(KeyStatus.entries[r.nextInt(3)], r.num(), if (r.nextBoolean()) r.num() else null, if (r.nextBoolean()) 429 else null) }
      val held = if (r.nextBoolean()) emptyMap() else mapOf("groq" to r.num())
      val h = KeyHealth(keys, held)
      // Before service holds there was no "held" section.
      val text = h.toJson().let { if (held.isEmpty() && r.nextBoolean()) it.replace(",\"held\":{}", "") else it }
      assertEquals("#$k $text", h, KeyHealth.fromJson(text))
      assertEquals("#$k", h, KeyHealth.fromJson(KeyHealth.fromJson(text).toJson()))
    }
  }
}
