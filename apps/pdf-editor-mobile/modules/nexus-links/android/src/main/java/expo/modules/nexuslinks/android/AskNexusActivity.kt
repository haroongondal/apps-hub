package expo.modules.nexuslinks.android

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import expo.modules.nexuslinks.applink.AppLinkActivityCaller
import expo.modules.nexuslinks.applink.SiblingPackages
import expo.modules.nexuslinks.core.AskNexus
import expo.modules.nexuslinks.core.QuestionInbox

/**
 * ASK_NEXUS from Jarvis in AI hub, and from no other app. It opens Stream, which puts the question in its box or, when something is typed there, beside it.
 * Nothing is asked until the owner taps Ask. A recording goes on: MainActivity is brought forward, never started anew.
 */
class AskNexusActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!AppLinkActivityCaller.allowed(this)) return answer(RESULT_CANCELED, "failed", "not_allowed")
    if (callingPackage != SiblingPackages.AI_HUB) return answer(RESULT_CANCELED, "failed", "not_allowed")
    // Another app built this parcel: a bad one must not crash Nexus.
    val question = runCatching { AskNexus.question(extrasOf(intent.extras)) }.getOrNull() ?: return answer(RESULT_CANCELED, "failed", "bad_extras")
    QuestionInbox.put(question)
    startActivity(
      Intent(Intent.ACTION_VIEW, Uri.parse(AskNexus.OPENS))
        .setClassName(this, "$packageName.MainActivity")
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
    )
    answer(RESULT_OK, "done", "handed_over")
  }

  @Suppress("DEPRECATION")
  private fun extrasOf(b: Bundle?): Map<String, Any?> = b?.keySet()?.associateWith { b.get(it) }.orEmpty()

  private fun answer(resultCode: Int, status: String, code: String) {
    setResult(resultCode, Intent().putExtra("status", status).putExtra("code", code))
    finish()
  }
}
