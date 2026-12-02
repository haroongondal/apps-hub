package expo.modules.inflowcore.core

import expo.modules.inflowcore.core.ScamCheck.Reason
import expo.modules.inflowcore.core.ScamCheck.SenderKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ScamCheckTest {
  private fun sms(sender: String?, text: String) = ScamCheck.check(true, sender, text)

  // The owner's sample (round-3.md F23): the brand's own texts carry a link, money and urgency, and must never be flagged.
  @Test fun jazzCashsOwnOfferIsNeverFlagged() {
    val offer = "Get Rs.500 cashback on your first bill payment with JazzCash! Offer valid till tonight only. Pay now: https://jazzcash.com.pk/offers"
    assertNull(sms("JazzCash", offer))
    assertNull(sms("JAZZCASH", offer))
    assertNull(sms("8558", offer))
  }

  @Test fun easypaisasCreditAndPinResetAreNeverFlagged() {
    val credit = "You have received Rs. 5,000.00 from ALI KHAN 03001234567 in your Easypaisa account. TID: 28374651. Thank you for using Easypaisa."
    assertNull(sms("easypaisa", credit))
    assertNull(sms("3737", credit))
    val reset = "Your PIN has been reset successfully. If you did not request this, call 1326."
    assertNull(sms("easypaisa", reset))
    assertNull(sms("3737", reset))
    assertNull(sms("03001234567", reset))   // no brand, no link, no threat
  }

  @Test fun theBanksOwnIdExpiryNoticesAreNeverFlagged() {
    assertNull(sms("MeezanBank", "Dear Customer, your CNIC has expired. Your account will be blocked within 7 days. Update now at meezanbank.com or visit a branch."))
    assertNull(sms("easypaisa", "Aap ka shanakhti card expire ho gaya hai. Account band ho jayega, foran update karein: https://easypaisa.com.pk/cnic"))
  }

  @Test fun aFriendsTextNamingAWalletIsNotFlagged() {
    assertNull(sms("+923001234567", "Sent you 500 on JazzCash. Call me on 0300 1234567 when you get it"))
    assertNull(sms("03211234567", "Bhai UBL wala kaam ho gaya?"))
    assertNull(sms("03211234567", "Look at this https://youtube.com/watch?v=abc"))
  }

  @Test fun aBrandTextFromAPhoneNumberWithALinkIsFlagged() {
    assertEquals(Reason.BRAND, sms("+923001234567", "Dear customer your JazzCash wallet needs update. Visit http://jazzcash-verify.xyz"))
    assertEquals(Reason.BRAND, sms("03001234567", "HBL: claim your reward at hbl-rewards.top/claim"))
    assertEquals(Reason.BRAND, sms("+92 321 7654321", "Bank Alfalah card holder, apni details www.alfalah-update.com par dein"))
  }

  @Test fun aBrandTextFromAPhoneNumberWithANumberToCallAndAPretextIsFlagged() {
    assertEquals(Reason.BRAND, sms("03451234567", "Mubarak ho! Aap ka Easypaisa inaam Rs 50,000 nikla hai. Rabta karein 0300-1234567"))
    assertEquals(Reason.BRAND, sms("03451234567", "Meezan Bank: your account is on hold. To verify call 042-111-331-331"))
    assertEquals(Reason.BRAND, sms("۰۳۴۵۱۲۳۴۵۶۷", "NayaPay bonus claim karne ke liye WhatsApp 03001234567"))   // Urdu digits in the sender count
  }

  @Test fun aThreatWithUrgencyAndALinkIsFlaggedInEnglishAndRomanUrdu() {
    assertEquals(Reason.THREAT, sms("03001112233", "Aap ka account band ho jayega. Foran is link par verify karein bit.ly/abc12"))
    assertEquals(Reason.THREAT, sms("+923001112233", "CNIC expired click www.update-cnic.com"))
    assertEquals(Reason.THREAT, sms("03001112233", "Your account will be suspended within 24 hours. Verify now: https://secure-login.site/a"))
    assertEquals(Reason.THREAT, sms("03001112233", "Aap ki SIM block ho jaye gi, warna abhi tap karein pta-sim.online"))
  }

  @Test fun aThreatWithoutALinkOrWithoutUrgencyIsNotFlagged() {
    assertNull(sms("03001112233", "Your account will be blocked. Call the bank."))   // no link
    assertNull(sms("03001112233", "My old account was closed last year, see blog.example.com"))   // no urgency word
  }

  @Test fun shortCodesNamesAndOtherAppsAreNeverChecked() {
    val scam = "Your JazzCash account will be blocked. Verify now: http://jazzcash-verify.xyz"
    assertNull(sms("8558", scam))
    assertNull(sms("UBL-Help", scam))   // ruling: a name is not judged, so a look-alike name is not flagged either
    assertNull(sms(null, scam))
    assertNull(sms("", scam))
    assertNull(ScamCheck.check(false, "+923001234567", scam))   // WhatsApp and every other app
  }

  @Test fun senderKinds() {
    assertEquals(SenderKind.PHONE, ScamCheck.senderKind("+923001234567"))
    assertEquals(SenderKind.PHONE, ScamCheck.senderKind("0300-1234567"))
    assertEquals(SenderKind.PHONE, ScamCheck.senderKind("(042) 111 225 111"))
    assertEquals(SenderKind.SHORT_CODE, ScamCheck.senderKind("8558"))
    assertEquals(SenderKind.SHORT_CODE, ScamCheck.senderKind("1326"))
    assertEquals(SenderKind.NAME, ScamCheck.senderKind("JazzCash"))
    assertEquals(SenderKind.NAME, ScamCheck.senderKind("Ali"))
    assertEquals(SenderKind.NONE, ScamCheck.senderKind("  "))
  }

  @Test fun amountsAndAbbreviationsAreNotLinks() {
    for (t in listOf("Rs.500 paid", "A/C.no 1234", "Mr.Ali sent PKR 1,500.00", "e.g. this", "Rs 5,000.00 at 10.30 a.m")) assertEquals(t, false, ScamCheck.hasLink(t))
    for (t in listOf("bit.ly/x1", "https://a.b", "www.x.pk", "ubl-verify.com.pk/login", "go to secure.site")) assertEquals(t, true, ScamCheck.hasLink(t))
  }
}
