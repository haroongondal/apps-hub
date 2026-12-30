# Strongroom: design

Working name **Strongroom**. A personal password manager, written entirely as the
owner's own code, that replaces Google Password Manager. Status: approved by the
owner on 2026-10-30.

Mockups from the design session: `.superpowers/brainstorm/6147-1793289451/content/android-flows.html`
(fill, save, import, vault list, entry, recovery key).

## 1. Intent and why

The owner wants their passwords out of Google and out of every other company's
hands. They gave four reasons and hold all of them:

1. **A company could read them**, whatever it says about encryption.
2. **A breach could leak them.**
3. **They could lose access**: a locked, banned or closed account takes every password with it.
4. **They want to own it**: their data, their code, their rules.

Reason 4 is decisive. Self-hosting an existing open-source manager (Vaultwarden plus
Bitwarden apps, or KeePass apps) was offered and **declined**: every part is to be
the owner's own code. Don't propose an existing app as a substitute. Audited
libraries for the crypto primitives are fine and expected (§6). Writing our own
cipher or KDF is not.

## 2. What it does

- Stores **logins** (name, website and/or app, username, password, note,
  authenticator code, §15), **payment cards**, **secure notes** and **passes**
  (membership, loyalty and gym cards that are not bank cards) in an encrypted vault.
- **Fills** logins into Android apps and websites. Fills cards into card fields
  that are labelled as card fields. Fills **authenticator codes** (TOTP stored
  on the login) and **verification codes from text messages** into code
  fields (§15).
- **Offers to save** a login when the owner signs up or logs in with a password
  it doesn't know, or **offers to update** one that changed.
- **Imports** everything from a Google Password Manager export, once.
- **Syncs** through the owner's own Cloudflare account, which only ever holds
  ciphertext. Every device keeps a full local copy, so losing the server costs
  sync, not passwords.
- **Recovery key**: shown once at setup. It is the only way back in if the master
  password is forgotten.

## 3. Devices and order of work

The owner uses an Android phone (apps and Chrome), a Mac (Chrome, plus Safari or
Firefox) and an iPhone. Android ships first and must work end to end before
anything else is built.

| Phase | Scope | Notes |
|---|---|---|
| 1 | **Android, local vault**: setup, unlock, logins/cards/notes, search, Google import, autofill fill + save in apps and in Chrome on the phone | **Testing only.** Google stays the phone's everyday autofill service until Phase 2 runs, because until then the phone would be the only copy of every new password (owner's decision). The owner switches to Strongroom to test, then back. Don't delete anything from Google yet. |
| 2 | **Cloudflare sync**: Worker + storage, Android sync client, "sign in on a new device with the master password" | Gives the owner an off-phone copy. **Daily use starts here**: Strongroom becomes the phone's autofill service, and Google's copies can be deleted once sync is confirmed. |
| 3 | **Chrome extension on the Mac and Windows** (Manifest V3): fill + save on websites, sync | First TypeScript implementation of the vault format. Same extension on both. No desktop app: Chrome lets only extensions fill its pages. |
| 4 | **Firefox** (same WebExtension code base) | Release Firefox only runs Mozilla-signed add-ons. Use self-distributed ("unlisted") signing, which sends Mozilla the code but never any passwords. |
| Later | **iPhone app + Safari extension** | Blocked: the owner won't buy the Apple developer account yet ($99/year; free builds expire every 7 days). Keep the vault format and sync API platform-neutral so these can be added without changes. |

Each phase gets its own plan. This document covers all of them at design level.
Phase 1 is described in the most detail.

## 4. Goals, non-goals, anti-goals

**Goals**
- Nothing but ciphertext ever leaves a device. Cloudflare sees record IDs, sizes
  and timestamps, never names, sites, usernames or passwords.
- Filling a saved login takes no more effort than Google's manager: tap the field,
  tap the suggestion, touch the fingerprint sensor.
- The owner can always get their passwords back: local copy on every device, the
  server copy, and the recovery key for a forgotten master password.

**Non-goals for now** (each one is a deliberate cut)
- Adding a TOTP secret by pasting an `otpauth://` link, and HOTP
  (counter-based) codes. Offered with §15 and declined (owner,
  2026-11-15): secrets enter only by scan, and counter-based codes are
  skipped at import with a report.
- Passkeys, and the Android 14+ Credential Manager provider API
  (`CredentialProviderService`). Phase 1 uses the autofill framework only.
  Credential Manager is the likely next addition after Phase 4.
- Password generator, password history, sharing with other people,
  breach checking. *(My calls. The generator is small and the obvious first
  extra.)* CSV export came later, on the owner's request (§8); the password
  generator shipped in 2026-11 (suggesting a strong password on signup
  forms).
- Saving cards from forms. Cards are added by hand and only filled. *(My call.)*
- Real tap-to-pay, and cloning MIFARE, DESFire or 125 kHz cards. Android lets an app
  answer a reader only as an ISO-DEP (14443-4) device and never copy a hardware ID,
  and a payment needs issuer-provisioned keys that a typed-in card number does not
  have.
- Filling apps that block autofill by abusing the accessibility service (the
  Deputy technique). It's too easy to get wrong for passwords.
- Multiple users, or accounts for anyone but the owner.

**Anti-goals** (failure even if everything "works")
- Any path where a password, or the key that unlocks them, reaches Cloudflare or
  any other third party in readable form. One narrow, known exception: enrolling
  email recovery sends the Worker the emailed code and the sealed blob in the
  same `PUT /v1/account` request, so for that one request the Worker could in
  principle open the blob itself. *(Security review's point, acknowledged, not fixed.)*
  **Owner ruling, 2026-11-10:** accepted as-is for now — this is still the
  development phase and no real vault data exists in the extension yet. Revisit
  (the `mailto:`-draft alternative is the documented option) before this is used
  with a real vault or released to anyone else.
- The lock-free autofill device key is the full sign-in token, not a read-only
  one, so someone with brief access to this browser profile could take over the
  synced account (delete the email-recovery escrow, cancel a pending lost-access
  request, rotate the password/recovery key) — not just read the vault, which is
  the risk the design otherwise accepts. *(Security review's point, HIGH.)*
  **Owner ruling, 2026-11-10:** accepted as-is for now, same reasoning as above
  — development phase, no real vault data at stake yet. Revisit (the read-only
  device token, matching how the Android app already does it, is the documented
  option) before this is used with a real vault or released to anyone else.
- A password filled into the wrong app or a lookalike site.
- A TOTP secret or a verification code shown, filled or stored anywhere it
  shouldn't be (§15's guardrails).
- Losing the vault: a sync bug, a bad merge or a failed import that destroys
  entries.
- Home-made cryptography: our own cipher, our own KDF, or "clever" key handling
  outside the scheme in §6.
- Any telemetry or crash reporting. Same zero-telemetry rule as the rest of the repo.

## 5. Fixed constraints (from the repo and the owner)

- Lives in this monorepo: `apps/strongroom` (Expo SDK 54, RN 0.81.5, TS 5.9),
  Android-only like Deputy, so no `ios/` folder yet.
- Package `com.haroon.strongroom`, signed with the shared release key, released
  with `pnpm release strongroom` (add it to `tools/release/src/apps.ts`), and
  **installed only through the private Store**, never `adb install`.
- UI from `@apps-hub/ui` only. Add a `strongroom` brand to
  `packages/ui/src/tokens.ts` (provisional hue/accent until the launcher icon
  exists, as Deputy did), then `pnpm --filter @apps-hub/ui build:css`.
- Native code in an Expo local module, `apps/strongroom/modules/strongroom-vault`
  (Kotlin), behind a thin TS adapter, the same way as `deputy-agent`.
- **Kotlin owns the vault.** The autofill service runs with no React Native
  runtime, so crypto, storage, matching, autofill, import and sync all live in
  Kotlin. RN only renders screens. Kotlin hands JS only what a screen shows: list
  rows carry name, site/app and username, never passwords. A password crosses to
  JS only when the owner taps Show or edits the entry. Copy happens natively.
- `minSdk 33` (Android 13), matching Deputy. *(My call.)*
- Tests: Kotlin JVM unit tests (`:strongroom-vault:testDebugUnitTest`) for all
  vault logic; `node --test` for any TS logic. Add the Gradle gate to the
  "Verification Commands" in `AGENTS.md`.
- Dependencies must be free and open source with no tracking (§6 lists the
  expected ones). Use the `upgrading-dependencies` skill when adding them.
- Cloudflare: use the `cf` CLI (as `tools/store-api` does) on the **personal**
  account. Confirm the account with the owner before the first deploy.

## 6. Vault format and keys (the part both platforms must agree on byte for byte)

Android (Kotlin) implements this in Phase 1 and the extension (TypeScript) in
Phase 3. Both must pass the **same shared test-vector file**: fixed inputs and
expected outputs for every derivation, plus fixed sealed blobs (both wraps and
one record of each type) that must decrypt to known plaintexts. Main code never
takes a nonce from the caller. The fixed-nonce encryption that made those blobs
lives in test code only. *(Reviewer's point, adopted.)* Write the file in
Phase 1. Phase 3's TS tests read the same file.

**Primitives**
- KDF: **Argon2id**, starting params m = 64 MiB, t = 3, p = 1, 16-byte random salt.
  The params live in the vault header, so they can be raised later without a
  format change. Tune them so unlocking with the master password takes about 1–2 s
  on the phone.
- A device refuses KDF params below the floor (m = 32 MiB, t = 2, p = 1) or above
  the ceiling (m = 1 GiB, t = 16, p = 4) **before deriving anything**, and never accepts a header
  whose params are lower than the one it holds. Otherwise a tampered header, or
  the server in Phase 2, could make the password cheap to guess. *(Reviewer's
  point, adopted.)*
- Key splitting: **HKDF-SHA-256** with distinct `info` labels
  (`strongroom/v1/wrap`, `strongroom/v1/login`, …).
- Encryption: **AES-256-GCM** with a random 96-bit nonce per encryption. Both
  Android (`javax.crypto`) and browsers (WebCrypto) provide it natively, so the
  cipher needs no dependency.
- Libraries: Android uses BouncyCastle's lightweight Argon2 API
  (`org.bouncycastle:bcprov-jdk18on`, MIT). Use its classes directly; don't
  register it as a JCA provider. The extension uses `@noble/hashes` (MIT,
  audited) for Argon2id and HKDF, or WebCrypto where it can.

**Keys**
```
master password ──Argon2id(salt, params)──▶ masterKey
masterKey ──HKDF "wrap"──▶ wrapKey      ──AES-GCM──▶ passwordWrap(vaultKey)
masterKey ──HKDF "login"─▶ loginToken   (sync auth, Phase 2)

recovery key (20 random bytes, shown as 8 groups of 4 base32 chars)
recoveryKey ──HKDF "wrap"──▶ AES-GCM ──▶ recoveryWrap(vaultKey)     (no Argon2: it's 160 random bits)
recoveryKey ──HKDF "login"─▶ recoveryLoginToken

vaultKey = 32 random bytes, generated once. Changes only through a re-key (§10).
           Encrypts every record. Changing the master password re-wraps it and nothing else.
```

**Records.** One record per entry: `{ id: random UUID, ciphertext }`. The
ciphertext is AES-GCM under the vaultKey of a JSON entry (`type: login | card |
note | pass`, fields, `updatedAt`, …), with **AAD = record id + format version**, so
neither the server nor a bug can move one record's ciphertext onto another id.
Deletions are tombstones: the same record id, with a ciphertext that says
"deleted".

**Optional entry fields.** An entry may gain optional fields after Phase 1
(§15 adds a `totp` string on a login). Decoders read only the keys they know,
so an older build ignores a newer field and nothing breaks; a platform may
only *read or write* such a field after its shared test vector exists (the
vectors file grows with each addition).

**Header.** Format version, KDF params, salt, `passwordWrap`, `recoveryWrap`, and,
once sync is on, an optional `"accountKey": true` as the last field (§10). A header
without the flag reads and serialises exactly as in Phase 1. No secrets in readable form.

**On the phone**
- Storage: the platform SQLite (`android.database.sqlite`, no new dependency) in
  app-private storage. It holds the header plus records exactly as above, so the
  phone's database and the server hold the same bytes.
- **Match index** (owner's decision, so a locked vault can still show the matching
  login, as in the mockup): for each login, its name, websites, apps and username
  are also stored encrypted to an Android Keystore AES key that does **not** need
  the fingerprint. The key is created with `setUnlockedDeviceRequired(true)`, so
  it opens only while the phone itself is unlocked. *(Reviewer's point, adopted.)*
  While locked, the autofill service reads only this index, never passwords. The
  index holds no cards. Accepted cost: code running as the app can see the login
  names, which sites and apps the owner uses, and the usernames, but not the
  passwords. The index is rebuilt from the vault on every unlock, so it can't drift.
- `android:allowBackup="false"`: the vault leaves the phone only through our own sync.
- Phase 1 release builds don't hold the `INTERNET` permission. Debug builds keep
  it for the JS dev server, and Phase 2 adds it back for sync. *(Reviewer's point,
  adopted.)*
- Unlocked state: the vaultKey lives **in memory only**. Locking wipes it.
- Fingerprint: after the first master-password unlock, the vaultKey is also wrapped
  by an Android Keystore AES key created with `setUserAuthenticationRequired(true)`
  and `setInvalidatedByBiometricEnrollment(true)`, and unwrapped through
  `BiometricPrompt` (`androidx.biometric`, Apache-2.0). If a new fingerprint is
  enrolled, the master password is required again. Turning fingerprint on asks for
  the master password. *(Reviewer's point, adopted.)*
- Auto-lock 5 minutes after last use (setting: 1 / 5 / 15 min), on "Lock now",
  and on reboot. After a reboot the master password is required, not the fingerprint.
  *(My calls.)*
- The auto-lock clock is `elapsedRealtime`, which keeps counting in deep sleep.
  The check runs on every vault access (opening the app, each fill or save
  request, each call from a screen) and locks before serving anything. Only
  Strongroom's own screens and unlocks count as use, so autofill requests from
  other apps never keep the vault open. *(Reviewer's point, adopted.)*
- `FLAG_SECURE` on every window of the app, so the vault never appears in
  screenshots or the recents screen. Both activities (the app and the autofill
  unlock screen) also hide other apps' overlay windows (`setHideOverlayWindows`)
  and ignore taps on Fill and Yes buttons while something covers them
  (`filterTouchesWhenObscured`). *(Reviewer's point, adopted.)*

**Master password and recovery key rules**
- Master password: at least 12 characters, no composition rules. *(My call.)* It
  also can't be on a bundled list of the 10,000 most common passwords, a single
  repeated character, or a straight sequence such as `abcdefghijkl`: "That
  password is too common. Pick something only you would think of." *(Reviewer's
  point, adopted.)*
- Recovery key: shown once at setup, with "write it down or print it; anyone with
  it can open your vault". Setup can't finish until the owner types back one group
  of it, to prove it was saved. *(My call.)* Settings can generate a new recovery
  key, which replaces `recoveryWrap` and the old key stops working. Generating one
  asks for the master password. *(Reviewer's point, adopted.)*
- Forgot the master password: enter the recovery key, then set a new master password.

## 7. Android autofill (Phase 1)

An `AutofillService` in the `strongroom-vault` module. Setup ends by sending the
owner to the system setting
(`Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE`) to choose Strongroom.

**Fill**
- Parse the `AssistStructure` for username, password and card fields: autofill
  hints first, then input types, then (for browsers) HTML attributes from
  `ViewNode.getHtmlInfo()`.
- Identify the requester: apps by **package name + signing-certificate SHA-256**,
  web pages by `webDomain` (and `webScheme`) in browsers.
- Offer matching logins as **inline suggestions** above the keyboard (API 30+),
  with the dropdown as the fallback. If the vault is locked, the suggestions come
  from the match index (§6) and each one carries an authentication intent: it
  opens the unlock screen (fingerprint, or master password), then completes the fill.
- The unlock screen trusts only what Strongroom put in the authentication intent
  itself (mode, entry, requester and target fields, taken from the structure the
  service received). It never reads the `AssistStructure` or client state that
  Android attaches, because the requesting app can change those. Intents are
  immutable and unique per suggestion. Before returning a login it checks the
  match again on the decrypted entry, and it returns exactly one dataset.
  *(Reviewer's point, adopted.)*
- Card suggestions always carry the authentication intent, so every card fill asks
  for the fingerprint, even when the vault is unlocked. While locked there is one
  generic "Unlock to fill a card" item, because the match index holds no cards.
  *(Reviewer's point, adopted.)*
- Cards aren't tied to an app or site, so nothing checks who asks for one. Instead
  the unlock screen and the fingerprint prompt say who the fill is for, as the link
  prompt below does: "This fill is for **package** (on **domain**)." or the site's
  registrable domain, plus "This app was installed from a file, not from an app
  store." when it was. Every unlock screen shows it, logins too, because a locked
  vault can't tell a card from a login until it opens. *(Security review, adopted.)*
- Always add an **"Other logins"** item that opens a picker (after unlocking), for
  logins that don't match automatically. Picking one for an app or site it wasn't
  saved for offers **Fill once**, the default, which stores nothing, and a
  separate **Always use here**, which stores the link. The prompt names an app by
  its package name and says if it was installed from a file, or shows a site's
  registrable domain in bold. It never shows an app label or page title, which
  the requester chooses. If the login already holds the same package with a
  different certificate, Strongroom refuses: "This app has the same name as the
  saved one but a different signature. It may be fake. Strongroom won't fill it."
  *(Reviewer's point, adopted.)*

**Matching rules** (security-critical; unit-test every rule)
- Websites match on **registrable domain** (eTLD+1): `login.example.com` matches
  `example.com`, `example.com.evil.io` does not. The public suffix list is
  Mozilla's current `public_suffix_list.dat` (MPL-2.0), vendored into the module
  with its source URL and date. Our own code applies the standard algorithm
  (normal, wildcard and exception rules) and is tested against the list project's
  `test_psl.txt`. OkHttp's copy in React Native dates from 2021, so it isn't used.
  *(Reviewer's point, adopted.)*
- Matching fails closed. A host with no registrable domain (an IP address, a
  single-label name) matches only exactly the same host, port included, and its
  suggestions show the host, as do those for `.local` hosts. A page that doesn't
  report its scheme counts as http. *(Reviewer's point, adopted.)*
- A login saved from an **https** page fills only on https pages.
- Apps match only on **package name AND certificate digest** both equal to the
  saved ones, so a sideloaded lookalike with the same package name gets nothing.
  If the requester's certificate can't be read, or an imported one can't be
  decoded, there is no app identity and nothing matches. *(Reviewer's point,
  adopted.)*
- A `webDomain` counts only when the requesting app is a **known browser**
  (allowlist of package + certificate: Chrome, Firefox, and so on). In any other
  app, matching uses that app's own identity, even if it reports a web domain.
  Otherwise an app could load the real bank page in its own WebView and read the
  filled password. *(Reviewer's point, adopted.)*
- When such an app does report a web domain, a link or save made there is tied
  to the app **and** that registrable domain, and fills only when both match. So a
  login linked on one page of an app doesn't fill on another site the app shows,
  and a save there never updates another site's login. A link to an allowlisted
  browser itself is never stored: a Chrome screen with no web domain gets nothing.
  No setting trusts another browser in Phase 1, so the owner's Mi Browser gets
  app-scoped, domain-bound links only. *(Reviewer's point, adopted.)*
- In a browser, fill only when every target field reports the requester's web
  domain, so a cross-origin frame never receives the login. Check how Chrome
  reports frames on the device.
- No app-to-website guessing (Digital Asset Links) in Phase 1. The owner links an
  app to a website login once via "Other logins". *(My call.)*

**Save**
- Every fill response carries `SaveInfo` for the detected fields, so Android
  shows its "Save to Strongroom?" sheet after a sign-up or login.
- `onSaveRequest`: if a login exists for this app/site and username, update its
  password (Android shows "Update"). Otherwise create a new entry named after the
  app label or the site. While a login is being fixed (§16) the update keeps the
  old password too, and typing the old password again never replaces the new one.
- **Sign-up and change forms (2026-12-29).** `core/SignupBoxes.kt` says which password boxes of a form take a new
  password: the page's own `new-password`, else the box's words, Chrome's own guess and how many boxes there are. The
  extension has the same rules (`signup-rules.ts`), and both read `signup-cases.json`. A save takes the new password,
  never the current one. Two unmarked boxes that hold different passwords can't be told apart; the first is saved.
- A save without a username never replaces a login's password: it may be another account of that site. It becomes a login
  of its own, unless a login there has that password already. Only the current password typed on a change form can name
  the login to update.
- **"Use a strong password" is kept at the tap,** before it is filled (`SuggestActivity`, `core/SignUps.kt`). Android offers no
  save when a page holds only what was filled, so the site would have the only copy. It needs no unlock: a locked vault
  holds it like any save. The login says "Not finished yet" (its note starts with a fixed sentence, so every device shows
  it) until a save with the same password brings the username, or the owner adds one. One that is never finished stays
  until the owner deletes it.
- If the vault is locked at save time, use the match index to decide Save or
  Update straight away. Hold the new password encrypted to a Keystore key and
  write it into the vault at the next unlock. Never drop it, and never keep it in
  plaintext. If it can't be sealed, the save request fails with a message rather
  than looking saved. Pending saves that can't be opened at unlock are reported:
  "N saved passwords couldn't be recovered." *(Reviewer's point, adopted.)*

**Save and suggest in Chrome (2026-12-29).** The page script (`apps/strongroom-extension/src/content.ts`) decides on its own what a form
is, because a page tells it nothing.
- Two questions are kept apart: does this box hold a password, and may it hold a username? A username is shown in lists and kept
  in plain sight, so in doubt the second answer is no. A box that was a password stays out until the page itself empties and
  renames it. No username may equal a password typed on the page; the worker checks that again before it holds a sign-in, and the phone
  before it writes one.
- A suggested password waits to be saved before it is filled. Sign-ins wait in a short list, one per tab and site, eight at most; one that holds a
  suggested password may be its only copy, so only its time, Lock now or the owner drops it. Saving a sign-in drops the
  older ones of the same username and site, and those of that tab that have no username. One whose tab is closed is offered from any tab.
- One worker and one session memory serve normal and private windows (`incognito` is `spanning`), so each waiting sign-in is marked with the
  kind it came from. A private one is offered in its own tab only and dropped when that tab closes, a suggested password too: the card says
  to save it before that. It never merges with one from a normal window.
- Only the owner's own edits count as typed: each input event must follow its beforeinput in that box and match it, and start from an empty box
  or from their own text. Script can fire trusted input events (`execCommand`), so the event alone proves nothing. Chrome's autofill counts by
  the `:autofill` mark, which any script write takes away.
- A press that only shows the password is no sign-in, and neither is the next press on that button. On a button drawn anew, a press is skipped
  only when its text or label says show or hide and nothing else (English) and the password turned back into dots in the same box, where it still
  counts as typed when it is sent. Any other press counts, because a missed sign-in is worse than an extra offer.
- The menu opens only when the owner presses the box or reaches it with Tab. It is a popover in the top layer with every
  style of its host pinned as `!important`, so the page's styles don't reach it; what can still lie over it is looked for in every frame. A click
  counts only on a row that is readable in the window and was uncovered and unmoved for the last half second, with no gap between the looks. Its words are drawn by the
  style sheet, because `window.find()` tells the page what a closed shadow tree says, and it never shows a code. The page can measure it, so its width never depends on the names in it, and reached with Tab its height is always the same too.
- A sign-in waits 30 minutes in session memory, also through the automatic lock (the owner's choice of 2026-12-29); Lock now and
  closing the browser forget it. While locked, the popup says nothing about what is saved for the site.
- After an automatic lock, and only then, the owner's click on Save in the popup adds a new login with the key this computer keeps
  for fills (also the owner's choice of 2026-12-29). The key is opened for that write and wiped. It never changes a login: when one
  for this sign-in is there or can't be ruled out, the answer is that Strongroom is locked, as for any other reason. The lock leaves
  a one-way mark of the key in session memory, so a kept key of another vault writes nothing. The fingerprint is asked where it is on.
- Frames and closed shadow trees are left out.

**Strongroom's own screens** are never autofill targets. The app's screens and
the unlock screen exclude themselves from autofill, the service ignores requests
from Strongroom's own package, and password fields turn off autocorrect and
suggestions. Otherwise Google, or Strongroom itself, would offer to save the
master password, and the keyboard could learn it. *(Reviewer's point, adopted.)*

**Chrome on Android** passes web forms to third-party autofill services only when
the owner switches on Chrome's setting to use another autofill service (Chrome
131 and later; check the exact label on the phone). Setup shows that step.
Firefox for Android uses the autofill framework without any setting.

**Accessibility**: every Strongroom window, the unlock screen included, is marked
sensitive to accessibility services on its root view
(`View.setAccessibilityDataSensitive`, API 34+), so an accessibility app, such as
the owner's own Deputy, can't read a password and pass it to its cloud model.
`importantForAccessibility` alone isn't enough, because services that ask for
not-important views still see them. It stays only as the API 33 fallback on a
shown password. *(Reviewer's point, adopted.)*

**Clipboard (fallback only)**: copy marks the clip sensitive
(`ClipDescription.EXTRA_IS_SENSITIVE`) with a random token in its extras, stores
the token and time, and clears it after 30 s: a timer while the process lives and
a `JobScheduler` job that survives Android killing it. Since Android 10 an app in
the background can't read the clipboard but may still clear it, so the 30 s clear
can only check that the clip is still Strongroom's while Strongroom has focus;
from the background it clears without looking, which can wipe something the owner
copied after the secret (accepted: better than a password left behind). The job only
has a minimum delay, so Doze or the app standby bucket can run it minutes later and
widen that window well past 30 s. When
Strongroom's window next gains focus, it clears an overdue clip that still carries
its token and nothing else, for the case where the job was killed too (HyperOS
can cancel a swiped app's jobs). *(Security review, adopted.)* Check on the
device that the job clears after a swipe from recents, and whether the phone's
keyboard keeps the clip in its own clipboard history despite the flag.

## 8. Google import (Phase 1)

- The owner exports from Google Password Manager (Settings, then Export passwords)
  and picks the file with the system file picker.
- Expected CSV columns: `name,url,username,password,note`. Android-app entries
  have URLs like `android://<base64 cert hash>@<package.name>/`. Map those to app
  links with no web domain (package + cert digest) and web URLs to website
  matching. A hash that doesn't decode gives no app link; the login is still
  imported, unlinked. **Check both
  formats against a real export before writing the parser.** For the test
  fixture, write a small redaction script that the owner runs on their own Mac.
  It replaces usernames and passwords but keeps the structure, so the builder
  never sees real credentials.
- RFC 4180 CSV: quoted fields, commas, quotes and newlines inside fields.
- Merge exact duplicates (same site/app, username and password). Keep entries
  that share a site and username but differ in password as separate entries,
  flagged for review. Show "N logins found, M duplicates merged" before
  committing.
- Import is all-or-nothing in one database transaction.
- After import, tell the owner to delete the exported file, because it's
  plaintext. The app can't delete a file it didn't create, so it says this
  plainly instead.

**Added 2026-11-06, on the owner's request (Android app only, not the extension):**

- **Export all** (master password first) writes a plaintext CSV through the system
  save dialog. Google's five columns come first, one row per site or app link, then
  `type,holder,number,exp_month,exp_year,cvc,app_domain` for cards, notes and an app
  link's web domain. The phone's import reads them all back; a login with several
  links comes back as one login per link, as with Google's own export. The
  extension's import skips card and note rows. Cells aren't escaped for
  spreadsheets, because escaping would change passwords that start with `=`.
- **Imported files** lists each import, newest first. An import is the set of entries
  sharing the one stamp `putMany` gave them. An edit restamps an entry, so deleting an
  import removes only the entries still exactly as imported. Its tombstones carry the
  import's stamp, so an edit on another device that isn't pulled yet still wins the
  sync. File names live only in
  this phone's prefs (stamp → name, count). Imports made before this log existed are
  found by their shared stamp and labelled by date.
- **Delete all passwords** (master password first) syncs first when sync is on (best
  effort), then tombstones every entry, so the deletes reach the other devices too.

## 9. App screens (Phase 1)

Built from `@apps-hub/ui`. Rough layout in the mockups.

- **Setup**: create master password → recovery key (type one group back) →
  turn on fingerprint → choose Strongroom as the autofill service → Chrome
  setting → optional Google import.
- **Unlock**: fingerprint, or master password; "Forgot master password" → recovery key.
  When Android dropped the fingerprint key (a fingerprint was added), it says so
  every time until fingerprint is on again, or the owner chooses Leave it off in
  Settings. "Unlock and turn on fingerprint" needs the master password; the key's
  settings (§6) are unchanged. Turning it on trusts every finger the phone knows, so
  it also says to remove a fingerprint the owner didn't add first. The autofill
  unlock screen says that it is off too.
  After unlocking, a notice reports any pending saves that couldn't be recovered (§7).
- **Vault**: search across everything; Logins / Cards / Notes / Passes tabs; rows show
  name, site/app and username. Footer shows sync state from Phase 2 on.
- **Entry**: view with Show / Copy; edit; delete (with confirmation). Logins show
  their linked websites and apps.
- **Add**: login, card, note or pass.
- **Import from Google.**
- **Settings**: auto-lock time, fingerprint on/off, change master password, new
  recovery key, email recovery (2026-11-11, below), lock now. Turning fingerprint on and generating a new recovery key
  both ask for the master password (§6). Sync account and status come in Phase 2.

Copy follows the repo rules: sentence case, active voice, errors say what
happened and how to fix it. Password and recovery-key fields are hidden while
typed and turn off autocorrect and autocomplete (§7, own screens).

## 10. Sync (Phase 2)

**Server**: a new Worker, `tools/vault-api` (pattern of `tools/store-api`:
`cf` CLI, `cloudflare.config.ts`, secrets in a git-ignored `.dev.vars`), with
**D1** for storage. *(My call. Small tables, transactions, nothing to manage.)*

- `account` row: header (§6) plus `SHA-256(loginToken)`, `SHA-256(recoveryLoginToken)`
  and `SHA-256(readToken)`.
- `records` table: `id`, `rev` (server-assigned, increasing), `ciphertext`, `updated_at`.
- `GET /v1/prelogin` returns KDF params + salt (public, so a new device can derive
  keys). The device checks them against §6's floor and ceiling before deriving,
  so the server can't turn the login token into a cheap password check.
  *(Reviewer's point, adopted.)*
- Every other call except the email-recovery routes below takes
  `Authorization: Bearer <loginToken | recoveryLoginToken>`. The Worker hashes
  it and compares in constant time, the same way as the store-api `safeEqual`.
  No sessions.
- Email recovery (security hardening, below) adds two D1 tables — `escrow`
  (one row: the enrolled email and the sealed recovery+account-key blob) and
  `lost_request` (since migration 0004, up to 5 unconfirmed rows side by side,
  each with its own claim and confirm hashes; an unconfirmed row and its link
  live 24 hours, nothing replaces a living row, and `lost_source` allows one
  anonymous request an hour per hashed `CF-Connecting-IP`; a confirmed row
  carries the 24-hour `release_at`) — and `PUT /v1/account` can carry an `escrow` field that
  rotates the recovery key and sends the owner a mail with the confirmation
  code. `POST /v1/lost/request`, `POST /v1/lost/release`, and the mailed links'
  `GET` (renders a form, no state change) and `POST` confirm/cancel routes take
  no bearer token. `POST /v1/lost/request` is open to anyone (it only mails the
  owner a link that says to ignore it if they did not ask, and the Worker answers ok
  whether or not it did, except a 429 when that network asked in the last hour or 5
  requests are already waiting); `/v1/lost/release`
  returns the sealed blob only to the holder of the claim, and only after the
  24-hour wait; the mailed links work only with their one-time token. *(Corrected
  2026-11-11: this used to say the routes were reachable only by someone who holds
  the blob or the link, which is not true of `request`. A stranger can re-claim an
  unconfirmed request every hour, which is why the phone keeps and resends one claim.)*
- `readToken` (HKDF `strongroom/v1/read` from the masterKey) can only call
  `GET /v1/records`. It is the token the phone keeps for background downloads.
  *(Reviewer's point, adopted.)*
- `GET /v1/records?since=<rev>` returns changes. `POST /v1/records` takes a
  batch of upserts in one transaction and returns their new revs. Each upsert
  carries the rev it was based on. A stale one is rejected (409), and the client
  pulls, merges and retries, so two devices never silently overwrite each other.
- `PUT /v1/account` is for a master-password change or a new recovery key:
  new header + new token hashes, applied atomically.
- **Account creation** needs a one-time `SETUP_TOKEN` secret (set at deploy, typed
  once on the phone) and works only while no account exists, so nobody who finds
  the Worker URL can claim it first. It works **once, ever**: creating the account
  writes a "created" marker that nothing deletes, so removing the account row
  doesn't reopen setup. *(Reviewer's point, adopted.)*
- **Deploys** run in GitHub Actions (`.github/workflows/deploy-vault.yml`): on a push
  to `main` that changes `tools/vault-api` or `packages/strongroom-core`, or by hand
  with "Run workflow" (needed after a `[skip ci]` merge). The job tests, applies every
  new D1 migration, deploys, then checks `/v1/prelogin` answers. Its secrets are listed
  at the top of that file.
- Count failed auth globally and back off exponentially. No hard lockout, which
  anyone could use to lock the owner out. The mechanism (Workers rate-limiting
  binding or a counter in D1) is the builder's choice. *(Reviewer's point, adopted.)*
- The Worker URL is built into the app (and later the extension). Single owner.

**Client merge**: pull since the last rev, then push local changes. Conflicts
are per entry: the later `updatedAt` (inside the ciphertext) wins, and tombstones
win over older edits. A record the client can't decrypt is **kept as is, never
deleted**, and reported. A readable local record always beats a remote one the
client can't decrypt: the remote blob is quarantined and reported, and the client
never uploads over a server record it couldn't decrypt. A new header from the
server (a password changed on another device) is adopted only after the owner's
new password unwraps it to the vaultKey this device already holds, and never with
lower KDF params. *(Reviewer's point, adopted.)*

Sync runs on unlock, after every change, and on a periodic background job. The
phone keeps the read-only `readToken` encrypted to its own Keystore key, which
needs no fingerprint and, unlike the match-index key, has no unlocked-device
requirement. So a background sync can **download** while the vault, or the phone,
is locked. Merging and uploading wait for the next unlock.

**Re-key** (after a suspected compromise): a new vaultKey, every record
re-encrypted, new wraps, then a full upload. *(Reviewer's point, adopted.)* **Not
built in Phase 2**: it is deferred to a later task (Task 9).

**New device**: enter the master password → prelogin → derive keys → download header and records → unlock.

**Account key** (decided 2026-11-05, the owner delegated the call): a second
secret beside the master password, so a D1 leak can't be guessed offline and a
phished master password alone opens nothing. It is 20 random bytes, shown and typed
like the recovery key (8 groups of 4 base32 characters, the same encoder), made
when sync is turned on and typed once on each new device. It is mixed in right
after Argon2id and **before** the HKDF split, so the wrap key and both tokens need
both secrets. Mixing it into the wrap alone would leave `SHA-256(loginToken)` on the
server as a second offline guessing check.
```
mixed = HKDF-SHA-256(ikm = Argon2id output, salt = accountKey, info = "strongroom/v1/account", 32)
mixed ──HKDF "wrap" | "login" | "read"──▶ wrapKey, loginToken, readToken
```
- The recovery key path is unchanged: it is 160 random bits already.
- **Header flag, not a version bump**: a header that needs the key carries
  `"accountKey": true` (§6). Strongroom 0.1.1 can't read a flagged header and fails
  closed as "wrong password". Turning sync on re-wraps `passwordWrap` under a new
  salt with the same KDF params; the vaultKey and the records don't change.
- A device mixes the key in only for a local header that carries the flag. What
  stops a server that strips the flag is that sign-in, recovery through the server
  and header adoption all refuse a server header without it, on both clients.
- Forgetting the master password on a device with a flagged vault: the local reset
  takes the recovery key **and** the account key. The phone uses its Keystore copy;
  if that is gone, the owner types the written-down key (twice, since nothing can
  check it), and the phone keeps it again.
- Where it is kept: the phone in the Android Keystore (same key class as the match
  index, `setUnlockedDeviceRequired(true)`); the extension in `chrome.storage.local`
  (trusted contexts only) beside the header. It is shown again only after the
  master password is re-entered.
- Test vectors: the `accountKey` section of the shared vector file, computed by
  `apps/strongroom/tools/vectors/account_key_vectors.py` (argon2-cffi and its own
  HKDF), not by either client.

**Email recovery on the phone** (2026-11-11; the extension has had it since 2026-11-10;
design `docs/superpowers/specs/2026-11-11-strongroom-mobile-email-recovery-design.md`,
plan beside it). The Worker is unchanged. Owner decisions: a pending request shows in
the app only (no system notification; the Worker already mails the cancel link), and
the "I lost both" entry point is the Unlock screen's reset page, "I also lost my
recovery key".
- **Crypto**: `core/Escrow.kt` is the Kotlin port of `escrow.ts` (same label
  `strongroom/v1/escrow`, 20-byte recovery key then 20-byte account key, 12-byte
  nonce), checked against an independently computed `escrow` section of
  `vault-vectors.json` (`apps/strongroom/tools/vectors/escrow_vectors.py`). The code
  is the recovery-key text format (160 bits).
- **Turning it on** (Settings, needs sync on): the owner reads a disclosure (whoever
  controls that inbox can start a recovery; 24-hour wait they can cancel; keep the
  email, its code is needed for the last step), then master password. The phone
  rotates the recovery key **locally first** (through the same `prepare` bookkeeping
  as New recovery key), then sends one `PUT /v1/account` with the escrow. A definite
  refusal (4xx or the Worker's 502 mail failure) puts the old header back and the old
  key stays valid. An unclear failure (offline, 5xx) keeps the new key and finishes at
  the next sync (a lost reply is recognised by pulling the server header). The new key
  is shown whatever happens, and a persisted `keyUnseen` flag raises a warning if the
  app died before the owner saw it. Confirming types the emailed code. Until then the phone keeps only a SHA-256 hash of
  the code (never the sealed blob, so local storage plus the inbox cannot open the vault
  without the server's wait); the hash is deleted on confirm.
- **New recovery key turns email recovery off** (the Worker deletes the escrow when
  the recovery hash changes without a new one); that screen says so first.
- **Lost both**: Request (the Worker mails a link) -> owner opens the link -> 24 hours
  -> the phone fetches the sealed blob -> the owner types the code from the first
  email and a new master password -> the existing `SyncSession.recover`. The claim is
  minted once, saved before the call and resent on retries (a new claim after a lost
  reply would orphan the first email's link and block recovery for 8 days). It works
  with sync off, a locked vault or a fresh phone (entry points: the Unlock screen's
  reset page, and the recovery step of the sync sign-in a fresh phone reaches from
  setup). After a successful recovery the
  request is cancelled on the server; a normal password unlock clears a stored claim.
  The recovery key and escrow are not rotated by a recovery.
- **Refusals in plain words**: a failed mail (the Worker's 502) and a vault that moved
  on another device (409) put the old key back and say so; for the 409 the Worker has
  already mailed a code that opens nothing, and the message tells the owner to ignore it.
- **Warnings**: the vault screen shows a warning with Cancel only for a **confirmed**
  request (an unconfirmed one can be created by anyone and cannot progress without the
  owner's inbox). A status check never blocks or fails unlock, the vault or Settings.
- **Known limits (owner-accepted or open)**: the Worker mails the code before it
  writes, so an enrolment refused with 409 leaves a mailed code that matches nothing;
  the Worker sees the code and blob together at enrolment (the 2026-11-10 ruling
  above applies here too); the Worker's global failed-auth backoff does not limit
  parallel guessing; a real mail test needs the Worker deployed with a real
  `PUBLIC_URL` and a confirmed `MAIL_FROM`.

**As built in Phase 2** (decisions the plan left open; rulings in the Phase 2 ledger):
- Account update: `ifRev` (the last header revision this device took) is required,
  so a stale update gets 409 instead of overwriting. `recoveryHash` is optional and
  the Worker keeps the stored one when it is left out. On the phone a 409 means
  "sign in again", and a password or recovery-key change made there doesn't reach
  the other devices.
- Turning sync on asks for the setup code, the master password and the recovery
  key, and checks that the recovery key opens this vault. The account key is in the
  Keystore before the flagged header is written. If the server refuses the setup
  outright (wrong setup code, a bad request, an account that isn't this phone's),
  the old header and mode come back; only an unclear failure (offline, a server
  error, a lost reply) leaves setup pending, and a retry shows the same key.
- A local header change (new master password, new recovery key, local reset) is
  written only after its sync bookkeeping: the new tokens are kept apart from the
  ones the server knows, and a pending mark names the new header. The tokens swap
  only after the server took the update. A mark whose header never got written is
  dropped.
- A remote header (password changed elsewhere) is adopted at the next password
  unlock or sign-in, where the password is at hand; background sync only notes it.
- Merge details: an entry over the size limit (90,000 base64 characters) is left
  out of every push, stays local and is reported, and never blocks the others. A
  local entry that doesn't decrypt is kept, never overwritten or pushed, and
  reported. A pull adopts a remote entry only if the local one is unchanged since
  the merge looked at it; otherwise the local edit stays for the next sync and the
  last-seen revision is held back so that entry comes again.
- Pages: both clients ask for 100 records per pull (the Worker allows up to 500).
- Failed sign-ins: one counter in D1. After 5 failures each refused request waits
  2, 4, 8 and 16 s, then 20 s at most, which stays under both clients' 30 s
  timeouts. A good token resets it and is never delayed.
- The phone's background job runs every 15 minutes, without a network constraint
  and not kept across reboots (either would need a new permission); app start
  schedules it again. It downloads with the read token into a staging table
  and never touches the vault; the next unlock merges the staged rows through the
  normal merge, even offline.
- The phone keeps the login token under the Keystore key that opens only while the
  phone is unlocked, so a fingerprint unlock can still upload edits. *(Provisional,
  for Task 8's security review.)*
- The extension's recovery sign-in also sends an account update, held as pending
  (sync waits while it is pending, and a refused token never drops it) until the
  server takes it.

**Accepted limits** (single owner, own account): the server could withhold or
roll back records, or delete them. It can't read or forge them. Every device's
local copy is the defence against loss. One more, on the phone: if a master-password
or recovery-key change is cut short (its write fails, or the app stops) while an
earlier change still waits to go up, sync can drop both, quietly. That phone keeps its
new password or recovery key while the server and the other devices keep the old
ones. Making a new recovery key on that phone ends the difference: it sends the whole
header with tokens and a recovery hash to match. A new master password does too,
unless what was dropped included a new recovery key.

## 11. Browser extensions (Phases 3–4), design level only

**As built (2026-11-04), Chrome only, before sync:** `apps/strongroom-extension` keeps
its own local vault (same format as §6, `packages/strongroom-core` passes the shared
vectors). The Android vault has no export and the release app has no network access, so
the two vaults are separate until sync exists; joining them later means re-sealing one
vault's entries under the other's key. Cut for now: cards and notes in the UI, change
master password, clipboard auto-clear and adjustable auto-lock (fixed 5
minutes). The common-password check came with sync: the same ten entries as the phone,
with a test that keeps the two lists equal. Details and next steps: `docs/handoffs/strongroom-extension.md`.

**Security hardening (2026-11-08 plan, `docs/handoffs/strongroom-extension-security.md`):**
Export for Chrome, lock-free autofill and background sync (a key sealed under a
non-extractable WebCrypto key survives auto-lock and a browser restart; only the
manual Lock button clears it), a sealed account key, and opt-in email recovery
(rotates the recovery key, escrows it with the vault server under an emailed code,
24-hour owner-cancellable wait). The phone has the same feature since 2026-11-11 (§10, "Email recovery on the phone"). Fingerprint is designed but not built, pending the
owner's hardware spike.

**With sync (Phase 2):** the phone creates the account; the extension signs in with
the master password and the account key (§10). If the extension already holds the
account's vault (an earlier sign-in), the sign-in merges and keeps its local edits.
An empty vault is replaced by the account's. A different vault with entries is
replaced only after the extension shows the count and the owner confirms, and only
after every step succeeded; one vault is never re-sealed into the other.

- One WebExtension code base (Manifest V3) for Chrome, then Firefox. TS vault
  logic in a new pure package, `packages/strongroom-core`, Hermes-safe like
  `open-tunnel-core`, so a future iPhone app can reuse it. It passes the shared
  test vectors.
- Content script detects login forms and shows a fill suggestion. On submit it
  offers save/update. Matching follows the same rules as §7.
- The vault key, and with sync the login token, are held only in
  `chrome.storage.session` (memory) while unlocked; locking the popup clears
  both. Since the 2026-11-08 security plan, a second copy of the vault key is
  also sealed under a non-extractable WebCrypto key in `chrome.storage.local`/
  IndexedDB, so autofill and background sync keep working through auto-lock
  and a browser restart; only the Lock button clears that sealed copy too. The
  encrypted vault is cached in `chrome.storage.local`. Same auto-lock times for
  the popup itself.
- Chrome on the Mac and on Windows: the same extension, loaded unpacked in
  developer mode. *(Fine for one owner; no Web Store listing.)* Check on the
  Windows machine whether Chrome warns about or disables developer-mode
  extensions there. If it does, publish the extension as an unlisted Chrome Web
  Store item (one-time developer fee; Google sees the code, never passwords).
- A desktop app (filling ordinary Windows or Mac programs, Windows Hello unlock)
  is out of scope. It would sit beside the extension, not replace it.
- Each extension phase gets its own detailed design before planning.

## 12. Security review gates

This is a password manager written from scratch, so the plan includes, as tasks:
1. A threat-model review of §6, §7 and §10 by the `security-engineer` agent
   **before** Phase 1 code is written. Feed its findings back into this document.
   Done on 2026-10-30: 17 findings (none critical, 5 high). The accepted ones are
   folded into §6–§10 and the Phase 1 plan, marked as the reviewer's points. The
   account-key question in §10 is the owner's to decide.
2. A review of the finished crypto, storage and matching code before Phase 1 is
   called done, and again for the Worker before Phase 2 is called done.
3. On-disk check: after saving a known password and username, neither may
   appear in readable form anywhere in the app's data directory, including the
   match index and any pending save.
4. A review of the §15 additions (TOTP field and code generation, the QR scan
   screen, the Google Authenticator import, the SMS receiver and delayed
   fill) before the feature is called done. The on-disk check extends to the
   TOTP secret, and the SMS receiver must show no message text or extracted
   code is ever persisted.

## 13. Phase 1 done means

Checked on the owner's phone, installed through the Store, with Strongroom
switched on as the autofill service only for the test (§3):
- Fill: saved login fills in an app and on a site in Chrome; a locked vault shows
  the matching username, then asks for the fingerprint; after a reboot it asks
  for the master password. A card fill asks for the fingerprint even when
  unlocked. "Other logins" fills once by default and stores a link only on
  "Always use here".
- Save: signing up in an app and on a site offers "Save"; changing a password
  offers "Update"; a save while locked is stored after unlock.
- Matching: a lookalike domain, a different-signature app and a non-browser
  app's WebView showing a saved site all get no suggestion, and a
  different-signature app can't be linked. The last three need fixture apps, so
  the JVM matching tests check them instead of the phone.
- Own screens: with Google as the autofill service, nothing offers to save the
  master password during setup or Add, and Deputy's view of Strongroom's
  screens is empty.
- The release APK holds no `INTERNET` permission.
- Import: a real Google export imports with the right counts; app entries fill
  in their apps.
- Recovery: a forgotten master password is reset with the recovery key, and the
  vault stays intact.
- JVM tests cover the vectors, wrong password, tampered ciphertext, CSV edge
  cases, every matching rule, and local add/edit/delete. `pnpm test` and
  `pnpm typecheck` pass.
- The on-disk plaintext check passes.

## 14. Left to the builder

Module and file layout inside `apps/strongroom`, screen components, the exact
SQLite schema, JSON field names inside an entry, Argon2 params after measuring
(within §6's bounds), the test-vector file location, the rate-limit mechanism,
the launcher icon and brand colours.

## 15. Authenticator codes and SMS code fill (2026-11-15)

The owner reversed the §4 cut on 2026-11-15 and set the scope: TOTP codes
stored on logins and autofilled, adding a secret by scanning its QR,
importing Google Authenticator's export, and filling verification codes that
arrive by SMS. Work happens on the `strongroom-otp` branch (fresh worktree
off `main`).

### 15.1 TOTP in the vault

- A login entry gains an optional `totp` field: a string holding the whole
  `otpauth://` URI the QR encodes, e.g.
  `otpauth://totp/Example:alice@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example&algorithm=SHA1&digits=6&period=30`.
  Storing the URI whole keeps re-export trivial and matches every
  authenticator QR. The field rides inside the record ciphertext, so sync,
  export, email recovery and re-key need no change.
- Parsing is strict and happens when a code is added or edited: scheme
  `otpauth`, type `totp`, base32 secret (RFC 4648, padding optional, decoded
  length at least 80 bits and at most 512 bits), algorithm `SHA1|SHA256|SHA512`
  (default `SHA1`), `digits` 6 or 8 (default 6), `period` 15–120 s (default
  30). Unknown parameters are ignored. A URI that fails is refused with a
  message naming the problem; nothing partial is stored.
- Older readers are unaffected: `EntryJson` decodes only the keys it knows,
  so the extension and pre-OTP builds ignore the field until they adopt it
  (§6, "Optional entry fields"). The shared vectors grow first: one
  login-with-totp record in `vault-vectors.json`, the RFC 6238 appendix-B
  vectors for SHA-1/SHA-256/SHA-512 (8 digits), and 6-digit vectors
  recomputed with an independent implementation (`hmac` in python3, the
  argon2-cffi precedent) for the default and edge periods.
- Code generation is own Kotlin (`Otp.kt` in `core/`): HMAC-SHA-1/256/512
  through `javax.crypto.Mac`, RFC 4226 dynamic truncation, `T =
  floor(unixSeconds / period)`. No new crypto dependency. The code crosses to
  the JS entry screen only when the owner opens that entry (same rule as a
  shown password) and renders in the native secret-field pattern (P3), so
  augmented autofill, capture and screenshots see nothing but the owner's
  screen.
- The match index (§6) gains nothing: a TOTP secret is vault content and
  stays sealed until unlock.

### 15.2 Filling a TOTP code

- `FormDetector` gains an otp field role, ranked like the password signals
  (Task 8): autofill hint `smsOTPCode` (and any hint ending in `otp`) first,
  then web `autocomplete="one-time-code"` from `HtmlInfo`, then the bounded
  keyword heuristic — hint/label text names a code (code, otp, verification,
  2FA, confirmation; English and Roman-Urdu), numeric input type, 4–8 digits,
  `maxlength` 4–8. A card CVC field and a password field are never otp
  fields. JVM tests cover the rank order and every exclusion.
- When the vault is unlocked and a matching login holds a code, the fill
  response offers one dataset per matching login: the current code fills the
  otp field(s), the inline strip shows `123456 · entry name`. "Matching"
  follows §7's rules exactly (registrable domain, or package + certificate;
  no match, no suggestion — fail closed). No `SaveInfo` for otp fields: a
  code is never saved from a form.
- While the vault is locked, no code dataset is offered (owner's decision,
  2026-11-15): nothing about the secret or the code leaves the vault before
  unlock. The locked path still offers the matching username from the index,
  and the fingerprint unlock at the password step normally covers the otp
  step that follows.

### 15.3 SMS codes

The owner chose reading codes from text messages over the documented
Play-services path (`SmsCodeAutofillClient`: no SMS permission, but a
proprietary dependency and Google reading the SMS) and over a notification
listener. Reliability without either dependency won (owner, 2026-11-15).
Guardrails:

- The `RECEIVE_SMS` permission is requested only from a Settings toggle
  ("Fill codes from text messages"), never at setup. The toggle states the
  reason in place: Strongroom reads incoming text messages only to find
  verification codes, and keeps nothing. MMS is never read; the inbox is
  never read (no `READ_SMS`) — only the incoming-message broadcast
  (`SMS_RECEIVED`) is handled.
- A manifest receiver on `SMS_RECEIVED` extracts code candidates with a
  conservative bounded regex (4–8 digits or alphanumerics near
  code/otp/pin/verification keywords, English and Roman-Urdu fixtures — the
  Notebox pattern) and keeps at most the last few `{code, sender, receivedAt}`
  in volatile memory for 2 minutes. Message bodies are never written to
  disk, never logged, never sent anywhere; the extracted code is the only
  thing kept. None of this touches the vault, so it works while the vault is
  locked — a code is not vault content, and the notification shade already
  shows it (my call; the "nothing while locked" decision is about secrets).
- Fill: on a detected otp field the response offers the freshest cached code
  (`Fill 123456 · SMS`) alongside any TOTP datasets. For a code that arrives
  after the request — the common case, the field focused before the SMS
  lands — the response uses the API 33 delayed fill
  (`FillResponse.FLAG_DELAY_FILL` + `FillRequest.getDelayedFillIntentSender()`)
  and the receiver completes the fill when the code arrives. If delayed fill
  proves unreliable on the emulator or the phone, the fallback is the
  2-minute cache plus a refocus. Exact behaviour is verified on the emulator
  (API 35/36) before the phone.
- An app that retrieves its own code through the SMS Retriever API doesn't
  need us, and without Play services we can't ask Google's
  `hasOngoingSmsRequest` — so the suggestion may appear needlessly there.
  The owner taps it or not. *(Accepted cost.)*
- HyperOS, to verify on the phone: the receiver surviving a reboot
  (Autostart), battery restrictions, and what Play Protect says at Store
  install of an SMS-permission vault app (the Store's ~17 s answer window).
- The §12 on-disk check proves no SMS content is persisted: the receiver
  writes nothing by design, and the code review asserts it.

### 15.4 Adding a secret

- **Scan a QR** (Add or Edit on a login): a native scan screen reads the
  site's QR, parses the URI (15.1), shows the parsed issuer, account,
  algorithm, digits and period, and stores it on save. The `CAMERA`
  permission is requested at scan time only. The scan screen is
  `FLAG_SECURE`: the QR on the other screen is a secret, and a screenshot of
  ours would carry it. Library: zxing core + zxing-android-embedded
  (Apache-2.0) — the feature's only new dependency.
- **Scan from a picture** (next to Scan a QR on Add or Edit, and in the
  Authenticator import; owner's decision 2026-12-02): for setting up two-step
  sign-in on the same phone, where the camera can't see its own screen. A
  picture the owner picks counts as a scan, not as typing or pasting, so the
  no-typing rule below still holds. The picture comes through the system photo
  picker (`PickVisualMedia`, which is `ACTION_PICK_IMAGES` on Android 13+), so
  Strongroom asks for no storage or media permission and can read only the one
  picture picked. The scan screen reads it in memory with the zxing already
  shipped, within fixed bounds (`core/PictureScan.kt`: at most 20 MB read,
  downsampled by a power of two to at most 2560 px a side and 4 MP, a header
  over 200 MP refused), also tries the inverted picture for a dark-mode page,
  and zeroes the bytes and pixels when done. The picture, its address and what
  its QR codes say are never stored, cached or logged. No QR, two or more
  authenticator QRs, a QR of the wrong kind, an unreadable or too large picture
  each get a plain message; one authenticator QR beside other QRs is used.
  Then the same parsed preview and the same save path as the camera scan
  follow, and the screen stays `FLAG_SECURE`. The screenshot stays in the
  owner's gallery and holds the secret, so after the save the entry shows
  "Delete the screenshot from your gallery; it holds the code's secret." (the
  import shows the same for its export screenshots).
- **Import Google Authenticator** (Settings, next to the password import):
  Authenticator's Export accounts shows batch QRs
  (`otpauth-migration://offline?data=…` — protobuf, up to 10 accounts per
  batch, several batches). Strongroom scans them in sequence ("3 of 4
  scanned"), decodes with an own protobuf reader (own-code rule; the format
  is stable), dedupes, and shows a review list: which login each code
  attaches to by issuer and account, and which become new logins (name and
  code, no password). Counter-based (HOTP) entries are skipped and reported:
  "N counter-based codes skipped." Import is one transaction, like §8.
  Before writing the decoder, check a real export from the owner's phone.
- No manual typing or pasting of secrets (owner's decision): a site without
  a QR can't be added, and Authenticator's export covers migration. A picture
  of the QR is a scan, not a paste (owner, 2026-12-02).

### 15.5 Screens

- Entry (a login with a code): the current code grouped like Authenticator
  (`123 456`), a 30-second countdown, Copy (sensitive clip, 30 s clear, same
  as passwords), and Remove code.
- Add/Edit: an "Authenticator code" section with Scan QR and Scan from a
  picture.
- Settings: "Import from Google Authenticator"; the SMS toggle with its
  stated reason, off by default.
- Vault rows and search are unchanged: codes live on logins, and there is no
  separate authenticator tab (my call, matching the owner's "codes on
  logins").

### 15.6 Left to the builder

The exact receiver throttling, the scan screen's handling of multiple QRs in
frame, the migration dedup keys, whether delayed fill needs a fallback path
on API 35/36, the Urdu keyword list, and the extension's adoption of the
`totp` field (its next phase; the vectors file makes that mechanical).


## Passes (barcode and NFC tag)

*Added 2026-11-18. Plan: `docs/superpowers/plans/2026-11-18-strongroom-passes.md`.*

A pass is `{ name, code, format: qr | code128 | ean13, note }`. It is shown as a
barcode (drawn natively with zxing core, always black on white, screen brightness
raised while it is open) and can be presented over NFC for 60 seconds.

- **What NFC does.** "Hold to reader" arms an NFC Forum Type 4 tag (AID
  `D2760000850101`, read-only) carrying the code as a URI record when it starts with
  `http://` or `https://`, otherwise as a text record. It helps only with readers
  that accept an NDEF tag. It does not work with MIFARE, DESFire or 125 kHz readers
  and it is not a payment.
- **Arming.** Unarmed, the service answers every select with "file not found" and
  reveals nothing, not even the capability container. Armed state is in memory only
  and ends on a 60 s timer, when the app goes to the background, when the vault
  locks, or when the owner cancels. `requireDeviceUnlock` is set on the service, so
  a locked phone presents nothing. The phone must be unlocked and the Strongroom
  screen in front (`setPreferredService`).
- **Secrecy.** The code is never in a list row, the autofill match index or an
  autofill dataset, and passes are never filled. It reaches JS only through the
  existing reveal path (`code`, like a card number). CSV export emits no rows for
  passes (they have no Google CSV columns), so "Export all" does not include them.
- **Sync.** A pass is one more entry type inside the same ciphertext records, so the
  server and the sync protocol did not change. A build that does not know the type
  reads the record as unreadable, keeps it unchanged and never drops it. The shared
  TS model (`packages/strongroom-core/src/entry.ts`) has `Pass`, and one JSON literal
  is pinned in both the Kotlin and the TS tests so the two encoders cannot drift.
- **Optional expiry date and Wi-Fi (2026-11-25).** A pass may carry `expiresOn`
  (`YYYY-MM-DD`): one extra key, absent when unset, no format version change, no change
  to existing vectors. Older builds ignore the key when they read; one that edits the pass
  saves it without the date. A date that does not read is dropped on decode and the pass
  stays usable. A Wi-Fi network is a QR pass whose code is the standard `WIFI:` string and
  whose name is the network name; nothing new is stored. It opens in the Wi-Fi form only when
  that form wrote the exact code; any other `WIFI:` pass edits as a plain pass. A `WIFI:` code is never
  presented over NFC (the password is in it). The expiry share serves a row for a
  pass only when it has a date.
- **Not yet proven on a phone.** The Type 4 tag logic is tested against a fake
  reader. Whether HyperOS lets Strongroom win the NDEF AID over Google Wallet, and
  whether a given reader accepts the capability container, are checked only by the
  phone test in the plan.

## 16. Password check and expiry share (2026-11-23)

**Five fixes a day (2026-12-27).** Password check opens on "Fix 5 today"; the full list is behind a button.
- Order, in Kotlin (`core/Fixes.kt`): sites that guard money or other accounts, then the password shared by
  the most logins, then the most wrong with it, then the id. The five are chosen once a day and don't move
  while they are fixed. The choice is local, sealed under the vault key (`fixes.bin`), and never synced: it
  says which logins are weak.
- A new password is made and saved in one step and never crosses to JS. In the same write the old one becomes
  a **login of its own**, "<name> (old password)", with no site or app, so autofill never offers it by itself.
  It is a record and not a field because an older build, the extension or a merge that rewrites the login
  would drop a field it doesn't know. It stays until the owner says the site accepted the new one, or goes
  back to the old one; both ask first. It isn't a password history.
- **The phone doesn't trust the login to still hold the new password.** Another device can write the old one back
  (an older extension's Update after signing in with it, or an edit there before its sync: the later edit wins).
  So the same write keeps the new password once more, sealed under the vault key in a record only this phone has:
  its id, `new-password/<login id>`, is not one the server accepts, like the key-check record. It goes on going
  back or with the login; a backup file carries it. The fix screen says which password the login holds, offers to
  put the new one back, and never accepts a login that holds the old one or that changed while the question was on
  screen. A fix made on another phone has no such copy here, and says so.
- **Accept deletes only the old password.** Another device can put it back later too, so the phone keeps its copy,
  stamped with the time of accepting, for 30 days. If the login changes in that time the fix screen asks: put the
  new one back, or "I changed it myself", which drops the copy at once. A copy the login no longer holds is never
  dropped by time, only by that choice. A stamp in the future (the clock was ahead) starts again from now. A clock
  that jumps 30 days forward drops a copy early, but only while the login still holds the password.
- **Export all** writes what the logins hold. When one has lost its new password the file lacks it, and the export
  says so and how to fix it. The copy is not written as a row of its own: the file isn't encrypted.
- **A login deleted on another device in the middle of a fix** leaves its kept old password there; the phone then
  saves its copy as a login too, "<name> (new password)", instead of keeping it where nobody sees it. If the old
  password was deleted as well, nothing comes back and the copy goes after 30 days.
- **How a device recognises a kept old password.** Its record id is an HMAC-SHA-256 of the login's id, under a
  key derived from the vault key (HKDF label `strongroom/v1/old-password-id`), cut to 16 bytes and marked as an
  ordinary random (version 4) id. A device with the vault open works out that id for each login and looks for it
  (phone `OldPassword.ids`, extension `keptOldPasswords`; shared vectors `old-password-ids.json`). Nothing in the
  id, the name or the sealed content marks the record, so the server can't tell which login is being fixed. It
  still sees that two records changed at the same moment. The sealed formats are unchanged: a device that
  doesn't know the rule sees an ordinary login with no website, and keeps it.
- A kept old password is labelled as the old password whatever it is called, and is never offered, updated or
  checked by itself. Picked by hand it can be filled once, never tied to a site or app. Once its login is gone it
  is the only copy left and counts as an ordinary login.
- A new-password box on the site of a login being fixed is offered exactly the new password that login waits with,
  not a fresh one, which would be saved nowhere. While the vault is locked nothing new is offered there: the match
  index (§6) marks the login as being fixed, and nothing more.
- Open site opens the saved host and nothing else: https, or http only for an address with no public name
  (a router) that was saved as http.

**The daily reminder (2026-12-28).** A switch on Password check, off at first, which asks for the notification permission
as it is turned on. One notification a day, "Your five passwords for today are ready."
- It is worked out while the vault is locked, so it knows three things, in the app's own settings: the time of day the
  list was last opened, the moment it was last opened or reminded of, and whether nothing is left to fix. No login, no site,
  no count. Switching it off removes all three. The last one is worked out again at every unlock and change (`VaultHolder`).
- When (`core/FixReminder.kt`): at the clock time the list was last opened, moved into 8:00 to 20:30, at most once on each
  date the phone shows. Only opening the list changes that time. Opening the list counts as that day's reminder, so a day the five are done is always quiet. The
  time is kept as the clock showed it, so a new time zone can't move it into the night. A late job still reminds the same
  day, but never from 22:00 to 8:00. A reminder lost to the night, or to days the phone was off, comes once: at 8:00, or as soon as
  Strongroom next runs that day, in place of that day's own. A clock set back costs one day at most, and one that starts
  before this feature existed is taken for wrong and changes nothing.
- The notification says the same whatever is in the vault, and stays off paired watches. Its tap is an immutable intent
  with nothing in it to an activity no other app can start. That notes the tap, for five minutes, and opens Strongroom as the icon does. The app
  asks for the note only when the vault is open, and never leaves a screen with something half done, or a notice that shows once, for it.
- It is one job, set again each time (`android/FixReminders.kt`), without a boot permission: a phone restart or a forced
  stop drops it until Strongroom next runs, which the switch says once it is on. HyperOS may run it late.


The Password check runs in Kotlin over the unlocked vault and gives the screen only ids, flag kinds
and counts (weak by plain rules, reused, on the bundled SecLists 10k list). The expiry share is an
opt-in, read-only app link (`packages/app-link-contract`) serving card and pass expiry dates (and their names
only if the owner chooses) from a small index sealed by the device key, so sibling apps can read it
while the vault is locked. Rules, decisions and the threat model: `docs/handoffs/strongroom.md`,
section "Password check and expiry share".
