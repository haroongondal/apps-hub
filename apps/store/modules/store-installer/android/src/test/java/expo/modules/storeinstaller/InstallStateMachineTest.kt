package expo.modules.storeinstaller

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Seeded state-machine test of the Store's install jobs, as `Installer.download`/`fetch`/`commit`, `InstallWorker.doWork`
 * and `Installer.abandonStaleSessions` run them, with the pure decisions they use (DownloadResume, ApkVerifier,
 * SessionSweep). Several apps download at once into one cache folder, interleaved chunk by chunk, against a server that
 * honours Range, ignores it, answers 416, sends the wrong part, drops the connection or has a different file; time jumps;
 * Store goes to the background (DOWNLOADED, kept for a tap) and is killed mid-commit. After every step: nothing is
 * committed unless its bytes match the release's SHA-256, package and signing key; one job commits at most once; cleanup
 * never deletes the part a running download writes to, nor a verified file on its way to commit; a crash's open session is
 * abandoned only when no job for its package runs, and a committed one never.
 */
class InstallStateMachineTest {
  private val key = "a".repeat(64)

  private class Apk(val pkg: String, val cert: String, val payload: String) {
    val bytes: ByteArray get() = "$pkg|$cert|$payload".toByteArray()
  }

  private fun parse(bytes: ByteArray): Triple<String?, String, List<String>> {
    val parts = String(bytes).split('|')
    val pkg = parts.getOrNull(0)?.takeIf { parts.size == 3 && it.startsWith("com.") }
    return Triple(pkg, ApkVerifier.sha256(bytes), if (pkg == null) emptyList() else listOf(parts[1]))
  }

  private class FileEntry(var bytes: ByteArray, var mtime: Long)

  private enum class Stage { FETCH, TRANSFER, VERIFY, COMMIT, DONE }

  private class Job(val pkg: String, val sha: String, val cert: String, val server: ByteArray) {
    var stage = Stage.FETCH
    var offset = 0L
    var append = false
    var body = ByteArray(0)
    var sent = 0
    var commits = 0
    val apk get() = "${sha.lowercase()}.apk"
    val part get() = "$apk.part"
  }

  private inner class Sim(val seed: Int) {
    val r = Random(seed)
    var now = 1_800_000_000_000L
    val cache = linkedMapOf<String, FileEntry>()
    val jobs = mutableListOf<Job>()
    /** PackageInstaller sessions: id to (package, committed). */
    val sessions = linkedMapOf<Int, Pair<String, Boolean>>()
    var nextSession = 1
    val trace = mutableListOf<String>()

    fun fail(what: String): Nothing = throw AssertionError("seed $seed: $what\n  " + trace.takeLast(15).joinToString("\n  "))

    fun age(name: String) = now - (cache[name]?.mtime ?: now)

    fun release(pkg: String): Job {
      val good = Apk(pkg, key, "v${r.nextInt(1000)}-" + "x".repeat(r.nextInt(5, 60)))
      val listed = when (r.nextInt(12)) {
        0 -> Apk(pkg, "b".repeat(64), good.payload) // signed with another key
        1 -> Apk("com.evil", key, good.payload) // another app
        else -> good
      }
      // The manifest's SHA-256 is the published file's, except when the server serves something else.
      val served = if (r.nextInt(10) == 0) Apk(pkg, key, good.payload + "tampered").bytes else listed.bytes
      return Job(pkg, ApkVerifier.sha256(listed.bytes), key, served)
    }

    /** Installer.fetch's cleanup, then DownloadResume.start. */
    fun beginFetch(j: Job) {
      if (cache.containsKey(j.apk)) {
        cache[j.apk]!!.mtime = now // a kept file is marked busy before its checks
        j.stage = Stage.VERIFY
        return
      }
      for (name in DownloadResume.partsToDelete(cache.keys.map { it to age(it) }, j.part)) delete(name, by = j)
      val part = cache[j.part]
      val start = DownloadResume.start(part?.bytes?.size?.toLong() ?: 0L, part?.let { now - it.mtime } ?: 0L)
      if (start.markPartBusy) part?.mtime = now
      j.offset = start.offset
      request(j)
    }

    fun request(j: Job) {
      val size = j.server.size.toLong()
      val (code, range, length) = when (if (j.offset > 0) r.nextInt(6) else 1) {
        0 -> if (j.offset >= size) Triple(416, null, -1L) else Triple(206, "bytes ${j.offset}-${size - 1}/$size", size - j.offset)
        1 -> Triple(200, null, size)
        2 -> Triple(416, null, -1L)
        3 -> Triple(206, "bytes ${maxOf(0, j.offset - 1)}-${size - 1}/$size", size - j.offset) // the wrong part
        4 -> Triple(503, null, -1L)
        else -> Triple(206, "bytes ${j.offset}-${size - 1}/*", size - j.offset)
      }
      trace += "${j.pkg}: HTTP $code from ${j.offset}"
      when (val reply = DownloadResume.reply(code, j.offset, range, length)) {
        is DownloadResume.Reply.Fail -> {
          if (reply.dropPart) delete(j.part, by = null)
          end(j, "download failed")
        }
        DownloadResume.Reply.DropAndRetry -> {
          delete(j.part, by = null)
          j.offset = 0
          request(j)
        }
        is DownloadResume.Reply.Append -> transfer(j, append = true, from = j.offset)
        is DownloadResume.Reply.Restart -> transfer(j, append = false, from = 0)
      }
    }

    fun transfer(j: Job, append: Boolean, from: Long) {
      // A 206 for the right offset carries the rest of the server's file; a server whose file changed sends its own rest.
      j.body = j.server.copyOfRange(minOf(from.toInt(), j.server.size), j.server.size)
      j.sent = 0
      j.append = append
      j.stage = Stage.TRANSFER
      val part = cache[j.part]
      if (!append || part == null) cache[j.part] = FileEntry(ByteArray(0), now) else part.mtime = now
    }

    /** One chunk of a running download; a dropped connection fails the job and keeps the part. */
    fun chunk(j: Job) {
      val part = cache[j.part] ?: fail("${j.pkg}'s part was deleted while it downloaded")
      if (r.nextInt(15) == 0) return end(j, "connection dropped")
      val n = minOf(j.body.size - j.sent, 1 + r.nextInt(20))
      part.bytes += j.body.copyOfRange(j.sent, j.sent + n)
      part.mtime = now
      j.sent += n
      if (j.sent < j.body.size) return
      val done = cache.remove(j.part) ?: fail("${j.pkg}'s part vanished before the rename")
      cache[j.apk] = done
      j.stage = Stage.VERIFY
    }

    /** Installer.download's check, then InstallWorker: DOWNLOADED in the background, else commit. */
    fun verify(j: Job) {
      val file = cache[j.apk] ?: fail("${j.pkg}'s verified file was deleted before its checks")
      val (pkg, sha, certs) = parse(file.bytes)
      val why = ApkVerifier.mismatch(j.pkg, j.sha, j.cert, pkg, sha, certs)
      if (why != null) {
        cache.remove(j.apk)
        trace += "${j.pkg}: refused: $why"
        return end(j, "refused")
      }
      if (r.nextInt(4) == 0) {
        trace += "${j.pkg}: downloaded in the background, kept for a tap"
        return end(j, "downloaded")
      }
      j.stage = Stage.COMMIT
    }

    fun commit(j: Job) {
      val file = cache[j.apk] ?: fail("${j.pkg}'s verified file was deleted before commit")
      val (pkg, sha, certs) = parse(file.bytes)
      // The oracle's own check, independent of ApkVerifier.
      if (sha != j.sha || pkg != j.pkg || certs != listOf(key)) fail("${j.pkg}: committed bytes that are not the release ($pkg, $certs)")
      j.commits++
      if (j.commits > 1) fail("${j.pkg}: one job committed twice")
      val id = nextSession++
      if (r.nextInt(8) == 0) {
        sessions[id] = j.pkg to false // killed between createSession and commit
        trace += "${j.pkg}: killed mid-commit, session $id left open"
        return end(j, "killed")
      }
      sessions[id] = j.pkg to true
      trace += "${j.pkg}: committed session $id"
      if (r.nextBoolean()) {
        sessions.remove(id) // installed
        for (name in DownloadResume.filesToClearAfterInstall(cache.keys.map { it to age(it) }, j.apk)) delete(name, by = j)
      }
      end(j, "committed")
    }

    fun end(j: Job, why: String) {
      trace += "${j.pkg}: job ended ($why)"
      j.stage = Stage.DONE
    }

    fun delete(name: String, by: Job?) {
      val owner = jobs.firstOrNull { it !== by && it.stage != Stage.DONE && (it.part == name && it.stage == Stage.TRANSFER || it.apk == name && it.stage in setOf(Stage.VERIFY, Stage.COMMIT)) }
      if (owner != null) fail("${by?.pkg ?: "a reply"} deleted $name, which ${owner.pkg} is using (age ${age(name)} ms)")
      cache.remove(name)
    }

    fun step() {
      when (r.nextInt(12)) {
        0, 1 -> { // the owner taps Update (one unique job per package: KEEP)
          val pkg = listOf("com.haroon.deputy", "com.haroon.inflow", "com.haroon.halo").random(r)
          if (jobs.none { it.pkg == pkg && it.stage != Stage.DONE }) {
            val reuse = jobs.lastOrNull { it.pkg == pkg }?.takeIf { r.nextBoolean() }
            val j = reuse?.let { Job(it.pkg, it.sha, it.cert, it.server) } ?: release(pkg)
            jobs += j
            trace += "$pkg: job started"
            beginFetch(j)
          }
        }
        2 -> now += r.nextLong(0, 5_000)
        3 -> { // a long gap: running reads time out (the part is kept); a job frozen with the app is stopped by WorkManager
          jobs.filter { it.stage != Stage.DONE }.forEach { end(it, if (it.stage == Stage.TRANSFER) "read timed out" else "stopped") }
          now += listOf(10 * 60_000L, 40 * 60_000L, 8 * 86_400_000L).random(r)
        }
        4 -> { // Store starts: SessionSweep
          val busy = jobs.filter { it.stage != Stage.DONE }.map { it.pkg }.toSet()
          val abandon = SessionSweep.toAbandon(sessions.map { (id, s) -> SessionSweep.Info(id, s.first, s.second) }, busy)
          for (id in abandon) {
            val (pkg, committed) = sessions[id]!!
            if (committed) fail("abandoned committed session $id")
            if (pkg in busy) fail("abandoned session $id while $pkg's job runs")
            sessions.remove(id)
          }
          if (sessions.values.any { !it.second && it.first !in busy }) fail("an open session was left with no job")
        }
        else -> jobs.filter { it.stage != Stage.DONE }.randomOrNull(r)?.let { j ->
          now += r.nextLong(0, 2_000)
          when (j.stage) {
            Stage.TRANSFER -> chunk(j)
            Stage.VERIFY -> verify(j)
            Stage.COMMIT -> commit(j)
            else -> Unit
          }
        }
      }
    }
  }

  @Test fun nothingIsInstalledUncheckedOrTwiceAndCleanupSparesWhatIsInUse() {
    var commits = 0
    var resumed = 0
    for (seed in 1..400) {
      val sim = Sim(seed)
      repeat(250) { sim.step() }
      commits += sim.jobs.sumOf { it.commits }
      resumed += sim.trace.count { "HTTP 206" in it }
    }
    assertTrue("the test reaches commits ($commits) and resumed downloads ($resumed)", commits > 200 && resumed > 100)
  }

  @Test fun eachNewVersionIsAnnouncedOnceAndEveryHigherOneIsAnnounced() {
    for (seed in 1..500) {
      val r = Random(seed)
      val pkgs = listOf("com.haroon.deputy", "com.haroon.inflow", "com.haroon.store")
      val installed = pkgs.associateWith { 1L }.toMutableMap()
      val offered = pkgs.associateWith { 1L }.toMutableMap()
      var memory = ""
      val announced = mutableMapOf<String, Long>() // the version last told about, while the app stays outdated
      repeat(100) { step ->
        when (r.nextInt(5)) {
          0 -> pkgs.random(r).let { offered[it] = offered[it]!! + 1 + r.nextInt(2) } // a release
          1 -> pkgs.random(r).let { offered[it] = maxOf(1L, offered[it]!! - 1) } // a rollback
          2 -> pkgs.random(r).let { installed[it] = offered[it]!! } // the owner updates
          else -> Unit
        }
        val certs = if (r.nextInt(20) == 0) listOf("b".repeat(64)) else listOf(UpdateNotices.SIGNING_CERT_SHA256)
        val outdated = pkgs.mapNotNull { UpdateNotices.outdated(it, it, installed[it], certs, offered[it]!!) }
        val decision = UpdateNotices.decide(outdated, UpdateNotices.decode(memory))
        memory = UpdateNotices.encode(decision.remembered)
        val at = "seed $seed step $step"
        for (o in outdated) {
          val told = announced[o.packageName]
          val news = told == null || told < o.versionCode
          assertEquals("$at ${o.packageName} ${o.versionCode} (told $told)", news, o in decision.toNotify)
        }
        assertTrue("$at: announced an app that is not outdated", decision.toNotify.all { it in outdated })
        for (pkg in pkgs) {
          val o = outdated.firstOrNull { it.packageName == pkg }
          // Up to date (or not ours to update): the next release is news again. A rollback lowers what was told.
          if (o == null) announced.remove(pkg) else announced[pkg] = o.versionCode
        }
        assertEquals("seed $seed: memory round trip", decision.remembered, UpdateNotices.decode(memory))
      }
    }
  }
}
