package expo.modules.strongroomvault.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FormDetectorTest {
  // android.text.InputType values, copied so the test needs no Android classes.
  private val text = 1
  private val textPassword = 1 or 128
  private val textWebPassword = 1 or 224
  private val textVisiblePassword = 1 or 144
  private val textEmail = 1 or 32
  private val textWebEmail = 1 or 208
  private val textUri = 1 or 16
  private val number = 2
  private val numberPassword = 2 or 16

  private fun node(
    index: Int,
    hints: List<String> = emptyList(),
    inputType: Int = text,
    htmlType: String? = null,
    htmlAutocomplete: String? = null,
    htmlName: String? = null,
    idEntry: String? = null,
    hintText: String? = null,
    webDomain: String? = null,
    maxLength: Int? = null,
    labels: String? = null,
    guess: String? = null,
  ) = FieldNode(index, hints, inputType, htmlType, htmlAutocomplete, htmlName, idEntry, hintText, webDomain, null, maxLength, labels, guess)

  private fun form(username: Int? = null, password: Int? = null, newPassword: Int? = null, card: CardFields? = null, otp: List<Int> = emptyList()) =
    DetectedForm(username, password, newPassword, card, otp)

  private fun card(number: Int? = null, holder: Int? = null, expMonth: Int? = null, expYear: Int? = null, expDate: Int? = null, cvc: Int? = null) =
    CardFields(number, holder, expMonth, expYear, expDate, cvc)

  @Test fun hintsWin() {
    val nodes = listOf(node(0, hints = listOf("username")), node(1, hints = listOf("password")))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(nodes))
  }

  @Test fun hintsCompareCaseInsensitivelyAndOutrankInputType() {
    val nodes = listOf(node(0, hints = listOf("EmailAddress"), inputType = text), node(1, hints = listOf("PASSWORD"), inputType = text))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(nodes))
    assertEquals(form(newPassword = 0), FormDetector.detect(listOf(node(0, hints = listOf("newPassword"), inputType = textPassword))))
  }

  @Test fun newUsernameHintIsAUsername() {
    val nodes = listOf(node(0, hints = listOf("newUsername")), node(1, hints = listOf("newPassword")))
    assertEquals(form(username = 0, newPassword = 1), FormDetector.detect(nodes))
  }

  @Test fun repeatBoxOnASignupFormIsConfirm() {
    val nodes = listOf(node(0, hints = listOf("emailAddress")), node(1, hints = listOf("newPassword")), node(2, hints = listOf("newPassword")))
    assertEquals(DetectedForm(0, null, 1, null, confirm = listOf(2)), FormDetector.detect(nodes))
  }

  @Test fun htmlAutocompleteNewPassword() {
    val nodes = listOf(
      node(0, htmlType = "email", htmlAutocomplete = "email"),
      node(1, htmlType = "password", htmlAutocomplete = "new-password"),
    )
    assertEquals(form(username = 0, newPassword = 1), FormDetector.detect(nodes))
  }

  @Test fun htmlAutocompleteMatchesAnyToken() {
    val nodes = listOf(
      node(0, htmlAutocomplete = "section-login username"),
      node(1, htmlType = "password", htmlAutocomplete = "section-login current-password"),
    )
    assertEquals(form(username = 0, password = 1), FormDetector.detect(nodes))
  }

  @Test fun currentAndNewPasswordAreBothSet() {
    val nodes = listOf(
      node(0, htmlAutocomplete = "username"),
      node(1, htmlAutocomplete = "current-password"),
      node(2, htmlAutocomplete = "new-password"),
    )
    assertEquals(form(username = 0, password = 1, newPassword = 2), FormDetector.detect(nodes))
  }

  @Test fun htmlTypePasswordIsAPasswordField() {
    assertEquals(form(password = 0), FormDetector.detect(listOf(node(0, htmlType = "password"))))
  }

  @Test fun inputTypeOnlyLoginForm() {
    val nodes = listOf(node(0, inputType = textEmail), node(1, inputType = textPassword))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(nodes))
  }

  @Test fun everyPasswordVariationCounts() {
    for (t in listOf(textPassword, textWebPassword, textVisiblePassword, numberPassword)) {
      assertEquals("type $t", form(password = 0), FormDetector.detect(listOf(node(0, inputType = t))))
    }
    for (t in listOf(textEmail, textWebEmail)) {
      assertEquals("type $t", form(username = 1, password = 2), FormDetector.detect(listOf(node(0), node(1, inputType = t), node(2, inputType = textPassword))))
    }
  }

  @Test fun variationBitsOnlyMeanPasswordInTheirOwnClass() {
    // 16 is TYPE_NUMBER_VARIATION_PASSWORD in the number class but TYPE_TEXT_VARIATION_URI in the text class.
    assertEquals(form(), FormDetector.detect(listOf(node(0, inputType = textUri))))
  }

  @Test fun usernameIsFieldBeforePassword() {
    val nodes = listOf(
      node(0, hintText = "Search"),
      node(1, inputType = textEmail),
      node(2, inputType = textPassword),
    )
    assertEquals(form(username = 1, password = 2), FormDetector.detect(nodes))
  }

  @Test fun usernameIsTheNearestCandidateNotTheFirst() {
    val nodes = listOf(node(0, inputType = textEmail), node(1, inputType = textEmail), node(2, inputType = textPassword))
    assertEquals(form(username = 1, password = 2), FormDetector.detect(nodes))
  }

  @Test fun searchBoxNamedLikeAUserFieldDoesNotWin() {
    val nodes = listOf(node(0, idEntry = "search_users"), node(1, idEntry = "login_name"), node(2, inputType = textPassword))
    assertEquals(form(username = 1, password = 2), FormDetector.detect(nodes))
    assertEquals(form(password = 1), FormDetector.detect(listOf(node(0, idEntry = "search_users"), node(1, inputType = textPassword))))
  }

  @Test fun keywordsPickTheUsernameAndLoseToStrongerSignals() {
    assertEquals(form(username = 1, password = 2), FormDetector.detect(listOf(node(0), node(1, htmlName = "userId"), node(2, inputType = textPassword))))
    assertEquals(form(username = 0, password = 2), FormDetector.detect(listOf(node(0, inputType = textEmail), node(1, idEntry = "login_code"), node(2, inputType = textPassword))))
  }

  @Test fun usernameFallsBackToTheNearestPlainTextField() {
    val nodes = listOf(node(0), node(1), node(2, inputType = textPassword))
    assertEquals(form(username = 1, password = 2), FormDetector.detect(nodes))
  }

  @Test fun nonTextFieldsAreNeverTheUsernameFallback() {
    assertEquals(form(password = 1), FormDetector.detect(listOf(node(0, inputType = 4), node(1, inputType = textPassword))))
    assertEquals(form(password = 1), FormDetector.detect(listOf(node(0, inputType = textUri), node(1, inputType = textPassword))))
  }

  @Test fun usernameAfterThePasswordIsIgnored() {
    val nodes = listOf(node(0, inputType = textPassword), node(1, inputType = textEmail))
    assertEquals(form(password = 0), FormDetector.detect(nodes))
  }

  @Test fun passwordKeywordNeedsNoPasswordInputType() {
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, idEntry = "email"), node(1, hintText = "Password"))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, idEntry = "passport_number"))))
  }

  // A sign-up form that marks nothing. The first box stays the password too, so a saved login still fills it if this was a sign-in after all.
  @Test fun twoUnmarkedPasswordBoxesAreANewPasswordAndItsRepeat() {
    val nodes = listOf(node(0, inputType = textEmail), node(1, inputType = textPassword), node(2, inputType = textPassword))
    assertEquals(DetectedForm(0, 1, 1, null, confirm = listOf(2)), FormDetector.detect(nodes))
  }

  @Test fun threeUnmarkedPasswordBoxesAreTheCurrentOneTheNewOneAndItsRepeat() {
    val nodes = listOf(node(0, inputType = textEmail)) + (1..3).map { node(it, inputType = textPassword) }
    assertEquals(DetectedForm(0, 1, 2, null, confirm = listOf(3)), FormDetector.detect(nodes))
  }

  // A saved password typed into the repeat box would be wrong whatever the form is.
  @Test fun anUnmarkedRepeatOfAMarkedNewPasswordIsNotThePassword() {
    val nodes = listOf(node(0, inputType = textEmail), node(1, hints = listOf("new-password"), htmlType = "password"), node(2, htmlType = "password", labels = "Repeat password"))
    assertEquals(DetectedForm(0, null, 1, null, confirm = listOf(2)), FormDetector.detect(nodes))
  }

  @Test fun aPasswordBoxInAnotherFrameIsNoRepeatAndDoesNotStopTheFill() {
    val nodes = listOf(node(0, htmlType = "email", webDomain = "bank.com"), node(1, htmlType = "password", webDomain = "bank.com"), node(2, htmlType = "password", webDomain = "widget.example"))
    val f = FormDetector.detect(nodes)
    assertEquals(form(username = 0, password = 1), f)
    assertTrue(FormDetector.allTargetsInDomain(nodes, f, "bank.com"))
  }

  // A change form whose current password is shown, or is a text box by its words: beside new-password boxes it is the current one, never a username.
  @Test fun aShownCurrentPasswordIsNeverTheUsername() {
    val new = listOf(node(2, inputType = textPassword), node(3, inputType = textPassword))
    val shown = listOf(
      node(1, inputType = textVisiblePassword),
      node(1, idEntry = "current_password"),
      node(1, htmlType = "text", htmlName = "oldpw", labels = "Old password"),
      node(1, htmlType = "text", labels = "Current"),
      node(1, hintText = "Password"),
      node(1, idEntry = "login_password"),
      node(1, htmlType = "text", labels = "Your existing login"),
    )
    for (current in shown) {
      val typed = current.inputType == textVisiblePassword
      val change = DetectedForm(null, 1.takeIf { typed }, 2, null, confirm = listOf(3), current = 1.takeIf { !typed })
      assertEquals("$current", change, FormDetector.detect(listOf(current) + new))
      assertEquals("$current", change.copy(username = 0), FormDetector.detect(listOf(node(0, inputType = textEmail), current) + new))
    }
    val marked = listOf(node(1, inputType = textVisiblePassword), node(2, hints = listOf("newPassword")), node(3, hints = listOf("newPassword")))
    assertEquals(DetectedForm(null, 1, 2, null, confirm = listOf(3)), FormDetector.detect(marked))
  }

  // The same shown password where no box is told to be a new one, because the second only says "Password": it was saved, and listed, as the username.
  @Test fun aBoxThatSaysPasswordIsNeverTheUsername() {
    val masked = node(2, inputType = textPassword, labels = "Password")
    for (words in listOf("Current password", "Old password", "Password", "Your password")) {
      for (shown in listOf(node(1, inputType = textVisiblePassword, labels = words), node(1, htmlType = "text", labels = words), node(1, hintText = words))) {
        assertEquals("$shown", form(password = 2), FormDetector.detect(listOf(shown, masked)))
        assertEquals("$shown", form(username = 0, password = 2), FormDetector.detect(listOf(node(0, inputType = textEmail), shown, masked)))
      }
    }
    // The page's own word, an address keyboard and a name that only holds the letters are still a username.
    for (user in listOf(node(1, hints = listOf("username"), labels = "Not your password"), node(1, inputType = textEmail, labels = "Not your password"), node(1, inputType = textVisiblePassword, labels = "Compass ID"))) {
      assertEquals("$user", form(username = 1, password = 2), FormDetector.detect(listOf(user, masked)))
    }
  }

  // "Current employer" is a question of its own: it took the email's place and got the saved password.
  @Test fun currentAndOldCountOnlyWithAPasswordOrAlone() {
    val new = listOf(node(2, inputType = textPassword), node(3, inputType = textPassword))
    for (words in listOf("Current employer", "Old address", "Existing customer number", "Previous school")) {
      for (question in listOf(node(0, htmlType = "text", labels = words), node(0, idEntry = words.replace(' ', '_').lowercase()), node(0, hintText = words))) {
        assertEquals("$question", DetectedForm(1, 2, 2, null, confirm = listOf(3)), FormDetector.detect(listOf(question, node(1, inputType = textEmail)) + new))
      }
    }
    for (alone in listOf("Current", "Old:", "Current\nfield-3")) {
      assertNull(alone, FormDetector.detect(listOf(node(1, htmlType = "text", labels = alone)) + new).username)
    }
  }

  // A saved password goes into real password boxes only. A text box that says it is the current one is read when the form is saved, to tell which login changes.
  @Test fun aPasswordIsNeverFilledIntoATextBoxOfANewPasswordForm() {
    val new = listOf(node(2, hints = listOf("new-password"), htmlType = "password"), node(3, hints = listOf("new-password"), htmlType = "password"))
    for (text in listOf(node(1, htmlType = "text", htmlName = "password_hint"), node(4, htmlType = "text", htmlName = "password_hint"), node(1, htmlType = "text", labels = "Current password"))) {
      assertNull("$text", FormDetector.detect(listOf(text) + new).password)
    }
    val change = FormDetector.detect(listOf(node(1, htmlType = "text", labels = "Current password")) + new)
    val typed = Submitted.of(change, listOf(null, "made-up-old", "made-up-new", "made-up-new"))!!
    assertEquals(listOf("", "made-up-new", "made-up-old"), listOf(typed.username, typed.password, typed.current))
    assertEquals(listOf(1), Submitted.beside(change))
    assertEquals(1, FormDetector.detect(listOf(node(1, inputType = textVisiblePassword)) + new).password)
    val hint = node(1, htmlType = "text", htmlName = "password_hint")
    for (rest in listOf(new, listOf(node(2, htmlType = "password"), node(3, htmlType = "password")))) {
      assertEquals(DetectedForm(null, 0, 2, null, confirm = listOf(3)), FormDetector.detect(listOf(node(0, htmlType = "password"), hint) + rest))
    }
  }

  // A sign-up whose name box only switches autocorrect off says so in its words; and a sign-in is read as before.
  @Test fun aNameBoxWithAutocorrectOffIsStillTheUsername() {
    val name = node(0, inputType = textVisiblePassword, idEntry = "username")
    assertEquals(DetectedForm(0, 1, 1, null, confirm = listOf(2)), FormDetector.detect(listOf(name, node(1, inputType = textPassword), node(2, inputType = textPassword))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword), node(1, inputType = textPassword))))
  }

  // A name box with autocorrect off and a PIN box are password boxes only by their keyboard.
  @Test fun onlyMaskedBoxesPairUp() {
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword), node(1, inputType = textPassword))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = numberPassword), node(1, inputType = textPassword))))
  }

  // Chrome says what it takes each box for, which is all there is to go by on a sign-up form with one unmarked box. A guess: saved logins still fill it.
  @Test fun chromesOwnGuessMarksANewPassword() {
    for (g in listOf("ACCOUNT_CREATION_PASSWORD", "NEW_PASSWORD", "PROBABLY_NEW_PASSWORD")) {
      assertEquals(g, form(username = 0, password = 1, newPassword = 1), FormDetector.detect(listOf(node(0, htmlType = "email"), node(1, htmlType = "password", guess = g))))
    }
    for (g in listOf("PASSWORD", "NOT_NEW_PASSWORD", "NOT_ACCOUNT_CREATION_PASSWORD", "UNKNOWN_TYPE", "HTML_TYPE_UNSPECIFIED", "")) {
      assertEquals(g, form(username = 0, password = 1), FormDetector.detect(listOf(node(0, htmlType = "email"), node(1, htmlType = "password", guess = g))))
    }
    val pair = listOf(node(0, htmlType = "password", guess = "ACCOUNT_CREATION_PASSWORD"), node(1, htmlType = "password", guess = "CONFIRMATION_PASSWORD"))
    assertEquals(DetectedForm(null, 0, 0, null, confirm = listOf(1)), FormDetector.detect(pair))
    // The page's own word wins, and a guess never makes a password box of another field.
    assertEquals(form(password = 0), FormDetector.detect(listOf(node(0, hints = listOf("current-password"), htmlType = "password", guess = "NEW_PASSWORD"))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlType = "text", guess = "NEW_PASSWORD"))))
  }

  @Test fun nodesAreReadInIndexOrder() {
    val nodes = listOf(node(2, inputType = textPassword), node(1, inputType = textEmail), node(0, hintText = "Search"))
    assertEquals(form(username = 1, password = 2), FormDetector.detect(nodes))
  }

  @Test fun aLoneUsernameHintStillFillsButALoneEmailBoxDoesNot() {
    assertEquals(form(username = 0), FormDetector.detect(listOf(node(0, hints = listOf("username")))))
    assertEquals(form(username = 0), FormDetector.detect(listOf(node(0, htmlAutocomplete = "username"))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, inputType = textEmail), node(1, idEntry = "email"))))
  }

  @Test fun cardFieldsFromAutocomplete() {
    val nodes = listOf(
      node(0, htmlAutocomplete = "cc-name"),
      node(1, htmlAutocomplete = "cc-number"),
      node(2, htmlAutocomplete = "cc-exp-month"),
      node(3, htmlAutocomplete = "cc-exp-year"),
      node(4, htmlAutocomplete = "cc-csc"),
    )
    assertEquals(form(card = card(number = 1, holder = 0, expMonth = 2, expYear = 3, cvc = 4)), FormDetector.detect(nodes))
    assertEquals(form(card = card(number = 0, expDate = 1)), FormDetector.detect(listOf(node(0, htmlAutocomplete = "cc-number"), node(1, htmlAutocomplete = "cc-exp"))))
  }

  @Test fun cardFieldsFromHints() {
    val nodes = listOf(
      node(0, hints = listOf("personName")),
      node(1, hints = listOf("creditCardNumber")),
      node(2, hints = listOf("creditCardExpirationDate")),
      node(3, hints = listOf("creditCardExpirationMonth")),
      node(4, hints = listOf("creditCardExpirationYear")),
      node(5, hints = listOf("creditCardSecurityCode")),
    )
    assertEquals(form(card = card(number = 1, holder = 0, expMonth = 3, expYear = 4, expDate = 2, cvc = 5)), FormDetector.detect(nodes))
  }

  // Chrome and WebView send no "autocomplete" HtmlInfo attribute: they pass the page's autocomplete tokens as the autofill hints (FormData.fillViewStructure).
  @Test fun cardFieldsFromChromeAutocompleteHints() {
    val nodes = listOf(
      node(0, hints = listOf("cc-name"), htmlType = "text"),
      node(1, hints = listOf("billing", "cc-number"), htmlType = "text"),
      node(2, hints = listOf("cc-exp"), htmlType = "text"),
      node(3, hints = listOf("cc-csc"), htmlType = "text"),
    )
    assertEquals(form(card = card(number = 1, holder = 0, expDate = 2, cvc = 3)), FormDetector.detect(nodes))
  }

  // The same page in Chrome: every token arrives as a hint. "new-password" was not among the known ones, so Chrome never got a suggestion.
  @Test fun signUpFieldsFromChromeAutocompleteHints() {
    val signUp = listOf(
      node(0, hints = listOf("email"), inputType = 0, htmlType = "text", htmlName = "contact"),
      node(1, inputType = 0, htmlType = "tel", htmlName = "phone"),
      node(2, hints = listOf("section-a", "new-password"), inputType = 0, htmlType = "password"),
      node(3, hints = listOf("New-Password"), inputType = 0, htmlType = "password"),
    )
    assertEquals(DetectedForm(0, null, 2, null, confirm = listOf(3)), FormDetector.detect(signUp))
    val change = listOf(
      node(0, hints = listOf("username"), inputType = 0, htmlType = "text"),
      node(1, hints = listOf("current-password", "webauthn"), inputType = 0, htmlType = "password"),
      node(2, hints = listOf("new-password"), inputType = 0, htmlType = "password"),
    )
    assertEquals(form(username = 0, password = 1, newPassword = 2), FormDetector.detect(change))
  }

  @Test fun aLoneHolderNameIsNotACardForm() {
    assertEquals(form(), FormDetector.detect(listOf(node(0, hints = listOf("personName")))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlAutocomplete = "cc-name"))))
    assertEquals(form(card = card(holder = 0, cvc = 1)), FormDetector.detect(listOf(node(0, htmlAutocomplete = "cc-name"), node(1, htmlAutocomplete = "cc-csc"))))
  }

  @Test fun aLoginAndACardCanShareAPage() {
    val nodes = listOf(node(0, hints = listOf("username")), node(1, hints = listOf("password")), node(2, hints = listOf("creditCardNumber")))
    assertEquals(form(username = 0, password = 1, card = card(number = 2)), FormDetector.detect(nodes))
  }

  @Test fun noPasswordNoCardIsEmptyForm() {
    assertEquals(form(), FormDetector.detect(listOf(node(0, hintText = "Search"))))
    assertEquals(form(), FormDetector.detect(emptyList()))
    assertNull(FormDetector.detect(listOf(node(0, hintText = "Search"))).card)
  }

  @Test fun crossOriginFrameGetsNoFill() {
    val nodes = listOf(node(0, webDomain = "bank.com"), node(1, webDomain = "ads.example"))
    val f = form(username = 0, password = 1)
    assertFalse(FormDetector.allTargetsInDomain(nodes, f, "bank.com"))
    val same = listOf(node(0, webDomain = "Bank.com."), node(1, webDomain = "Bank.com."))
    assertTrue(FormDetector.allTargetsInDomain(same, f, "bank.com"))
    assertFalse(FormDetector.allTargetsInDomain(listOf(node(0, webDomain = "bank.com"), node(1, webDomain = null)), f, "bank.com"))
  }

  // The generated password is filled into the repeat box too, so a repeat box in another frame must stop the fill like any other target.
  @Test fun aRepeatBoxInAnotherFrameStopsTheFill() {
    val nodes = listOf(node(0, htmlAutocomplete = "new-password", webDomain = "bank.com"), node(1, htmlAutocomplete = "new-password", webDomain = "evil.example"))
    val f = FormDetector.detect(nodes)
    assertEquals(0, f.newPassword)
    assertEquals(listOf(1), f.confirm)
    assertFalse(FormDetector.allTargetsInDomain(nodes, f, "bank.com"))
    assertNull(FormDetector.origin(nodes, f))
    val same = listOf(node(0, htmlAutocomplete = "new-password", webDomain = "bank.com"), node(1, htmlAutocomplete = "new-password", webDomain = "bank.com"))
    assertTrue(FormDetector.allTargetsInDomain(same, FormDetector.detect(same), "bank.com"))
  }

  @Test fun everyFilledFieldMustReportTheDomain() {
    val nodes = listOf(
      node(0, webDomain = "bank.com"),
      node(1, webDomain = "bank.com"),
      node(2, webDomain = "bank.com"),
      node(3, webDomain = "bank.com"),
      node(4, webDomain = "evil.example"),
      node(5, webDomain = "elsewhere.example"),
    )
    val f = form(username = 0, password = 1, newPassword = 2, card = card(number = 3, cvc = 4))
    assertFalse(FormDetector.allTargetsInDomain(nodes, f, "bank.com"))
    assertTrue(FormDetector.allTargetsInDomain(nodes, form(username = 0, password = 1, newPassword = 2, card = card(number = 3)), "bank.com"))
    assertTrue(FormDetector.allTargetsInDomain(nodes, form(username = 0, password = 1), "bank.com"))
  }

  @Test fun visiblePasswordNeverBeatsARealPasswordField() {
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword), node(1, inputType = textPassword))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword), node(1, inputType = textWebPassword))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword), node(1, htmlType = "password"))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword), node(1, htmlAutocomplete = "current-password"))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = numberPassword), node(1, inputType = textVisiblePassword))))
    assertEquals(form(username = 0, password = 2), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword), node(1, inputType = numberPassword), node(2, inputType = textPassword))))
  }

  @Test fun visibleAndNumberPasswordsStillDetectWhenAlone() {
    assertEquals(form(password = 0), FormDetector.detect(listOf(node(0, inputType = textVisiblePassword))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textEmail), node(1, inputType = textVisiblePassword))))
    assertEquals(form(password = 0), FormDetector.detect(listOf(node(0, inputType = numberPassword))))
  }

  @Test fun inputTypeFlagBitsDoNotHideTheVariation() {
    val noSuggestions = 0x80000
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, inputType = textEmail or noSuggestions), node(1, inputType = textPassword or noSuggestions))))
    assertEquals(form(password = 0), FormDetector.detect(listOf(node(0, inputType = numberPassword or noSuggestions))))
  }

  @Test fun passwordKeywordIsBoundedAndSkipsSearchBoxes() {
    val notPasswords = listOf("search_passwords", "Search passengers", "passenger", "passage", "compass", "bypass", "Pass ID", "passport_number", "pass_type")
    for (s in notPasswords) {
      assertEquals(s, form(), FormDetector.detect(listOf(node(0, idEntry = s))))
      assertEquals(s, form(), FormDetector.detect(listOf(node(0, hintText = s))))
    }
    for (s in listOf("password", "passwd", "user_pass", "passcode", "etPassword", "loginPassword", "Enter your password", "passphrase")) {
      assertEquals(s, form(password = 0), FormDetector.detect(listOf(node(0, idEntry = s))))
      assertEquals(s, form(password = 0), FormDetector.detect(listOf(node(0, hintText = s))))
    }
  }

  @Test fun aKnownNonLoginHintNeverFallsThroughToInputType() {
    assertEquals(form(), FormDetector.detect(listOf(node(0, hints = listOf("smsOTPCode"), inputType = textPassword))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, hints = listOf("oneTimeCode"), inputType = numberPassword))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlAutocomplete = "one-time-code", htmlType = "password"))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlAutocomplete = "section-a one-time-code", inputType = textPassword))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlAutocomplete = "cc-type", inputType = textPassword))))
    assertEquals(form(card = card(cvc = 0)), FormDetector.detect(listOf(node(0, hints = listOf("creditCardSecurityCode"), inputType = numberPassword))))
    assertEquals(form(card = card(cvc = 0)), FormDetector.detect(listOf(node(0, htmlAutocomplete = "cc-csc", inputType = textPassword))))
    assertEquals(form(username = 0, password = 2, otp = listOf(1)), FormDetector.detect(listOf(node(0, inputType = textEmail), node(1, hints = listOf("smsOTPCode")), node(2, inputType = textPassword))))
  }

  @Test fun fieldsOfNonTextHtmlTypesAreIgnored() {
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlType = "checkbox", idEntry = "remember_password"))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlType = "hidden", htmlAutocomplete = "username"))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, htmlType = "SEARCH", idEntry = "user"), node(1, htmlType = "submit"))))
    val nodes = listOf(node(0, inputType = textEmail), node(1, htmlType = "checkbox", idEntry = "remember_password"), node(2, inputType = textPassword))
    assertEquals(form(username = 0, password = 2), FormDetector.detect(nodes))
    assertEquals(form(password = 2), FormDetector.detect(listOf(node(0, htmlType = "checkbox"), node(1, htmlType = "radio"), node(2, inputType = textPassword))))
  }

  @Test fun htmlTypesAreCaseInsensitiveAndABlankOneIsAbsent() {
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, htmlType = "Email"), node(1, htmlType = "PASSWORD"))))
    assertEquals(form(username = 0, password = 1), FormDetector.detect(listOf(node(0, htmlType = ""), node(1, inputType = textPassword))))
    assertEquals(form(username = 0, password = 2), FormDetector.detect(listOf(node(0, htmlType = "tel", idEntry = "user"), node(1, htmlType = "number"), node(2, htmlType = "password"))))
  }

  @Test fun anEmptyFormOrAnUnreadableHostIsNeverInDomain() {
    val nodes = listOf(node(0, webDomain = "bank.com"))
    assertFalse(FormDetector.allTargetsInDomain(nodes, form(), "bank.com"))
    assertFalse(FormDetector.allTargetsInDomain(nodes, form(password = 0), "not a host"))
    assertFalse(FormDetector.allTargetsInDomain(nodes, form(password = 7), "bank.com"))
    assertFalse(FormDetector.allTargetsInDomain(listOf(node(0, webDomain = "not a host")), form(password = 0), "bank.com"))
  }

  @Test fun originComesFromTheTargetFieldsOnly() {
    val ad = FieldNode(5, emptyList(), text, null, null, null, null, null, "ads.example", "https")
    val native = listOf(node(0), node(1), ad)
    assertEquals(Origin(null, null), FormDetector.origin(native, form(username = 0, password = 1)))
    val web = listOf(FieldNode(0, emptyList(), text, null, null, null, null, null, "bank.com", "https"), FieldNode(1, emptyList(), text, null, null, null, null, null, "bank.com", "https"), ad)
    assertEquals(Origin("bank.com", "https"), FormDetector.origin(web, form(username = 0, password = 1)))
  }

  @Test fun originIsNullWhenTargetFieldsDisagree() {
    val mixed = listOf(node(0), FieldNode(1, emptyList(), text, null, null, null, null, null, "bank.com", "https"))
    assertNull(FormDetector.origin(mixed, form(username = 0, password = 1)))
    val schemes = listOf(FieldNode(0, emptyList(), text, null, null, null, null, null, "bank.com", "http"), FieldNode(1, emptyList(), text, null, null, null, null, null, "bank.com", "https"))
    assertNull(FormDetector.origin(schemes, form(username = 0, password = 1)))
    assertNull(FormDetector.origin(mixed, form(card = card(number = 0, cvc = 1))))
  }

  @Test fun otpHintsAndAutocompleteMarkCodeFields() {
    for (h in listOf("smsOTPCode", "emailOTPCode", "2faAppOTPCode", "oneTimeCode", "one-time-code", "MyBankOTP")) {
      assertEquals(h, form(otp = listOf(0)), FormDetector.detect(listOf(node(0, hints = listOf(h)))))
    }
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, hints = listOf("smsOTPCode"), inputType = number))))
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, htmlAutocomplete = "one-time-code"))))
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, htmlAutocomplete = "section-b one-time-code"))))
  }

  @Test fun otpKeywordsNeedANumericShortBox() {
    for (s in listOf("otp", "code", "verificationCode", "2faCode", "confirmationCode", "enterOtp", "smsCode", "tasdeeqCode")) {
      assertEquals(s, form(otp = listOf(0)), FormDetector.detect(listOf(node(0, idEntry = s, inputType = number))))
    }
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, htmlName = "code", htmlType = "tel"))))
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, htmlName = "code", htmlType = "number"))))
    // A text box named "code" is a promo or country code, not a verification code.
    assertEquals(form(), FormDetector.detect(listOf(node(0, idEntry = "code"))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, idEntry = "otp"))))
  }

  @Test fun urduAndArabicWordsMarkCodeFields() {
    for (s in listOf("رمز", "كود", "کوڈ", "تصدیق", "التحقق", "رمزالتحقق")) {
      assertEquals(s, form(otp = listOf(0)), FormDetector.detect(listOf(node(0, idEntry = s, inputType = number))))
      assertEquals(s, form(otp = listOf(0)), FormDetector.detect(listOf(node(0, hintText = s, inputType = number))))
    }
    // Still needs a numeric box.
    assertEquals(form(), FormDetector.detect(listOf(node(0, idEntry = "رمز"))))
  }

  @Test fun otpBoxesAreFourToEightDigitsLong() {
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, idEntry = "otp", inputType = number, maxLength = 4))))
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, idEntry = "otp", inputType = number, maxLength = 8))))
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, idEntry = "otp", inputType = number))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, idEntry = "otp", inputType = number, maxLength = 3))))
    assertEquals(form(), FormDetector.detect(listOf(node(0, idEntry = "otp", inputType = number, maxLength = 12))))
    // The length bounds only bind the keyword heuristic: an explicit hint is a code field whatever its length filter.
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, hints = listOf("oneTimeCode"), inputType = number, maxLength = 12))))
  }

  @Test fun otherKindsOfCodeAreNeverOtp() {
    for (s in listOf("cvc", "cvv", "csc", "cardCvc", "securityCode", "cardCode", "pin", "pincode", "zipCode", "postalCode", "postCode", "countryCode", "areaCode", "Pass ID", "barcode")) {
      assertEquals(s, form(), FormDetector.detect(listOf(node(0, idEntry = s, inputType = number))))
      assertEquals(s, form(), FormDetector.detect(listOf(node(0, hintText = s, inputType = number))))
    }
  }

  @Test fun aCardCheckoutHasNoOtpField() {
    val nodes = listOf(
      node(0, htmlAutocomplete = "cc-number", htmlType = "text"),
      node(1, htmlName = "securityCode", inputType = number, maxLength = 4),
      node(2, htmlAutocomplete = "cc-exp-month", htmlType = "text"),
      node(3, htmlAutocomplete = "cc-exp-year", htmlType = "text"),
    )
    assertEquals(form(card = card(number = 0, expMonth = 2, expYear = 3)), FormDetector.detect(nodes))
  }

  @Test fun anOtpFieldDoesNotDisturbLoginOrSignupForms() {
    assertEquals(
      form(username = 0, password = 2, otp = listOf(1)),
      FormDetector.detect(listOf(node(0, inputType = textEmail), node(1, idEntry = "otp", inputType = number), node(2, inputType = textPassword))),
    )
    assertEquals(
      DetectedForm(0, null, 1, null, otp = listOf(3), confirm = listOf(2)),
      FormDetector.detect(listOf(node(0, hints = listOf("emailAddress")), node(1, hints = listOf("newPassword")), node(2, hints = listOf("newPassword")), node(3, idEntry = "code", inputType = number, maxLength = 6))),
    )
  }

  @Test fun aLoneOtpFieldIsStillDetected() {
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, idEntry = "otp", inputType = number))))
    assertEquals(form(otp = listOf(0)), FormDetector.detect(listOf(node(0, hints = listOf("smsOTPCode")))))
  }

  @Test fun otpFieldsCountAsTargetsForOriginAndDomain() {
    val good = listOf(node(0, webDomain = "bank.com", inputType = textEmail), node(1, webDomain = "bank.com", idEntry = "otp", inputType = number))
    val evil = listOf(node(0, webDomain = "bank.com", inputType = textEmail), node(1, webDomain = "evil.example", idEntry = "otp", inputType = number))
    val f = form(username = 0, otp = listOf(1))
    assertTrue(FormDetector.allTargetsInDomain(good, f, "bank.com"))
    assertFalse(FormDetector.allTargetsInDomain(evil, f, "bank.com"))
    assertEquals(Origin("bank.com", null), FormDetector.origin(good, f))
    assertNull(FormDetector.origin(evil, f))
  }
}
