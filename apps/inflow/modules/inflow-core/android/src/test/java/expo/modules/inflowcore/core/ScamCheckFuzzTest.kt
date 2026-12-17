package expo.modules.inflowcore.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** Wave 16: ScamCheck on mutated texts and senders, and on scams generated from its three rules. */
class ScamCheckFuzzTest {
  private val fixtures = listOf(
    "Get Rs.500 cashback on your first bill payment with JazzCash! Offer valid till tonight only. Pay now: https://jazzcash.com.pk/offers",
    "You have received Rs. 5,000.00 from ALI KHAN 03001234567 in your Easypaisa account. TID: 28374651. Thank you for using Easypaisa.",
    "Dear Customer, your CNIC has expired. Your account will be blocked within 7 days. Update now at meezanbank.com or visit a branch.",
    "Aap ka shanakhti card expire ho gaya hai. Account band ho jayega, foran update karein: https://easypaisa.com.pk/cnic",
    "Sent you 500 on JazzCash. Call me on 0300 1234567 when you get it", "Bhai UBL wala kaam ho gaya?",
    "HBL: claim your reward at hbl-rewards.top/claim", "Mubarak ho! Aap ka Easypaisa inaam Rs 50,000 nikla hai. Rabta karein 0300-1234567",
    "Meezan Bank: your account is on hold. To verify call 042-111-331-331", "Aap ki SIM block ho jaye gi, warna abhi tap karein pta-sim.online",
    "Mubarak ho! BISP ki taraf se aap ka 25000 ka inaam nikla hai. Rabta karein 03001234567",
    "Benazir Income Support Programme: aap ki 10500 ki qist mojood hai. Wasooli ke liye click karein bisp-gov.online",
    "مبارک ہو! آپ کا جیتو پاکستان انعام نکلا ہے۔ رجسٹریشن فیس ادا کریں 03001234567",
  )
  private val senders = listOf("+923001234567", "03001234567", "۰۳۰۰۱۲۳۴۵۶۷", "0300-123 4567", "8171", "JazzCash", "", "+", "(042) 111 225 111", "92 300", "\u200F+92300")

  @Test fun mutatedTextsAndSendersKeepTheRulesShape() {
    val r = FuzzRng(16_301L)
    val texts = Fuzz.mutants(16_302L, fixtures, 3000)
    val cases = texts.map { it to Fuzz.mutate(r, r.pick(senders), senders, 2) }
    Fuzz.each("scam mutant", cases, describe = { "${Fuzz.show(it.second)} | ${Fuzz.show(it.first)}" }) { (text, sender) ->
      val got = ScamCheck.check(true, sender, text)
      assertEquals("same answer twice", got, ScamCheck.check(true, sender, text))
      assertNull("not an SMS: never checked", ScamCheck.check(false, sender, text))
      if (ScamCheck.senderKind(sender) != ScamCheck.SenderKind.PHONE) assertNull("only a phone number is checked", got)
      // The brand's own sender (a name or a short code) is never flagged, whatever it says.
      assertNull(ScamCheck.check(true, "JazzCash", text))
      assertNull(ScamCheck.check(true, "8171", text))
    }
  }

  @Test fun generatedScamsFromAPhoneAreFlagged() {
    val r = FuzzRng(16_303L)
    val brands = listOf("JazzCash", "Jazz Cash", "Easypaisa", "Easy Paisa", "UBL", "HBL", "Meezan Bank", "Bank Alfalah", "NayaPay", "SadaPay", "MCB")
    val links = listOf("https://bit.ly/x1", "www.verify-ubl.xyz", "jazzcash-verify.site/a", "bisp-gov.online", "secure.login.top")
    val phone = { r.pick(listOf("03001234567", "0300-1234567", "+92 321 7654321", "۰۳۴۵۱۲۳۴۵۶۷")) }
    val cases = List(2000) {
      when (r.int(3)) {
        0 -> "${r.pick(brands)}: ${r.pick(listOf("update your account", "claim your reward", "verify now"))} ${r.pick(links)}" to ScamCheck.Reason.BRAND
        1 -> "${r.pick(listOf("Your account will be blocked", "Aap ki SIM block ho jaye gi", "Your wallet has been suspended"))}, " +
          "${r.pick(listOf("verify now", "foran", "within 24 hours"))}: ${r.pick(links)}" to ScamCheck.Reason.THREAT
        else -> "${r.pick(listOf("Mubarak ho! Aap ka inaam nikla hai.", "BISP: aap ki qist mojood hai.", "You have won a lucky draw!", "جیتو پاکستان"))} " +
          "${r.pick(listOf("Rabta karein ${phone()}", "Registration fee 500", r.pick(links)))}" to ScamCheck.Reason.PRIZE
      }
    }
    Fuzz.each("scam grammar", cases, describe = { Fuzz.show(it.first) }) { (text, want) ->
      val got = ScamCheck.check(true, phone(), text)
      assertNotNull("not flagged", got)
      // A brand in the link ("jazzcash-verify.site") makes a threat or a prize a brand scam too; the first rule that fits names it.
      if (!ScamCheck.BRANDS.containsMatchIn(text)) assertEquals(want, got)
    }
  }

  @Test fun longTextsStayQuick() {
    val parts = listOf("a.", "a-", "www.", "call ", "0", "3", "-", " ", "block ", "account ", "x.com", "inaam ", "۰", "https://")
    val r = FuzzRng(16_304L)
    // Only SMS are checked, and a long one is about 1,500 characters: 5,000 leaves room (a run like "a-a-a-…" is quadratic in the link rule).
    val inputs = parts.map { it.repeat(5_000 / it.length) } + List(30) { List(1500) { r.pick(parts) }.joinToString("") }
    Fuzz.each("scam long", inputs, limitMs = 1000) { text -> ScamCheck.check(true, "03001234567", text) }
  }
}
