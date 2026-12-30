package expo.modules.aihubcore.android

import android.content.Context
import android.os.ParcelFileDescriptor
import android.os.RemoteException
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Base64
import expo.modules.aihubcore.IAiHubCallback
import expo.modules.aihubcore.core.Admission
import expo.modules.aihubcore.core.AiError
import expo.modules.aihubcore.core.BadRequest
import expo.modules.aihubcore.core.CallLog
import expo.modules.aihubcore.core.Job
import expo.modules.aihubcore.core.JobCount
import expo.modules.aihubcore.core.KeyEvent
import expo.modules.aihubcore.core.KeyHealth
import expo.modules.aihubcore.core.KeyRing
import expo.modules.aihubcore.core.ModelChoice
import expo.modules.aihubcore.core.OpenWindow
import expo.modules.aihubcore.core.Outcome
import expo.modules.aihubcore.core.PendingApps
import expo.modules.aihubcore.core.Provider
import expo.modules.aihubcore.core.Queue
import expo.modules.aihubcore.core.QueueItem
import expo.modules.aihubcore.core.Request
import expo.modules.aihubcore.core.Results
import expo.modules.aihubcore.core.Served
import expo.modules.aihubcore.core.Service
import expo.modules.aihubcore.core.Settings
import expo.modules.aihubcore.core.Usage
import expo.modules.aihubcore.core.UsageDays
import expo.modules.aihubcore.core.finishRequest
import expo.modules.aihubcore.core.pauseUnless
import expo.modules.aihubcore.core.readCapped
import expo.modules.aihubcore.core.routeFor
import expo.modules.aihubcore.core.withImage
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit

class Worker(context: Context, enterForeground: () -> Boolean, leaveForeground: () -> Unit) {
  private class Pending(
    val key: String,
    val uid: Int,
    val request: Request,
    val pkg: String,
    val attachment: ParcelFileDescriptor?,
    val size: Long,
    val callback: IAiHubCallback,
    val transport: OkHttpTransport,
  ) {
    var running = false
    var started = false
    @Volatile var settled = false
    lateinit var watch: CallerWatch
  }

  private val own = context.packageName
  private val store = HubStore.get(context)
  private val vault = KeyVault.get(context)
  private val transport = OkHttpTransport()
  private val executor = Executors.newScheduledThreadPool(THREADS)
  private val lock = Any()
  private val queue = Queue()
  private val jobs = HashMap<String, Pending>()
  private val window = OpenWindow({ synchronized(lock) { jobs.isNotEmpty() } }, enterForeground, leaveForeground)
  private var stopped = false
  private var ring = KeyRing(emptyList())

  fun switches(): Map<String, Boolean> = Settings.switches(store.get("app_switches"))

  fun models(): Map<Job, ModelChoice> = Settings.models(store.get("models"))

  fun submit(caller: Caller, requestJson: String?, attachment: ParcelFileDescriptor?, callback: IAiHubCallback) {
    val request = try {
      Request.parse(requestJson.orEmpty())
    } catch (e: BadRequest) {
      close(attachment)
      return send(callback, e.requestId) { it.onError(e.requestId, "invalid", e.message) }
    }
    val id = request.requestId
    val cap = request.attachmentCap
    if (cap != null && attachment == null) {
      return send(callback, id) { it.onError(id, "invalid", "Attach the ${request.attachmentName} to the request.") }
    }
    if (cap == null) close(attachment)
    val file = if (cap == null) null else attachment
    val size = file?.let(::regularFileSize)
    val problem = if (file == null) null else request.attachmentProblem(size != null, size ?: 0)
    if (problem != null) {
      close(file)
      return send(callback, id) { it.onError(id, "invalid", problem) }
    }
    val key = "${caller.uid}:$id"
    val service = Settings.key(routeFor(request, models()).choice.service)
    val p = Pending(key, caller.uid, request, caller.pkg, file, size ?: 0, callback, transport.forOneRequest())
    p.watch = CallerWatch(callback.asBinder()) { cancel(p) }
    if (!p.watch.start()) return close(file)
    val refusal = synchronized(lock) {
      when {
        stopped -> "cancelled" to "AI hub is closing. Try again."
        key in jobs -> "invalid" to "A request with this id is already waiting or running. Use a new requestId."
        !Admission.admits(jobs.values.map { it.uid }, caller.uid) -> "busy" to "Too many requests are waiting. Try again in a moment."
        else -> {
          jobs[key] = p
          queue.enqueue(QueueItem(key, service, request.priority))
          null
        }
      }
    }
    if (refusal != null) {
      p.watch.stop()
      close(file)
      return send(callback, id) { it.onError(id, refusal.first, refusal.second) }
    }
    window.update()
    pump()
  }

  fun cancel(caller: Caller, requestId: String?) {
    cancel(synchronized(lock) { jobs["${caller.uid}:$requestId"] } ?: return)
  }

  private fun cancel(p: Pending) {
    // By identity: the app may have started again and be waiting for a new request under the same id.
    val waiting = synchronized(lock) { (!p.running && jobs[p.key] === p).also { if (it) { queue.cancel(p.key); jobs.remove(p.key) } } }
    // A running job's thread still reads the attachment, so only run() may close it.
    if (waiting) close(p.attachment)
    settle(p) { it.onError(p.request.requestId, "cancelled", "The request was cancelled.") }
    p.transport.cancel()
    window.update()
  }

  fun status(): String {
    val keys = KeyRing(vault.list())
    val now = System.currentTimeMillis()
    val held = synchronized(lock) { Service.entries.associateWith { s -> queue.heldUntil(Settings.key(s))?.takeIf { it > now } } }
    return Settings.status(Service.entries.associateWith { keys.keys(it).size }, held, models())
  }

  fun shutdown() {
    val (all, unstarted) = synchronized(lock) {
      stopped = true
      jobs.values.toList().also { jobs.clear() }.let { it to it.filter { p -> !p.started } }
    }
    // Answered before their threads are interrupted, or an interrupted wait would be answered and logged as a timeout.
    all.forEach { p ->
      settle(p) { it.onError(p.request.requestId, "cancelled", "AI hub stopped before the request finished. Try again.") }
    }
    // Every unfinished job is in `all`, including those whose tasks shutdownNow() drops.
    executor.shutdownNow()
    unstarted.forEach { close(it.attachment) }
    window.update()
  }

  private fun pump() {
    val ready = ArrayList<Pair<QueueItem, Pending>>()
    synchronized(lock) {
      if (stopped) return
      while (true) {
        val item = queue.next(System.currentTimeMillis()) ?: break
        val p = jobs[item.id]
        if (p == null) {
          queue.done(item)
        } else {
          p.running = true
          ready += item to p
        }
      }
    }
    for ((item, p) in ready) {
      try {
        executor.execute { run(item, p) }
      } catch (e: RejectedExecutionException) {
        // Only shutdown() rejects, and it closes the attachment of every job that never started.
        settle(p) { it.onError(p.request.requestId, "cancelled", "AI hub is closing. Try again.") }
      }
    }
  }

  private fun run(item: QueueItem, p: Pending) {
    val id = p.request.requestId
    // A job that had not started when shutdown() ran belongs to shutdown(), which settles it and closes its attachment.
    if (!synchronized(lock) { (!stopped).also { p.started = it } }) return
    try {
      finishRequest(p.request.attachmentName, { execute(p) }, { claim(p) }, { write(p, item, it) }) { out ->
        send(p.callback, id, p.request.job) { if (out.served != null) it.onResult(id, out.served.json) else it.onError(id, out.error, out.message) }
      }
    } finally {
      close(p.attachment)
      synchronized(lock) {
        queue.done(item)
        jobs.remove(p.key)
      }
      window.update()
      pump()
    }
  }

  private fun execute(p: Pending): Served {
    val r = p.request
    val chosen = models()
    val choice = chosen.getValue(r.job)
    // Once cancel() or shutdown() has answered the caller, a rate-limit wait ends and nothing more is sent.
    val stop = { p.settled }
    val provider = Provider(ring(), p.transport, sleep = { pauseUnless(it, stop) }, onKey = ::noteKey, stop = stop, patient = p.pkg != own)
    return when (r.job) {
      Job.CHAT, Job.VISION -> {
        val messages = if (r.job == Job.VISION) withImage(r.messages, r.mime!!, Base64.encodeToString(read(p), Base64.NO_WRAP)) else r.messages
        val route = routeFor(r, chosen)
        val turn = provider.chat(route.choice, messages, r.tools, r.maxTokens, r.reasoningEffort, r.toolChoice, route.fallback)
        Served(Results.chat(turn, r.apiVersion), turn.served.service, JobCount(1, turn.usage.inputTokens, turn.usage.outputTokens, images = if (r.job == Job.VISION) 1 else 0))
      }
      Job.EMBED -> {
        val json = Results.embed(provider.embed(choice, r.texts, r.dimensions), choice.model) { Base64.encodeToString(it, Base64.NO_WRAP) }
        Served(json, choice.service, JobCount(1, texts = r.texts.size.toLong()))
      }
      Job.TRANSCRIBE -> {
        val transcript = provider.transcribe(choice, read(p), r.fileName!!, r.mime!!, r.segments, r.language)
        // Seconds are known only when the caller asked for timed segments; otherwise the call is counted with no seconds.
        Served(Results.transcribe(transcript), choice.service, JobCount(1, audioSeconds = Math.ceil(transcript.segments?.maxOfOrNull { it.end } ?: 0.0).toLong()))
      }
    }
  }

  private fun read(p: Pending): ByteArray {
    val cap = p.request.attachmentCap!!
    val bytes = ParcelFileDescriptor.AutoCloseInputStream(p.attachment).use { readCapped(it, cap, p.size) { p.settled } }
    return bytes ?: throw BadRequest(p.request.requestId, "The ${p.request.attachmentName} is over ${cap / (1024 * 1024)} MB. Send a smaller one.")
  }

  private fun regularFileSize(pfd: ParcelFileDescriptor): Long? = try {
    Os.fstat(pfd.fileDescriptor).takeIf { OsConstants.S_ISREG(it.st_mode) }?.st_size
  } catch (e: ErrnoException) {
    null
  }

  @Synchronized
  private fun ring(): KeyRing = ring.reuseFor(vault.list()).also { ring = it }

  // The counts of an answered request and the log row of any. A lost write must never fail the caller's request, so a write error is dropped.
  private fun write(p: Pending, item: QueueItem, out: Outcome) {
    val e = out.cause
    // A chat set to Groq is served by Gemini when there is no Groq key, so the services that answered 429 are held as well as its own lane.
    if (e?.kind == AiError.Kind.RATE) (e.limited.map(Settings::key) + item.service).toSet().forEach { hold(it, e.retryAfterMs) }
    if (!out.logged) return
    val job = p.request.job
    val service = out.served?.service ?: e?.service ?: runCatching { models().getValue(job).service }.getOrNull() ?: return
    val now = System.currentTimeMillis()
    out.served?.count?.let { c ->
      val day = UsageDays.dayOf(now, TimeZone.getDefault().getOffset(now).toLong())
      runCatching {
        store.update("usage") { Usage.fromJson(it).record(p.pkg, Settings.key(service), c.inputTokens, c.outputTokens, now).recordJob(p.pkg, job.name.lowercase(), day, c).toJson() }
      }
    }
    runCatching { store.update("call_log") { CallLog.toJson(CallLog.add(CallLog.parse(it), out.row(p.pkg, job, service, now))) } }
  }

  fun notePending(pkg: String) {
    runCatching {
      store.update("pending") { PendingApps.record(PendingApps.parse(it), pkg, System.currentTimeMillis())?.let(PendingApps::toJson) }
    }
  }

  // A lost health row must never fail the caller's request, so a write error is dropped.
  private fun noteKey(label: String, event: KeyEvent) {
    runCatching { store.update("key_health") { KeyHealth.fromJson(it).record(label, event, System.currentTimeMillis()).toJson() } }
  }

  private fun hold(service: String, retryAfterMs: Long?) {
    val (wait, until) = synchronized(lock) {
      val now = System.currentTimeMillis()
      queue.onLimited(service, retryAfterMs, now)
      val until = queue.heldUntil(service) ?: now
      (until - now) to until
    }
    runCatching { store.update("key_health") { KeyHealth.fromJson(it).hold(service, until).toJson() } }
    runCatching { executor.schedule({ pump() }, wait, TimeUnit.MILLISECONDS) }
  }

  private fun settle(p: Pending, answer: (IAiHubCallback) -> Unit) {
    if (claim(p)) send(p.callback, p.request.requestId, p.request.job, answer)
  }

  // True once per request: for whoever answers the app.
  private fun claim(p: Pending): Boolean {
    val first = synchronized(lock) { !p.settled.also { p.settled = true } }
    if (first) p.watch.stop()
    return first
  }

  private fun send(callback: IAiHubCallback, id: String, job: Job? = null, answer: (IAiHubCallback) -> Unit) {
    try {
      answer(callback)
    } catch (e: RemoteException) {
      // Binder can report a reply that did not fit as a dead app, so a live one would wait its whole five minutes for nothing.
      val fix = when (job) {
        Job.EMBED -> "Send fewer texts at a time."
        Job.TRANSCRIBE -> "Send a shorter recording."
        else -> "Ask for a shorter answer."
      }
      runCatching { callback.onError(id, "too_large", "The reply was too big to send. $fix") }
    }
  }

  private fun close(pfd: ParcelFileDescriptor?) {
    runCatching { pfd?.close() }
  }

  private companion object {
    const val THREADS = 4
  }
}
