package expo.modules.designmedia.core

import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

/**
 * Seeded state machine over Design Editor's media queue: the real reducer (reduce, nextRunnable, shownQueue, withoutDuplicateScans,
 * nextSizeAttempt, the QueueStore codec) driven by a model of MediaJobService's single handler thread (pump, attempt, finishedWith,
 * completed, retry, publish, fail, cancel, clear, onTimeout, onCreate after a kill). Random moves: enqueue videos and scans, the runner
 * finishing (written, too big, nothing made, failed), progress, cancel one or all, resume, remove, clear, the foreground time-out, a
 * process kill and the restart, a late answer from an aborted runner, and a queue file that no longer parses.
 *
 * Invariants after every move: at most one job runs, and only the one the service is running; a finished job never changes again;
 * a done job has its one output and full progress, a failed one its message; nothing waiting or running is removed; no job starts twice
 * without being queued again; at most one scan waits or runs; the stored queue reads back as written; a dead service shows nothing running.
 */
class MediaQueueStateMachineTest {
  private class Rng(seed: Long) {
    private var s = seed * 0x9E3779B97F4A7C15uL.toLong() + 1
    fun next(): Long {
      s = s xor (s shl 13); s = s xor (s ushr 7); s = s xor (s shl 17)
      return s
    }
    fun int(n: Int) = ((next() ushr 1) % n).toInt()
    fun chance(p: Int) = int(100) < p
    fun <T> pick(xs: List<T>) = xs[int(xs.size)]
  }

  private class MemFile : TextFile {
    var text: String? = null
    override fun read() = text
    override fun write(text: String) {
      this.text = text
    }
  }

  private class Run(val jobId: String, var plan: Plan, var mode: String) {
    var aborted = false
    var finished = false
    var tries = 0
  }

  private val template = decodeJobs(fixtureText("job-examples.json"))[0]
  private val sizePlan = template.plan as SizePlan

  private inner class Service(private val r: Rng, val log: MutableList<String>) {
    val file = MemFile()
    val store = QueueStore(file)
    var alive = true
    var current: Run? = null
    var cbrOnly = false
    val aborted = mutableListOf<Run>()
    val starts = mutableMapOf<String, Int>()
    private var clock = 1_000L
    private var nextId = 0

    private fun now() = ++clock

    fun record(e: QueueEvent) {
      store.save(reduce(store.load(), e))
    }

    // onCreate: a fresh process marks what was running as interrupted.
    fun create() {
      alive = true
      current = null
      record(QueueEvent.Interrupt)
    }

    private fun ensureAlive() {
      if (!alive) create()
    }

    // PhotoSearch.startIndex: reads the shown queue, cancels the paused or interrupted scans it replaces, then enqueues the new one
    // (an empty enqueue only wakes a dead service). Its read races the service, so a scan can still arrive twice: withoutDuplicateScans.
    fun startIndex(stale: List<Job>?) {
      val start = planIndexStart(shownQueue(stale ?: store.load(), alive), "j${nextId++}")
      start.stale.forEach { cancel(it) }
      if (!alive || start.job != null) enqueueJobs(listOfNotNull(start.job))
    }

    fun enqueue() = enqueueJobs(
      (0..r.int(3)).map {
        val id = "j${nextId++}"
        template.copy(id = id, inputId = "content://in/$id", inputName = "$id.mp4", plan = sizePlan.copy(targetBytes = sizePlan.targetBytes, attempt = 1))
      },
    )

    private fun enqueueJobs(jobs: List<Job>) {
      ensureAlive()
      val fresh = withoutDuplicateScans(store.load(), jobs.map { it.copy(state = JobState.QUEUED, progress = 0.0, attempt = 1, outputs = emptyList(), error = null) })
      cbrOnly = cbrOnlyAfter(cbrOnly, fresh, r.chance(30))
      record(QueueEvent.Enqueue(fresh))
      pump()
    }

    fun pump() {
      if (current != null) return
      val next = nextRunnable(store.load()) ?: return
      if (r.chance(5)) { // the input can no longer be read, or there is no room
        fail(next.id, "couldnt-open")
        pump()
        return
      }
      val run = Run(next.id, next.plan, if (cbrOnly) "cbr" else "cbr")
      current = run
      starts[next.id] = (starts[next.id] ?: 0) + 1
      record(QueueEvent.Start(next.id, now()))
      attempt(run)
    }

    private fun attempt(run: Run) {
      run.tries++
      run.finished = false
      if (r.chance(3)) { // the runner did not start
        fail(run.jobId, failureMessage(run.plan))
        pump()
      }
    }

    // The runner reports; an aborted run's answer is dropped (finishedWith returns when aborted).
    fun finish(run: Run, written: Boolean, bytes: Long) {
      if (run.aborted || run.finished) return
      run.finished = true
      if (!written) return encoderFailed(run)
      val plan = run.plan
      if (plan is PhotoIndexPlan) {
        record(QueueEvent.Done(run.jobId, emptyList(), now()))
        release(run)
        pump()
        return
      }
      if (bytes == 0L) return encoderFailed(run)
      if (plan is SizePlan) {
        record(QueueEvent.Attempt(run.jobId, AttemptLog(plan.attempt, plan.plannedBytes, bytes, 1.0, run.mode)))
        when (val n = nextSizeAttempt(plan, bytes)) {
          is Next.Publish -> publish(run)
          is Next.Retry -> {
            run.plan = n.plan
            record(QueueEvent.Retry(run.jobId, n.plan))
            attempt(run)
          }
          is Next.GaveUp -> { fail(run.jobId, n.detail ?: "over-target"); pump() }
        }
      } else {
        publish(run)
      }
    }

    private fun encoderFailed(run: Run) {
      if (run.mode == "cbr" && !cbrOnly) {
        run.mode = "vbr"
        attempt(run)
      } else {
        fail(run.jobId, failureMessage(run.plan))
        pump()
      }
    }

    private fun publish(run: Run) {
      if (r.chance(5)) {
        fail(run.jobId, "couldnt-save")
        pump()
        return
      }
      release(run)
      record(QueueEvent.Done(run.jobId, listOf(Output("${run.jobId}.mp4", "ref", 10)), now()))
      pump()
    }

    fun fail(id: String, message: String) {
      current?.takeIf { it.jobId == id }?.let { abort(it) }
      record(QueueEvent.Fail(id, message, now()))
    }

    private fun abort(run: Run) {
      run.aborted = true
      aborted += run
      release(run)
    }

    private fun release(run: Run) {
      if (current === run) current = null
    }

    fun progress(f: Double) {
      current?.let { record(QueueEvent.Progress(it.jobId, f)) }
    }

    fun cancel(id: String) {
      ensureAlive()
      current?.takeIf { id == "all" || it.jobId == id }?.let { abort(it) }
      record(QueueEvent.Cancel(id))
      pump()
    }

    fun resume() {
      ensureAlive()
      record(QueueEvent.Resume)
      pump()
    }

    fun remove(id: String) {
      ensureAlive()
      record(QueueEvent.Remove(id))
      pump()
    }

    fun clear() {
      ensureAlive()
      current?.let { abort(it) }
      record(QueueEvent.Cancel("all"))
      store.save(emptyList())
    }

    // onTimeout: leave the foreground, stop the run and mark it paused; the service then ends.
    fun timeout() {
      if (!alive) return
      current?.let { abort(it) }
      record(QueueEvent.Pause)
      alive = false
    }

    // The process dies: the runner dies with it, the file keeps whatever it said.
    fun kill() {
      current = null
      alive = false
    }
  }

  @Test fun theQueueKeepsItsRulesUnderRandomMoves() {
    for (seed in 1L..250L) runSeed(seed, 120)
  }

  private fun runSeed(seed: Long, steps: Int) {
    val r = Rng(seed)
    val log = mutableListOf<String>()
    val s = Service(r, log)
    val finished = mutableMapOf<String, Job>()
    var lastStarts = emptyMap<String, Int>()
    var before = emptyList<Job>()
    var lostRow: String? = null
    for (step in 0 until steps) {
      val ids = s.store.load().map { it.id }
      val wasAlive = s.alive
      val move = r.int(100)
      when {
        move < 14 -> { log += "enqueue"; s.enqueue() }
        move < 18 -> { log += "scan"; s.startIndex(if (r.chance(30)) before else null) } // the read can race the service
        move < 45 -> s.current?.let { run ->
          val written = r.chance(85)
          val bytes = when (r.int(4)) { 0 -> 0L; 1 -> sizePlan.targetBytes * 2; else -> sizePlan.targetBytes / 2 }
          log += "finish ${run.jobId} written=$written bytes=$bytes"
          s.finish(run, written, bytes)
        } ?: run { log += "pump"; if (s.alive) s.pump() }
        move < 52 -> { log += "progress"; s.progress(r.int(101) / 100.0) }
        move < 60 -> { val id = if (r.chance(30) || ids.isEmpty()) "all" else r.pick(ids); log += "cancel $id"; s.cancel(id) }
        move < 67 -> { log += "resume"; s.resume() }
        move < 74 -> if (ids.isNotEmpty()) { val id = r.pick(ids); log += "remove $id"; s.remove(id) }
        move < 76 -> { log += "clear"; s.clear() }
        move < 81 -> { log += "timeout"; s.timeout() }
        move < 86 -> { log += "kill"; s.kill() }
        move < 92 -> if (s.aborted.isNotEmpty()) { val run = r.pick(s.aborted); log += "late answer ${run.jobId}"; s.finish(run, true, 1) }
        move < 94 -> { log += "corrupt file"; s.file.text = if (r.chance(50)) "{not json" else "[{\"id\":1}]" }
        else -> { log += "restart"; if (!s.alive) s.create() }
      }
      val jobs = s.store.load()
      fun check(ok: Boolean, what: String) {
        if (!ok) fail("seed=$seed step=$step: $what\nmoves=${log.takeLast(12)}\njobs=${jobs.map { "${it.id}:${it.state.wire}" }}")
      }
      val running = jobs.filter { it.state == JobState.RUNNING }
      check(running.size <= 1, "two jobs running")
      // A queue file that no longer parsed can lose the running row; the run then ends with nothing to update.
      if (log.lastOrNull() == "corrupt file") lostRow = s.current?.jobId
      if (s.current == null || s.current?.jobId != lostRow) lostRow = null
      val expected = listOfNotNull(s.current?.jobId).filter { it != lostRow }
      if (s.alive) check(running.map { it.id } == expected, "running ${running.map { it.id }} but the service runs ${s.current?.jobId}")
      check(shownQueue(jobs, s.alive).none { it.state == JobState.RUNNING } || s.alive, "a dead service shows a job working")
      check(jobs.count { it.plan == PhotoIndexPlan && (it.state == JobState.QUEUED || it.state == JobState.RUNNING) } <= 1, "two scans waiting or running")
      check(jobs.map { it.id }.distinct().size == jobs.size, "a job id twice")
      check(jobs.all { it.progress in 0.0..1.0 }, "progress out of range")
      for (j in jobs) {
        when (j.state) {
          JobState.DONE -> check(j.progress == 1.0 && j.finishedAt != null && j.outputs.size == (if (j.plan == PhotoIndexPlan) 0 else 1), "done without its output")
          JobState.FAILED -> check(j.error != null && j.finishedAt != null, "failed without a message")
          else -> check(j.outputs.isEmpty(), "outputs on an unfinished job")
        }
        finished[j.id]?.let { check(it == j, "finished job ${j.id} changed: ${it.state.wire} -> ${j.state.wire}") }
        if (j.state == JobState.DONE || j.state == JobState.FAILED || j.state == JobState.CANCELLED) finished[j.id] = j
      }
      // A row may leave the list only by Remove (finished, interrupted or paused rows), a clear, a corrupt file, or a new scan replacing a finished scan.
      val lastMove = log.lastOrNull().orEmpty()
      val gone = before.filter { b -> jobs.none { it.id == b.id } }
      if (!lastMove.startsWith("clear") && !lastMove.startsWith("corrupt")) for (gRow in gone) {
        // what a dead process left as running is interrupted once the service is back
        val g = if (gRow.state == JobState.RUNNING && !wasAlive) gRow.copy(state = JobState.INTERRUPTED) else gRow
        val byRemove = lastMove == "remove ${g.id}" && g.state != JobState.RUNNING && g.state != JobState.QUEUED
        // a new scan cancels the paused or interrupted scan it replaces, and drops the finished ones
        val byScan = lastMove == "scan" && g.plan == PhotoIndexPlan && g.state != JobState.QUEUED && g.state != JobState.RUNNING
        check(byRemove || byScan, "${g.id} (${g.state.wire}) left the list on '$lastMove'")
      }
      for (g in gone) finished.remove(g.id)
      // A job starts again only after it was queued again (Resume of an interrupted or paused job).
      // A row the file still says is running after a kill counts as interrupted once the service is back.
      for ((id, n) in s.starts) if (n > (lastStarts[id] ?: 0)) check(
        before.firstOrNull { it.id == id }?.state.let { it == null || it == JobState.QUEUED || it == JobState.PAUSED || it == JobState.INTERRUPTED || (it == JobState.RUNNING && !wasAlive) },
        "$id started again from ${before.firstOrNull { it.id == id }?.state}",
      )
      // The codec: what is stored reads back the same.
      if (step % 3 == 0) check(QueueStore(MemFile().also { it.write(encodeJobs(jobs)) }).load() == jobs, "the queue file does not read back")
      lastStarts = s.starts.toMap()
      before = jobs
    }
  }

  @Test fun aQueueFileThatDoesNotParseOrHasABadRowReadsAsWhatItCan() {
    val f = MemFile()
    val store = QueueStore(f)
    f.text = "{not json"
    assertEquals(emptyList<Job>(), store.load())
    f.text = "[{\"id\":1}," + encodeJob(template) + "]"
    assertEquals(listOf(template), store.load())
  }
}
