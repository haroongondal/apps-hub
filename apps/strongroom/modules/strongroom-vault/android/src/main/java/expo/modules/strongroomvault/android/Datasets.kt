package expo.modules.strongroomvault.android

import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import android.os.Bundle
import android.service.autofill.Dataset
import android.service.autofill.Field
import android.service.autofill.InlinePresentation
import android.service.autofill.Presentations
import android.service.autofill.SaveInfo
import android.view.autofill.AutofillId
import android.view.autofill.AutofillValue
import android.view.inputmethod.InlineSuggestionsRequest
import android.widget.RemoteViews
import androidx.autofill.inline.UiVersions
import androidx.autofill.inline.v1.InlineSuggestionUi
import androidx.core.content.IntentCompat
import androidx.core.os.BundleCompat
import expo.modules.strongroomvault.core.AuthRequest
import expo.modules.strongroomvault.core.DetectedForm
import expo.modules.strongroomvault.core.Entry
import expo.modules.strongroomvault.core.PasswordGenerator
import expo.modules.strongroomvault.core.Submitted
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

internal object FillValues {
  const val USERNAME = "username"
  const val PASSWORD = "password"
  const val NUMBER = "number"
  const val HOLDER = "holder"
  const val EXP_MONTH = "expMonth"
  const val EXP_YEAR = "expYear"
  const val EXP_DATE = "expDate"
  const val CVC = "cvc"
  val ROLES = listOf(USERNAME, PASSWORD, NUMBER, HOLDER, EXP_MONTH, EXP_YEAR, EXP_DATE, CVC)

  fun of(e: Entry): Map<String, String> = when (e) {
    is Entry.Login -> mapOf(USERNAME to e.username, PASSWORD to e.password)
    is Entry.Card -> buildMap {
      put(NUMBER, e.number)
      put(HOLDER, e.holder)
      put(CVC, e.cvc)
      e.expMonth?.let { put(EXP_MONTH, String.format(Locale.ROOT, "%02d", it)) }
      e.expYear?.let { put(EXP_YEAR, it.toString()) }
      if (e.expMonth != null && e.expYear != null) put(EXP_DATE, String.format(Locale.ROOT, "%02d/%02d", e.expMonth, e.expYear % 100))
    }
    else -> emptyMap()
  }.filterValues { it.isNotEmpty() }

  fun loginRoles(form: DetectedForm): Map<String, Int> =
    listOfNotNull(form.username?.let { USERNAME to it }, form.password?.let { PASSWORD to it }).toMap()

  fun cardRoles(form: DetectedForm): Map<String, Int> {
    val c = form.card ?: return emptyMap()
    return listOf(NUMBER to c.number, HOLDER to c.holder, EXP_MONTH to c.expMonth, EXP_YEAR to c.expYear, EXP_DATE to c.expDate, CVC to c.cvc)
      .mapNotNull { (role, i) -> i?.let { role to it } }.toMap()
  }
}

internal object Datasets {
  private const val TARGETS = "strongroom.targets"
  private const val BOXES = "strongroom.boxes"
  private const val LENGTH = "strongroom.length"
  private val requestCodes = AtomicInteger()

  fun filled(targets: Map<String, AutofillId>, e: Entry, presentations: Presentations? = null): Dataset? {
    val values = FillValues.of(e).filterKeys { it in targets }
    if (values.isEmpty()) return null
    val b = presentations?.let { Dataset.Builder(it) } ?: Dataset.Builder()
    for ((role, v) in values) b.setField(targets.getValue(role), Field.Builder().setValue(AutofillValue.forText(v)).build())
    return b.build()
  }

  /** Fills one text value into every field of a list: a generated password into new-password boxes, a code into every code field. */
  private fun same(targets: List<AutofillId>, value: String, presentations: Presentations?): Dataset {
    val b = presentations?.let { Dataset.Builder(it) } ?: Dataset.Builder()
    for (id in targets) b.setField(id, Field.Builder().setValue(AutofillValue.forText(value)).build())
    return b.build()
  }

  /** Fills a password that is in the vault, or held for it, into the new-password field and its repeat box. */
  fun suggested(targets: List<AutofillId>, password: String, presentations: Presentations? = null): Dataset = same(targets, password, presentations)

  /** "Use a strong password": SuggestActivity makes and keeps it at the tap. Needs no unlock, so it is offered locked or unlocked. */
  fun toMake(context: Context, targets: List<AutofillId>, length: Int, req: AuthRequest, presentations: Presentations): Dataset {
    val auth = intentSender(context, SuggestActivity::class.java, req) {
      putParcelableArrayListExtra(BOXES, ArrayList(targets))
      putExtra(LENGTH, length)
    }
    val b = Dataset.Builder(presentations).setAuthentication(auth)
    for (id in targets) b.setField(id, Field.Builder().build())
    return b.build()
  }

  fun boxes(intent: Intent): List<AutofillId> = IntentCompat.getParcelableArrayListExtra(intent, BOXES, AutofillId::class.java).orEmpty()

  fun length(intent: Intent): Int = intent.getIntExtra(LENGTH, PasswordGenerator.MIN_LENGTH)

  /** Fills the current authenticator code into every code field on the form (§15.2: unlocked only, and a code is never saved). */
  fun code(targets: List<AutofillId>, code: String, presentations: Presentations): Dataset = same(targets, code, presentations)

  fun locked(targets: Map<String, AutofillId>, presentations: Presentations, auth: IntentSender): Dataset {
    val b = Dataset.Builder(presentations).setAuthentication(auth)
    for (id in targets.values) b.setField(id, Field.Builder().build())
    return b.build()
  }

  // Immutable, so Android's fill-in extras (structure, client state) never reach the activity; the URI keeps each one distinct.
  fun authIntent(context: Context, req: AuthRequest, targets: Map<String, AutofillId>): IntentSender =
    intentSender(context, UnlockActivity::class.java, req) { putExtra(TARGETS, Bundle().apply { targets.forEach { (role, id) -> putParcelable(role, id) } }) }

  private fun intentSender(context: Context, activity: Class<out Activity>, req: AuthRequest, extras: Intent.() -> Unit): IntentSender {
    val intent = Intent(context, activity).setData(Uri.parse("strongroom://auth/" + UUID.randomUUID())).apply(extras)
    req.extras().forEach { (k, v) -> intent.putExtra(k, v) }
    return PendingIntent.getActivity(context, requestCodes.incrementAndGet(), intent, PendingIntent.FLAG_IMMUTABLE).intentSender
  }

  fun targets(intent: Intent): Map<String, AutofillId> {
    val b = intent.getBundleExtra(TARGETS) ?: return emptyMap()
    return FillValues.ROLES.mapNotNull { role -> BundleCompat.getParcelable(b, role, AutofillId::class.java)?.let { role to it } }.toMap()
  }

  fun saveInfo(form: DetectedForm, ids: List<AutofillId>): SaveInfo? {
    val password = Submitted.box(form)?.let(ids::get) ?: return null
    val beside = Submitted.beside(form).map(ids::get)
    val type = SaveInfo.SAVE_DATA_TYPE_PASSWORD or (if (form.username != null) SaveInfo.SAVE_DATA_TYPE_USERNAME else 0)
    return SaveInfo.Builder(type, arrayOf(password))
      .apply { if (beside.isNotEmpty()) setOptionalIds(beside.toTypedArray()) }
      .setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE)
      .build()
  }

  class Presenter(private val context: Context, private val inline: InlineSuggestionsRequest?, private var reservePending: Boolean) {
    private var inlineUsed = 0
    private val attribution by lazy {
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()
      PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE)
    }

    // shortcut: the keyboard offers only datasets with an inline presentation, so one of its maxSuggestionCount slots is kept for the
    // reserved dataset (Other logins) until it's placed; matches or cards past the rest aren't offered inline. Page them if owners hit it.
    fun of(title: String, subtitle: String?, reserved: Boolean = false): Presentations {
      val menu = RemoteViews(context.packageName, android.R.layout.simple_list_item_1)
      menu.setTextViewText(android.R.id.text1, listOfNotNull(title, subtitle).joinToString(" · "))
      val b = Presentations.Builder().setMenuPresentation(menu)
      val specs = inline?.inlinePresentationSpecs.orEmpty()
      val slots = (inline?.maxSuggestionCount ?: 0) - if (reservePending && !reserved) 1 else 0
      if (reserved) reservePending = false
      if (specs.isNotEmpty() && inlineUsed < slots) {
        val spec = specs[minOf(inlineUsed, specs.size - 1)]
        if (UiVersions.INLINE_UI_VERSION_1 in UiVersions.getVersions(spec.style)) {
          val content = InlineSuggestionUi.newContentBuilder(attribution).setTitle(title).apply { subtitle?.let(::setSubtitle) }.build()
          b.setInlinePresentation(InlinePresentation(content.slice, spec, false))
          inlineUsed++
        }
      }
      return b.build()
    }
  }
}
