package expo.modules.aihubcore.core

import java.io.IOException
import java.net.SocketTimeoutException
import java.util.concurrent.CancellationException
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded state machines over AI hub's pure core.
 *
 * Provider: one KeyRing lives across many jobs (as the Worker keeps it) against a fake world where each key works, is refused (401, 403,
 * Gemini's 400), is rate-limited for a while (Retry-After, Gemini's retryDelay or neither), cannot be reached, loses the connection before or during the answer, times out, fails with
 * 5xx, echoes the request and every key in a 400, or hits Groq's malformed tool output once. Some jobs are cancelled part-way. After every
 * job: each post went to its key's own service and only to keys in the ring; a refused key is never posted twice in one job; the posts and
 * waits are bounded; a success names the service and key that answered and the ring keeps using that key; nothing is posted after the stop;
 * a picture or a request without fallback stays on its service; no error text, detail or key label holds a whole key; the log detail never
 * holds the prompt; the error kind matches what the keys answered.
 *
 * Callers: random shared-uid package sets, signatures and switches; Strongroom (and its proof builds) and unsigned or unswitched apps
 * are never let in; a same-signed app not yet decided is listed to ask. Log and pending list: at most 200 calls and 20 apps, newest first,
 * and a round trip through JSON keeps them.
 */
class AiHubStateMachineTest {
  private companion object {
    const val SEEDS = 300
    const val JOBS = 40
    val OK_BODY = """{"choices":[{"message":{"role":"assistant","content":"done"}}],"usage":{"prompt_tokens":3,"completion_tokens":1}}"""
    const val ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
  }

  enum class Kind { GOOD, R401, R403, UNKNOWN400, LIMITED, IO, TIMEOUT, DROP_ONCE, DROP, DROP_ANSWERED, S500, G504, BIG413, ECHO400, MALFORMED_ONCE, MALFORMED_ALWAYS }

  private class KeyWorld(var kind: Kind, var limitedUntil: Long = 0L, var ioLeft: Int = 0, var malformedLeft: Int = 0, val hint: Int = 0)

  private fun rnd(r: Random, n: Int) = (1..n).map { ALNUM[r.nextInt(ALNUM.length)] }.joinToString("")

  private fun keysFor(r: Random): List<String> {
    val out = mutableListOf<String>()
    repeat(r.nextInt(4)) { out += "gsk_" + rnd(r, 10 + r.nextInt(6)) }
    repeat(r.nextInt(4)) { out += (if (r.nextBoolean()) "AIza" else "AQ.") + rnd(r, 10 + r.nextInt(6)) }
    if (out.isNotEmpty() && r.nextInt(4) == 0) out += out[r.nextInt(out.size)] // pasted twice
    if (out.isNotEmpty() && r.nextInt(4) == 0) out += "  " + out[r.nextInt(out.size)] + "\n" // with blanks around it
    if (out.isNotEmpty() && r.nextInt(5) == 0) out += out[r.nextInt(out.size)] + rnd(r, 4 + r.nextInt(16)) // a longer key that starts with another
    if (r.nextInt(6) == 0) out += "gsk_" + rnd(r, 6) + "​" + rnd(r, 4) // a zero-width space: names no service
    if (r.nextInt(6) == 0) out += "sk-" + rnd(r, 12) // an OpenAI key: no service
    return out.shuffled(r)
  }

  private fun kindOf(r: Random): Kind {
    val roll = r.nextInt(100)
    return when {
      roll < 40 -> Kind.GOOD
      roll < 47 -> Kind.R401
      roll < 51 -> Kind.R403
      roll < 55 -> Kind.UNKNOWN400
      roll < 72 -> Kind.LIMITED
      roll < 78 -> Kind.IO
      roll < 79 -> Kind.TIMEOUT
      roll < 82 -> Kind.DROP_ONCE
      roll < 83 -> Kind.DROP
      roll < 84 -> Kind.DROP_ANSWERED
      roll < 85 -> Kind.S500
      roll < 87 -> Kind.G504
      roll < 88 -> Kind.BIG413
      roll < 93 -> Kind.ECHO400
      roll < 97 -> Kind.MALFORMED_ONCE
      else -> Kind.MALFORMED_ALWAYS
    }
  }

  private class Post(val service: Service, val key: String, val code: Int?, val at: Long, val refused: Boolean = false, val drop: Boolean = false, val answered: Boolean = false)

  private fun runSeed(seed: Int) {
    val r = Random(seed)
    var clock = 0L
    var stored = keysFor(r)
    var ring = KeyRing(stored)
    val world = HashMap<String, KeyWorld>()
    fun worldOf(key: String) = world.getOrPut(key) { KeyWorld(kindOf(r), hint = r.nextInt(3)) }
    val trace = mutableListOf<String>()

    for (job in 0 until JOBS) {
      // Sometimes the owner edits the keys between jobs (the Worker swaps the ring only when the stored list changed).
      if (r.nextInt(10) == 0) {
        stored = keysFor(r)
        trace += "keys changed: ${stored.size}"
      }
      ring = ring.reuseFor(stored)
      // The world moves on: a limit can start or end, a refused key can be renewed.
      for ((_, w) in world) if (r.nextInt(6) == 0) w.kind = kindOf(r)
      clock += listOf(0L, 1_000L, 30_000L, 120_000L)[r.nextInt(4)]

      val prompt = "PROMPT-$seed-$job"
      val image = r.nextInt(5) == 0
      val allowFallback = r.nextInt(4) != 0
      val choice = if (r.nextBoolean()) Job.CHAT.default else ModelChoice(Service.GEMINI, "gemini-3.5-flash-lite")
      val stopAfter = if (r.nextInt(6) == 0) r.nextInt(4) else Int.MAX_VALUE
      val posts = mutableListOf<Post>()
      val sleeps = mutableListOf<Long>()
      val events = mutableListOf<Pair<String, KeyEvent>>()
      val startCurrent = Service.entries.associateWith { ring.current(it) }
      var stopped = false

      val transport = Transport { url, headers, _, _ ->
        val key = headers.getValue("Authorization").removePrefix("Bearer ")
        val service = Service.entries.first { url.startsWith(it.baseUrl) }
        val w = worldOf(key)
        if (posts.size > 1_000) throw AssertionError("over 1,000 posts in one job")
        fun reply(code: Int, body: String = "{}", retry: Long? = null): HttpReply {
          val reply = HttpReply(code, body, retry)
          posts += Post(service, key, code, clock, isRefused(reply))
          return reply
        }
        when (w.kind) {
          Kind.GOOD -> reply(200, OK_BODY)
          Kind.R401 -> reply(401, """{"error":"invalid key"}""")
          Kind.R403 -> reply(403, """{"error":"forbidden"}""")
          Kind.UNKNOWN400 -> reply(400, """{"error":{"message":"API key not valid. Please pass a valid API key.","status":"API_KEY_INVALID"}}""")
          Kind.LIMITED -> {
            if (w.limitedUntil == 0L) w.limitedUntil = clock + listOf(2_000L, 9_000L, 70_000L, 600_000L)[r.nextInt(4)]
            if (clock >= w.limitedUntil) { w.kind = Kind.GOOD; w.limitedUntil = 0L; reply(200, OK_BODY) }
            else when (w.hint) {
              0 -> reply(429, "{}", w.limitedUntil - clock)
              1 -> reply(429, """{"error":{"details":[{"retryDelay":"${(w.limitedUntil - clock) / 1000}s"}]}}""")
              else -> reply(429, """{"error":"slow down"}""")
            }
          }
          Kind.IO -> {
            if (w.ioLeft == 0) w.ioLeft = 1 + r.nextInt(5)
            w.ioLeft--
            if (w.ioLeft == 0) { w.kind = Kind.GOOD; reply(200, OK_BODY) }
            else { posts += Post(service, key, null, clock); throw IOException("connection reset") }
          }
          Kind.TIMEOUT -> { posts += Post(service, key, null, clock); throw SocketTimeoutException("read timed out") }
          Kind.DROP_ONCE, Kind.DROP, Kind.DROP_ANSWERED -> {
            val answered = w.kind == Kind.DROP_ANSWERED
            if (w.kind == Kind.DROP_ONCE) w.kind = Kind.GOOD
            posts += Post(service, key, null, clock, drop = true, answered = answered)
            throw DroppedException(answered)
          }
          Kind.S500 -> reply(500, """{"error":"internal"}""")
          Kind.G504 -> reply(504, "gateway timeout")
          Kind.BIG413 -> reply(413, """{"error":"too large","echo":"$prompt ${stored.joinToString(" ")}"}""")
          Kind.ECHO400 -> reply(400, """{"error":"bad request","echo":"$prompt ${stored.joinToString(" ")}"}""")
          Kind.MALFORMED_ALWAYS -> reply(400, """{"error":{"code":"output_parse_failed"}}""")
          Kind.MALFORMED_ONCE -> {
            if (w.malformedLeft == 0) { w.malformedLeft = 1; reply(400, """{"error":{"code":"tool_use_failed"}}""") }
            else { w.malformedLeft = 0; w.kind = Kind.GOOD; reply(200, OK_BODY) }
          }
        }
      }
      val provider = Provider(
        ring, transport,
        sleep = { ms -> sleeps += ms; clock += ms },
        onKey = { label, event -> events += label to event },
        stop = { (posts.size >= stopAfter).also { if (it) stopped = true } },
      )
      val messages = listOf(Msgs.system("You help."), if (image) Msgs.user(prompt, listOf("AAAA")) else Msgs.user(prompt))
      val outcome: Any = try {
        provider.chat(choice, messages, maxTokens = 50, allowFallback = allowFallback)
      } catch (e: AiError) {
        e
      } catch (e: CancellationException) {
        e
      }
      val tag = "job $job ${choice.service} image=$image fallback=$allowFallback stopAfter=$stopAfter -> " +
        (if (outcome is ModelTurn) "served ${outcome.served.service}" else if (outcome is AiError) "${outcome.kind}" else "cancelled") +
        " posts=" + posts.joinToString(",") { "${it.service.label}:${it.key.takeLast(4)}:${it.code}" }
      trace += tag
      try {
        checkJob(stored, ring, choice, image, allowFallback, stopAfter, posts, sleeps, events, startCurrent, outcome, prompt)
      } catch (e: AssertionError) {
        throw AssertionError("seed $seed job $job: ${e.message}\n" + trace.takeLast(8).joinToString("\n"), e)
      }
    }
  }

  private fun checkJob(
    stored: List<String>, ring: KeyRing, choice: ModelChoice, image: Boolean, allowFallback: Boolean, stopAfter: Int, posts: List<Post>, sleeps: List<Long>,
    events: List<Pair<String, KeyEvent>>, startCurrent: Map<Service, Int>, outcome: Any, prompt: String,
  ) {
    val all = ring.all
    for (p in posts) {
      if (serviceOf(p.key) != p.service) fail("a ${serviceOf(p.key)} key went to ${p.service}")
      if (p.key !in ring.keys(p.service)) fail("a key outside the ring was posted")
      if (stored.none { it.trim() == p.key }) fail("a key the owner no longer has was posted")
    }
    // Three rounds at most: no key answers 429 more than three times in one job, and Groq's malformed output is redone once.
    for ((key, n) in posts.filter { it.code == 429 }.groupingBy { it.key }.eachCount()) if (n > 3) fail("key ${key.takeLast(4)} hit its limit $n times in one job")
    for (i in 2 until posts.size) {
      if ((i - 2..i).all { posts[it].code == 400 && posts[it].key == posts[i].key && !posts[it].refused } && posts[i].key == posts[i - 1].key) {
        fail("the same 400 was sent three times in a row")
      }
    }
    val refused = HashSet<String>()
    for (p in posts) {
      if (p.key in refused) fail("key ${p.key.takeLast(4)} was posted again after it was refused")
      if (p.refused) refused += p.key
    }
    // One retry in the whole job after a drop, with the same key, and none once part of the answer came.
    val drops = posts.withIndex().filter { it.value.drop }
    if (drops.size > 2) fail("${drops.size} dropped tries in one job")
    drops.getOrNull(1)?.let { if (it.index != posts.lastIndex) fail("posted after a second drop") }
    drops.firstOrNull { it.value.answered }?.let { if (it.index != posts.lastIndex) fail("posted again after part of the answer came") }
    drops.firstOrNull()?.let { (i, p) -> posts.getOrNull(i + 1)?.let { if (it.key != p.key) fail("the retry after a drop used another key") } }
    // Every key once a round, three rounds, each post at most 4 tries (3 retries after a dropped connection) plus Groq's one redo.
    val bound = (all.size * 3) * 5
    if (posts.size > bound) fail("${posts.size} posts for ${all.size} keys")
    if (sleeps.any { it < 0 || it > 60_000 }) fail("a wait of ${sleeps.maxOrNull()} ms")
    if (sleeps.sum() > 2 * 60_000L + posts.size * 7_000L) fail("waited ${sleeps.sum()} ms in all")
    if (posts.size > stopAfter) fail("${posts.size} posts after the stop at $stopAfter")
    if (image || !allowFallback) for (p in posts) if (p.service != choice.service) fail("a request tied to ${choice.service} went to ${p.service}")
    for ((label, _) in events) {
      for (k in all) if (k.length > 4 && label.contains(k)) fail("a key label holds a whole key")
    }
    // The first post to a service in a job goes to the key the ring was using.
    for (service in Service.entries) {
      val first = posts.firstOrNull { it.service == service } ?: continue
      val keys = ring.keys(service)
      assertEquals("first $service key", keys[startCurrent.getValue(service) % keys.size], first.key)
    }
    when (outcome) {
      is ModelTurn -> {
        val last = posts.last()
        assertEquals(200, last.code)
        assertEquals(last.service, outcome.served.service)
        assertEquals("the ring keeps the key that answered", ring.keys(last.service).indexOf(last.key), ring.current(last.service))
      }
      is AiError -> {
        val text = (outcome.message.orEmpty() + " " + outcome.detail.orEmpty())
        for (k in all) if (text.contains(k)) fail("the ${outcome.kind} error holds a whole key: ${outcome.message}")
        for (k in all) for (piece in k.windowed(8)) if (outcome.message.orEmpty().contains(piece)) fail("the ${outcome.kind} error holds part of a key: ${outcome.message}")
        if (outcome.detail.orEmpty().contains(prompt)) fail("the log detail holds the prompt")
        if (outcome.kind !in setOf(AiError.Kind.BAD_REQUEST, AiError.Kind.TOO_LARGE) && outcome.message.orEmpty().contains(prompt)) fail("a ${outcome.kind} error holds the prompt")
        val usable = listOfNotNull(choice, if (!allowFallback || image) null else fallbackFor(Job.CHAT, choice.service)).filter { ring.keys(it.service).isNotEmpty() }
        when (outcome.kind) {
          AiError.Kind.AUTH -> if (usable.isNotEmpty()) {
            val keys = usable.flatMap { ring.keys(it.service) }
            for (k in keys) if (posts.none { it.key == k && it.refused }) fail("AUTH (every key refused) but ${k.takeLast(4)} was not refused")
          } else if (posts.isNotEmpty()) fail("posted with no usable key")
          AiError.Kind.RATE -> if (posts.none { it.code == 429 }) fail("RATE without a 429")
          AiError.Kind.SERVER -> if (posts.lastOrNull()?.code?.let { it >= 500 || it == 200 } != true) fail("SERVER after ${posts.lastOrNull()?.code}")
          AiError.Kind.TIMEOUT -> if (posts.lastOrNull()?.code !in setOf(null, 504, 524)) fail("TIMEOUT after ${posts.lastOrNull()?.code}")
          AiError.Kind.DROPPED -> if (posts.none { it.drop } || posts.last().code != null) fail("DROPPED after ${posts.lastOrNull()?.code}")
          AiError.Kind.OFFLINE -> if (posts.any { it.drop } || posts.takeLast(4).any { it.code != null }) fail("OFFLINE but the last tries answered")
          AiError.Kind.TOO_LARGE -> if (posts.lastOrNull()?.code != 413 || posts.count { it.code == 413 } != 1) fail("TOO_LARGE after ${posts.map { it.code }}")
          AiError.Kind.BAD_REQUEST -> if (posts.lastOrNull()?.code != 400) fail("BAD_REQUEST after ${posts.lastOrNull()?.code}")
        }
      }
      is CancellationException -> if (posts.size < stopAfter) fail("cancelled before the stop")
    }
  }

  @Test fun theProviderHandsOverKeysWithoutLoopingOrLeakingThroughSeededRuns() {
    for (seed in 0 until SEEDS) runSeed(seed)
  }

  @Test fun onlySameSignedAppsTheOwnerTurnedOnAreLetIn() {
    val hub = "com.haroon.aihub"
    val names = listOf(
      hub, "com.haroon.inflow", "com.haroon.pdfeditor", "com.haroon.designeditor", "com.haroon.strongroom", "com.haroon.strongroom.synctest",
      "com.haroon.strongroomx", "com.evil.app", "com.haroon.deputy",
    )
    for (seed in 0 until 2_000) {
      val r = Random(seed)
      val pkgs = (0 until r.nextInt(4)).map { names[r.nextInt(names.size)] }.distinct()
      val same = r.nextInt(4) != 0
      val switches = names.filter { r.nextInt(3) == 0 }.associateWith { r.nextBoolean() }
      val d = decideCallers(pkgs, same, switches, hub)
      val msg = "seed $seed pkgs=$pkgs same=$same switches=$switches -> $d"
      val allowed = d == Decision.Allow
      if (pkgs.isEmpty()) assertTrue(msg, !allowed)
      if (pkgs.any { it == "com.haroon.strongroom" || it.startsWith("com.haroon.strongroom.") }) assertTrue(msg, !allowed)
      if (allowed) {
        for (p in pkgs) assertTrue(msg, p == hub || (same && switches[p] == true))
      } else {
        // Denied only for a reason: one of the packages is Strongroom, unsigned, switched off or undecided (or none could be named).
        assertTrue(msg, pkgs.isEmpty() || pkgs.any { p -> CallerPolicy.decide(p, same, switches, hub) is Decision.Deny })
        val ask = (d as Decision.Deny).ask
        if (ask != null) assertTrue(msg, same && switches[ask] == null && !CallerPolicy.isStrongroom(ask) && ask != hub && ask in pkgs)
      }
    }
  }

  @Test fun theLogAndThePendingListStayCappedNewestFirst() {
    for (seed in 0 until 100) {
      val r = Random(seed)
      var log = CallLog.parse(null)
      var pending = PendingApps.parse(null)
      var now = 1_000_000L
      repeat(r.nextInt(600)) { i ->
        now += listOf(-120_000L, 0L, 1_000L, 59_999L, 60_000L, 3_600_000L)[r.nextInt(6)]
        val call = LoggedCall("com.app${r.nextInt(30)}", "chat", "groq", now, if (r.nextBoolean()) "rate" else null, if (r.nextBoolean()) 429 else null, r.nextBoolean(), if (r.nextBoolean()) "fields choices, data 2" else null)
        log = CallLog.add(log, call)
        // Through JSON now and then (as the store keeps it): the round trip keeps every row.
        if (i % 50 == 0) assertEquals("seed $seed: the log's round trip", log, CallLog.parse(CallLog.toJson(log)))
        if (log.size > CallLog.CAP) fail("seed $seed: ${log.size} calls kept")
        assertEquals("seed $seed: newest call first", call, log.first())
        val pkg = "com.app${r.nextInt(40)}"
        val before = pending
        val next = PendingApps.record(pending, pkg, now)
        if (next != null) pending = PendingApps.parse(PendingApps.toJson(next)).also { assertEquals("seed $seed: the pending round trip", next, it) }
        if (pending.size > PendingApps.CAP) fail("seed $seed: ${pending.size} pending apps")
        if (pending.map { it.pkg }.distinct().size != pending.size) fail("seed $seed: a package listed twice")
        val old = before.firstOrNull { it.pkg == pkg }
        if (next == null) assertTrue("seed $seed step $i: skipped a write for a quiet package", old != null && now - old.lastMs in 0 until PendingApps.QUIET_MS)
        else assertEquals("seed $seed: newest pending first", PendingApp(pkg, now), pending.first())
      }
    }
  }
}
