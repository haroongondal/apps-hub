package expo.modules.inflowcore.android

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.text.InputType
import android.util.TypedValue
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.fragment.app.FragmentActivity
import expo.modules.inflowcore.applink.AppLinkActivityCaller
import expo.modules.inflowcore.core.AddMedicine
import expo.modules.inflowcore.core.AddMedicineFlow
import expo.modules.inflowcore.core.AddMedicineParse
import expo.modules.inflowcore.core.Medicines
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * com.haroon.inflow.action.ADD_MEDICINE, built like AddTodoActivity. Order of events: the caller must be a same-key app that used
 * startActivityForResult, the extras must validate, the owner passes the same fingerprint prompt as the app (Lock), and only then does the
 * screen appear. A medicine is written only by the owner's tap on Add (AddMedicineFlow refuses before that), through the same Medicines.save
 * the app's own Add uses, and its reminders are armed after. Inbound only: the result carries a status and a code, never what was saved.
 * Text from the other app is shown as plain text and never logged.
 */
class AddMedicineActivity : FragmentActivity() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var flow: AddMedicineFlow? = null
  private var started = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!AppLinkActivityCaller.allowed(this)) return end()
    val raw = rawExtras() ?: return end()
    val request = (AddMedicine.parse(raw) as? AddMedicineParse.Ok)?.request ?: return end()
    flow = AddMedicineFlow(request) { m ->
      val s = StoreHolder.get(applicationContext).getOrThrow()
      s.inTransaction { Medicines.save(SqlMedicineStore(s), m, System.currentTimeMillis()) }
    }
    setResult(Activity.RESULT_CANCELED, result(AddMedicine.STATUS_CANCELLED, AddMedicine.CODE_CANCELLED))   // any way out but Add answers "cancelled"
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
      val (ok, message) = Lock.authenticate(this@AddMedicineActivity)
      if (!ok) {
        if (message != null) Toast.makeText(this@AddMedicineActivity, message, Toast.LENGTH_LONG).show()
        return@launch end()
      }
      flow.unlocked()
      show(flow)
    }
  }

  private fun field(value: String, label: String, max: Int, type: Int) = EditText(this).apply {
    setText(value)
    inputType = type
    filters = arrayOf(InputFilter.LengthFilter(max))
    contentDescription = label
  }

  private fun show(flow: AddMedicineFlow) {
    val request = flow.request
    val words = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
    val name = field(request.name, "Medicine", Medicines.MAX_TEXT, words)
    val dose = field(request.dose, "Dose", Medicines.MAX_TEXT, words)
    val times = field(AddMedicine.timesText(request.times), "Times", 100, InputType.TYPE_CLASS_TEXT).apply { hint = "08:00, 20:00" }
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      val pad = dp(24)
      setPadding(pad, pad, pad, pad)
      addView(text("Add medicine?", 22f))
      addView(text("From ${sourceLabel()}", 16f))
      addView(text("Medicine", 14f, top = 20))
      addView(name)
      addView(text("Dose", 14f, top = 12))
      addView(dose)
      addView(text("Times of day", 14f, top = 12))
      addView(times)
      addView(text("Write times as hours and minutes, separated by commas. Reminders come every day from today; you can change the days in Inflow.", 14f, top = 4))
      request.note?.let {
        addView(text("Note", 14f, top = 20))
        addView(text(it, 16f))
        addView(text("The note is shown here only. It is not saved with the medicine.", 14f, top = 4))
      }
      addView(text("Check the name, dose and times against the prescription before you add it.", 14f, top = 12))
      addView(LinearLayout(this@AddMedicineActivity).apply {
        orientation = LinearLayout.HORIZONTAL
        addView(Button(this@AddMedicineActivity).apply { text = "Cancel"; setOnClickListener { end() } })
        addView(Button(this@AddMedicineActivity).apply {
          text = "Add"
          setOnClickListener { add(flow, name.text.toString(), dose.text.toString(), times.text.toString()) }
        })
      }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(24) })
    }
    setContentView(ScrollView(this).apply { fitsSystemWindows = true; addView(column) })
  }

  private fun add(flow: AddMedicineFlow, name: String, dose: String, times: String) {
    when (val outcome = flow.add(name, dose, times, LocalDate.now())) {
      AddMedicineFlow.Outcome.Added -> {
        MedicineReminders.rearm(applicationContext)
        setResult(Activity.RESULT_OK, result(AddMedicine.STATUS_DONE, AddMedicine.CODE_ADDED))
        finish()
      }
      AddMedicineFlow.Outcome.AlreadyAdded -> Unit
      is AddMedicineFlow.Outcome.Invalid -> Toast.makeText(this, outcome.message, Toast.LENGTH_LONG).show()
      AddMedicineFlow.Outcome.Locked, AddMedicineFlow.Outcome.Failed -> Toast.makeText(this, "Inflow couldn't save this medicine. Try again.", Toast.LENGTH_LONG).show()
    }
  }

  private fun end() {
    setResult(Activity.RESULT_CANCELED, result(AddMedicine.STATUS_CANCELLED, AddMedicine.CODE_CANCELLED))
    finish()
  }

  private fun result(status: String, code: String) = Intent().putExtra("status", status).putExtra("code", code)

  // The label of the verified calling package (AppLinkActivityCaller.allowed has checked its certificate), never the `source` extra.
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
