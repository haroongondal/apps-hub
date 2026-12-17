package expo.modules.haloengine.android

import android.app.KeyguardManager
import android.content.Context
import android.database.Cursor
import android.graphics.Color
import android.net.Uri
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import expo.modules.haloengine.applink.AppLinkTarget
import expo.modules.haloengine.core.FlashDecision
import expo.modules.haloengine.core.LinkPulse
import expo.modules.haloengine.core.LinkShares
import expo.modules.haloengine.core.LinkSnapshot
import expo.modules.haloengine.core.LinkSurfaces
import expo.modules.haloengine.core.PulseKind
import expo.modules.haloengine.core.PulseState
import expo.modules.haloengine.core.QuietHours
import expo.modules.haloengine.core.RawRow
import expo.modules.haloengine.core.ReadShare
import expo.modules.haloengine.core.LinkReadLog
import expo.modules.haloengine.core.LinkStatus
import expo.modules.haloengine.core.LinkReadLoop
import expo.modules.haloengine.core.SettingsLinks
import expo.modules.notchisland.android.NotchMedia
import expo.modules.notchisland.core.LinkCardRow
import java.time.LocalTime
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

object Links {
  private const val TIMEOUT_MS = 2_000L
  private val RED = Color.parseColor("#EF4444")
  private val AMBER = Color.parseColor("#F5A524")
  // ':' is not allowed in a package name, so these never share an app's flash slot.
  private val SHIELD_FLASH = FlashDecision("halo:shield", RED, "pulse", 2, 1_500L)
  private val WAITING_FLASH = FlashDecision("halo:waiting", AMBER, "pulse", 1, 2_000L)

  private val main = Handler(Looper.getMainLooper())
  private val reader = Executors.newSingleThreadExecutor { r -> Thread(r, "halo-links").apply { isDaemon = true } }
  private val queries = Executors.newCachedThreadPool { r -> Thread(r, "halo-link-query").apply { isDaemon = true } }
  private var app: Context? = null
  private var pulse = PulseState()
  private val log = LinkReadLog()
  private var bubble: WaitingBubble? = null
  private val read: Runnable = Runnable { loop.read() }
  private val loop: LinkReadLoop = LinkReadLoop(
    links = { app?.let { HaloService.current(it).links } ?: SettingsLinks() },
    query = { share -> app?.let { query(it, share) } ?: emptyList() },
    background = { reader.execute(it) },
    main = { main.post(it) },
    postDelayed = { main.postDelayed(read, it) },
    remove = { main.removeCallbacks(read) },
    clock = ::clock,
    landed = ::landed,
    cleared = ::cleared,
  )
  private val tick = Runnable { evaluate() }

  val snapshot: LinkSnapshot get() = loop.snapshot

  var onChange: (() -> Unit)? = null

  // I9: the Notch card asks at each bind; the row is built from what Halo already read, with no new read and no new switch.
  init {
    NotchMedia.links = ::notchRow
  }

  /** Null while locked (or when the lock cannot be read); Notch checks the lock again before it binds and at every draw. */
  private fun notchRow(): LinkCardRow? {
    val c = app ?: return null
    val locked = runCatching { c.getSystemService(KeyguardManager::class.java).isKeyguardLocked }.getOrDefault(true)
    return LinkSurfaces.notchCard(snapshot, HaloService.current(c).links, locked, System.currentTimeMillis())?.let { LinkCardRow(it.head, it.lines) }
  }

  private fun clock() = SystemClock.elapsedRealtime()

  fun ping(ctx: Context) = main.post { remember(ctx); loop.ping() }

  fun opened(ctx: Context) = main.post { remember(ctx); loop.opened() }

  fun ensureFresh(ctx: Context) = main.post { remember(ctx); loop.stale() }

  fun settingsChanged(ctx: Context) = main.post {
    remember(ctx)
    loop.settingsChanged()
    evaluate()
  }

  fun stop() = main.post {
    loop.stop()
    main.removeCallbacks(tick)
    bubble?.remove()
    bubble = null
  }

  private fun remember(ctx: Context) {
    app = ctx.applicationContext
  }

  private fun cleared() {
    pulse = PulseState()
    log.clear()
    onChange?.invoke()
    NotchMedia.changed()
  }

  private fun landed(s: LinkSnapshot) {
    log.landed(System.currentTimeMillis())
    app?.let { ProbeLog.log(it, "links", "read shield=${s.shield != null} devices=${s.newDevices.size} waiting=${s.suggestions.size + s.deputy.size} briefing=${s.briefing.size}") }
    onChange?.invoke()
    NotchMedia.changed()
    evaluate()
  }

  /**
   * A1: the Links screen's status lines, from Halo's own last read: which source answered and how many rows Halo kept, per
   * switch that is on now. Counts, ids and a time only; never a title, line or name from another app. Reads nothing new.
   */
  fun status(ctx: Context): Map<String, Any?> =
    LinkStatus.toBridge(LinkStatus.report(snapshot, HaloService.current(ctx).links, log, System.currentTimeMillis()))

  // A missing provider, a refusal (a debug build, the other app's switch off), a hang past the timeout or a broken cursor all mean "no data".
  // trustedProvider runs before every query (LinkStatus.read never queries an untrusted or unknown owner); the outcome is kept for status().
  private fun query(c: Context, share: ReadShare): List<RawRow> {
    val r = LinkStatus.read(share, { authority, owner -> AppLinkTarget.trustedProvider(c, authority, owner) }) { queryProvider(c, it) }
    log.record(share.name, r.reach)
    return r.rows
  }

  /** Null when the other app did not answer: no cursor, a refusal, a timeout or a broken cursor. */
  private fun queryProvider(c: Context, share: ReadShare): List<RawRow>? {
    val signal = CancellationSignal()
    val job = queries.submit<List<RawRow>?> {
      c.contentResolver.query(Uri.parse("content://${share.authority}/${share.path}"), null, null, null, null, signal)?.use { cur ->
        buildList { while (size < share.maxRows && cur.moveToNext()) add(row(cur)) }
      }
    }
    return try {
      job.get(TIMEOUT_MS, TimeUnit.MILLISECONDS)
    } catch (e: Exception) {
      signal.cancel()
      job.cancel(true)
      null
    }
  }

  private fun row(c: Cursor): RawRow = buildMap {
    for (i in 0 until c.columnCount) {
      when (c.getType(i)) {
        Cursor.FIELD_TYPE_NULL -> put(c.getColumnName(i), null)
        Cursor.FIELD_TYPE_INTEGER -> put(c.getColumnName(i), c.getLong(i))
        Cursor.FIELD_TYPE_FLOAT -> put(c.getColumnName(i), c.getDouble(i))
        Cursor.FIELD_TYPE_STRING -> put(c.getColumnName(i), c.getString(i))
      }
    }
  }

  private fun evaluate() {
    main.removeCallbacks(tick)
    val c = app ?: return
    val s = HaloService.current(c)
    val now = System.currentTimeMillis()
    val items = LinkSurfaces.waiting(snapshot, now)
    val shield = s.links.shieldPulse && LinkSurfaces.shieldAlert(snapshot, now)
    val waiting = s.links.waitingPulse && items.isNotEmpty()
    val minute = LocalTime.now().let { it.hour * 60 + it.minute }
    val dark = !c.getSystemService(PowerManager::class.java).isInteractive
    val step = LinkPulse.step(pulse, shield, waiting, dark || QuietHours.active(s.notify.quiet.on, s.notify.quiet.start, s.notify.quiet.end, minute), now)
    pulse = step.state
    when (step.show) {
      PulseKind.SHIELD -> HaloService.pulse(c, SHIELD_FLASH, RED)
      PulseKind.WAITING -> HaloService.pulse(c, WAITING_FLASH, AMBER)
      null -> Unit
    }
    step.nextAt?.let { main.postDelayed(tick, it - now) }
    showBubble(c, if (s.links.bubble) items.size else 0, LinkSurfaces.bubbleTarget(items))
  }

  private fun showBubble(c: Context, count: Int, target: String?) {
    if (count == 0 || target == null) {
      bubble?.remove()
      bubble = null
      return
    }
    val b = bubble ?: WaitingBubble(c, AMBER).also { bubble = it }
    b.show(count, target)
  }
}
