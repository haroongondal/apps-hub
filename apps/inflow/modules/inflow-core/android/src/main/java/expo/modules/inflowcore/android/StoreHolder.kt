package expo.modules.inflowcore.android

import android.content.Context
import android.provider.Telephony
import android.util.Log
import expo.modules.inflowcore.core.AUTOPILOT_META
import expo.modules.inflowcore.core.AppHealth
import expo.modules.inflowcore.core.AutopilotSettings
import expo.modules.inflowcore.core.Ledger
import expo.modules.inflowcore.core.MoneySuggestions
import expo.modules.inflowcore.core.OtpSweep
import expo.modules.inflowcore.core.Ingest
import expo.modules.inflowcore.core.KEY_LOST_MESSAGE
import expo.modules.inflowcore.core.LedgerBackfill
import expo.modules.inflowcore.core.RefoldStore
import expo.modules.inflowcore.core.SearchRefold
import expo.modules.inflowcore.core.NotifyingSuggestionStore
import expo.modules.inflowcore.core.Sms
import expo.modules.inflowcore.core.pickedChatKey
import expo.modules.inflowcore.core.SuggestionStore
import expo.modules.inflowcore.core.WaitingWatch
import java.io.File
import java.time.ZoneId
import java.util.concurrent.atomic.AtomicBoolean

/** The one store the listener and the module share. A failed open is retried later unless the key is lost; the database file is never touched. */
object StoreHolder {
  /** The open app's listener; everything that saves calls [captured]. */
  @Volatile var onCaptured: ((Int) -> Unit)? = null

  /** [count] things were saved: the open app reloads its lists and the home-screen widget is redrawn. */
  fun captured(context: Context, count: Int) {
    onCaptured?.invoke(count)
    InflowWidget.refresh(context)
  }

  private var opened: Result<SqlItemStore>? = null

  @Synchronized
  fun get(context: Context): Result<SqlItemStore> {
    opened?.let { if (it.isSuccess || it.exceptionOrNull()?.message == KEY_LOST_MESSAGE) return it }
    val app = context.applicationContext
    if (SqlSuggestionStore.watch == null) SqlSuggestionStore.watch = WaitingWatch {
      HaloPing.changed(app)
      InflowWidget.refresh(app)
    }
    return SqlItemStore.open(app).also { opened = it }
  }

  /** The health row's last_seen_at: written when the app opens and when the listener connects, never by a provider query. Runs off the caller's thread. Also rebuilds the briefing snapshot (while sharing is on), arms the next summary alarm and the keep-alive, and arms the remembered bill reminders and the to-do reminders again (a force-stop clears alarms). */
  fun heartbeat(context: Context) {
    val app = context.applicationContext
    InflowListener.executor.execute { runCatching { get(app).getOrNull()?.let { AppHealth.beat(it, System.currentTimeMillis()) } } }
    BriefingRefresh.refresh(app)
    DigestAlarm.rearm(app)
    KeepAliveAlarm.rearm(app)
    BillReminderAlarm.rearm(app)
    TodoAlarm.rearm(app)
    InflowWidget.refresh(app)
  }

  fun storeError(context: Context): String? = get(context).exceptionOrNull()?.message

  const val OWNER_NAME = "ownerName"

  /** Every suggestion that is really stored gets its card. Posted inside the AI run's transaction: if that rolls back, the orphan card's Run says the suggestion is gone. */
  fun suggestions(context: Context, store: SqlItemStore): SuggestionStore =
    NotifyingSuggestionStore(SqlSuggestionStore(store.db)) { SuggestionNotifier.post(context.applicationContext, it) }

  /** [context] null (the module's owner edits) makes no suggestions, so it needs no cards. */
  fun ledger(store: SqlItemStore, context: Context? = null): Ledger {
    val ledgerStore = SqlLedgerStore(store.db)
    val money = MoneySuggestions(ledgerStore, context?.let { suggestions(it, store) } ?: SqlSuggestionStore(store.db), { AutopilotSettings.fromJson(store.meta(AUTOPILOT_META)) }, System::currentTimeMillis, ZoneId.systemDefault())
    return Ledger(ledgerStore, { store.meta(OWNER_NAME)?.takeIf { it.isNotBlank() } }, money::onNew)
  }

  fun smsPackages(context: Context): Set<String> = Sms.KNOWN_APPS + listOfNotNull(Telephony.Sms.getDefaultSmsPackage(context))

  private var media: MediaStore? = null

  /** Null when the database key cannot be read: then no media is saved and the text still is. */
  @Synchronized
  fun media(context: Context, store: SqlItemStore): MediaStore? {
    media?.let { return it }
    val dbKey = DbKey.get(context.applicationContext, create = false) ?: return null
    val key = MediaStore.keyFor(dbKey)
    dbKey.fill(0)
    return MediaStore(File(context.filesDir, "media"), key, SqlMediaIndex(store)) { name, by -> store.bump(name, by) }.also { media = it }
  }

  fun ingest(context: Context, store: SqlItemStore, onOtpSaved: (Long) -> Unit = {}) =
    Ingest(
      store, context.packageName, System::currentTimeMillis, onOtpSaved, ledger(store, context), smsPackages(context), media(context, store),
      aiOn = { AiConfig(store).on() }, bump = store::bump,
      onOwnMessage = { pkg, key -> SqlSuggestionStore(store.db).closeReplies(pkg, key, System.currentTimeMillis()) },
      // The one R44 exception: a conversation the owner picked for Autopilot. Read per call, so a change in Settings counts at once.
      pickedChat = { pkg, key -> key != null && pickedChatKey(pkg, key) in AutopilotSettings.fromJson(store.meta(AUTOPILOT_META)).pickedChats },
      onFast = { AiRunner.onFastArrival(context.applicationContext) },
    )

  private val backfilling = AtomicBoolean(false)

  /** R45: reads the saved messages the ledger has no source for, 100 at a time on the capture executor (never the JS thread). One run at a time; a failed run picks up at its cursor next time. */
  fun backfill(context: Context) {
    refold(context)
    if (backfilling.compareAndSet(false, true)) InflowListener.executor.execute { backfillStep(context.applicationContext, null) }
  }

  private val refolding = AtomicBoolean(false)

  /** Schema v12: the saved search text is folded again (SearchRefold), 500 items a turn on the capture executor; a kill resumes at its cursor. */
  private fun refold(context: Context) {
    if (refolding.compareAndSet(false, true)) InflowListener.executor.execute { refoldStep(context.applicationContext) }
  }

  private fun refoldStep(context: Context) {
    try {
      val store = get(context).getOrNull()
      if (store != null && SearchRefold(SqlRefoldStore(store)).runBatch()) {
        InflowListener.executor.execute { refoldStep(context) }   // a turn between batches for the notifications waiting behind it
        return
      }
    } catch (e: Exception) {
      Log.w("StoreHolder", "search refold failed: ${e.javaClass.simpleName}")
    }
    refolding.set(false)
  }

  private class SqlRefoldStore(private val s: SqlItemStore) : RefoldStore {
    override fun meta(key: String) = s.meta(key)
    override fun setMeta(key: String, value: String) = s.setMeta(key, value)
    override fun deleteMeta(key: String) = s.deleteMeta(key)
    override fun <T> inTransaction(block: () -> T): T = s.inTransaction(block)
    override fun searchRows(afterId: Long, limit: Int) = s.searchRows(afterId, limit)
    override fun setSearch(id: Long, search: String) = s.setSearch(id, search)
  }

  // Once: codes in Urdu or Arabic digits saved before Inflow could read them are kept from every send path, never deleted (OtpSweep). A failure leaves the marker unset, so it runs again next time.
  private fun sweepOtpDigits(store: SqlItemStore) {
    try {
      if (!OtpSweep.needed(store.meta(OtpSweep.META))) return
      val marks = OtpSweep.marks(store.otpSweepCandidates())
      store.inTransaction { marks.forEach { id -> store.markOtp(id, OtpSweep.KEEP_HIDDEN) } }
      store.setMeta(OtpSweep.META, OtpSweep.DONE)
    } catch (e: Exception) {
      Log.w("StoreHolder", "code sweep failed: ${e.javaClass.simpleName}")
    }
  }

  // Once, behind its own marker: codes stated outright next to an amount and a money verb, saved before Ingest read them as codes (OtpSweep.statedMarks).
  private fun sweepStatedOtps(store: SqlItemStore) {
    try {
      if (!OtpSweep.needed(store.meta(OtpSweep.STATED_META))) return
      val marks = OtpSweep.statedMarks(store.otpStatedCandidates())
      store.inTransaction { marks.forEach { id -> store.markOtp(id, OtpSweep.KEEP_HIDDEN) } }
      store.setMeta(OtpSweep.STATED_META, OtpSweep.DONE)
    } catch (e: Exception) {
      Log.w("StoreHolder", "stated code sweep failed: ${e.javaClass.simpleName}")
    }
  }

  private fun backfillStep(context: Context, started: LedgerBackfill?) {
    try {
      val store = get(context).getOrNull()
      if (store == null) {
        backfilling.set(false)
        return
      }
      if (started == null) {
        sweepOtpDigits(store)
        sweepStatedOtps(store)
      }
      val job = started ?: LedgerBackfill(SqlBackfillStore(store, smsPackages(context)), ledger(store, context), System::currentTimeMillis)
      if (job.runBatch()) {
        InflowListener.executor.execute { backfillStep(context, job) }   // a turn between batches for the notifications waiting behind it
        return
      }
      backfilling.set(false)
      if (job.linked > 0) captured(context, job.linked)
    } catch (e: Exception) {
      backfilling.set(false)
      Log.w("StoreHolder", "backfill failed: ${e.javaClass.simpleName}")
    }
  }
}
