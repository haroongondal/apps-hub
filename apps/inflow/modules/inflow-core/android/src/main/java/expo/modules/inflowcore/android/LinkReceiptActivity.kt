package expo.modules.inflowcore.android

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.fragment.app.FragmentActivity
import expo.modules.inflowcore.applink.AppLinkActivityCaller
import expo.modules.inflowcore.core.LinkReceipt
import expo.modules.inflowcore.core.LinkReceiptFlow
import expo.modules.inflowcore.core.LinkReceiptParse
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * com.haroon.inflow.action.LINK_RECEIPT, built like AddMedicineActivity. Order of events: the caller must be a same-key app that used
 * startActivityForResult, the extras must validate (two opaque ids), the owner passes the same fingerprint prompt as the app (Lock), and only
 * then is the payment read from Inflow's own ledger and shown. A link is written only by the owner's tap on Link (LinkReceiptFlow refuses
 * before that), through LinkReceipt.save, which reads the payment again in the same transaction. Inbound only: the result carries a status
 * and a code, never anything about the payment.
 */
class LinkReceiptActivity : FragmentActivity() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var flow: LinkReceiptFlow? = null
  private var started = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!AppLinkActivityCaller.allowed(this)) return end()
    if (!LinkReceipt.callerAllowed(callingPackage)) return end()
    val raw = rawExtras() ?: return end()
    val request = (LinkReceipt.parse(raw) as? LinkReceiptParse.Ok)?.request ?: return end()
    flow = LinkReceiptFlow(request) {
      val s = StoreHolder.get(applicationContext).getOrThrow()
      s.inTransaction { LinkReceipt.save(SqlLedgerStore(s.db), SqlReceiptLinkStore(s), request, System.currentTimeMillis()) }
    }
    setResult(Activity.RESULT_CANCELED, result(LinkReceipt.STATUS_CANCELLED, LinkReceipt.CODE_CANCELLED))   // any way out but Link answers "cancelled"
  }

  // A bundle holding a class this app lacks throws when read; that counts as a refused start.
  @Suppress("DEPRECATION")
  private fun rawExtras(): Map<String, Any?>? = runCatching {
    val extras = intent?.extras
    extras?.keySet()?.associateWith { extras.get(it) } ?: emptyMap()
  }.getOrNull()

  // The fingerprint prompt needs a resumed activity, and the lifecycle reaches that just after onResume returns.
  override fun onResume() {
    super.onResume()
    if (started || flow == null) return
    started = true
    Handler(Looper.getMainLooper()).post { unlock() }
  }

  override fun onDestroy() {
    scope.cancel()
    super.onDestroy()
  }

  private fun unlock() {
    val flow = flow ?: return
    scope.launch {
      val (ok, message) = Lock.authenticate(this@LinkReceiptActivity)
      if (!ok) {
        if (message != null) Toast.makeText(this@LinkReceiptActivity, message, Toast.LENGTH_LONG).show()
        return@launch end()
      }
      flow.unlocked()
      val screen = withContext(Dispatchers.IO) {
        runCatching {
          val s = StoreHolder.get(applicationContext).getOrThrow()
          LinkReceipt.screen(SqlLedgerStore(s.db).get(flow.request.txnId), SqlReceiptLinkStore(s).get(flow.request.txnId), flow.request)
        }.getOrNull()
      }
      if (screen == null) {
        Toast.makeText(this@LinkReceiptActivity, "Inflow can't open your payments right now. Try again.", Toast.LENGTH_LONG).show()
        return@launch end()
      }
      show(flow, screen)
    }
  }

  private fun show(flow: LinkReceiptFlow, screen: LinkReceipt.Screen) {
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      val pad = dp(24)
      setPadding(pad, pad, pad, pad)
      addView(text("Link a receipt from ${sourceLabel()}?", 22f))
      when (screen) {
        is LinkReceipt.Screen.Ask -> {
          addView(text("This is the payment, as Inflow saved it.", 16f, top = 8))
          for ((label, value) in LinkReceipt.lines(screen.txn, ZoneId.systemDefault())) {
            addView(text(label, 14f, top = 12))
            addView(text(value, 16f))
          }
          addView(text("Inflow keeps only a link to the receipt in Nexus. Nexus sent no amount and no shop name.", 14f, top = 20))
          if (screen.alreadyThis) addView(text("This receipt is already linked to this payment.", 14f, top = 8))
          if (screen.replaces) addView(text("This payment is linked to another receipt in Nexus. Link replaces that link.", 14f, top = 8))
          addView(buttons(Button(this@LinkReceiptActivity).apply { text = "Link"; setOnClickListener { link(flow) } }))
        }
        LinkReceipt.Screen.Gone -> {
          addView(text(LinkReceipt.GONE_TEXT, 16f, top = 12))
          addView(buttons(null))
        }
        LinkReceipt.Screen.NotPaidOut -> {
          addView(text(LinkReceipt.NOT_PAID_OUT_TEXT, 16f, top = 12))
          addView(buttons(null))
        }
      }
    }
    setContentView(ScrollView(this).apply { fitsSystemWindows = true; addView(column) })
  }

  private fun buttons(link: Button?) = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    addView(Button(this@LinkReceiptActivity).apply { text = if (link == null) "Close" else "Cancel"; setOnClickListener { end() } })
    link?.let { addView(it) }
    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(24) }
  }

  private fun link(flow: LinkReceiptFlow) {
    when (flow.link()) {
      LinkReceiptFlow.Outcome.Linked -> {
        setResult(Activity.RESULT_OK, result(LinkReceipt.STATUS_DONE, LinkReceipt.CODE_LINKED))
        finish()
      }
      LinkReceiptFlow.Outcome.AlreadyLinked -> Unit
      LinkReceiptFlow.Outcome.Gone -> Toast.makeText(this, "This payment can no longer be linked.", Toast.LENGTH_LONG).show()
      LinkReceiptFlow.Outcome.Locked, LinkReceiptFlow.Outcome.Failed -> Toast.makeText(this, "Inflow couldn't save this link. Try again.", Toast.LENGTH_LONG).show()
    }
  }

  private fun end() {
    setResult(Activity.RESULT_CANCELED, result(LinkReceipt.STATUS_CANCELLED, LinkReceipt.CODE_CANCELLED))
    finish()
  }

  private fun result(status: String, code: String) = Intent().putExtra("status", status).putExtra("code", code)

  // The label of the verified calling package (AppLinkActivityCaller.allowed has checked its certificate).
  @Suppress("DEPRECATION")
  private fun sourceLabel(): String = runCatching {
    packageManager.getApplicationLabel(packageManager.getApplicationInfo(callingPackage!!, 0)).toString()
  }.getOrNull()?.takeIf { it.isNotBlank() } ?: "another of your apps"

  private fun text(value: String, sp: Float, top: Int = 0) = TextView(this).apply {
    text = value
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    setPadding(0, dp(top), 0, 0)
  }

  private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
}
