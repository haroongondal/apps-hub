# Strongroom: five fixes a day as a habit, later passkeys (addition 12)

A is approved and built (2026-12-28, DESIGN §16); B is neither. A is small, B is large and stands alone.

## Already there (finding R1, built 2026-12-27)
Password check opens on "Fix 5 today": most important sites first, the same five all day, "2 of 5 done today, 120 left for other
days", Skip for today, Open site, a new password made and saved in one tap, and the old one kept until you say the site accepted
the new one. What is missing is the habit: nothing brings you back tomorrow.

## A. The habit (small)
**What you see.** A switch on Password check, off at first: "Remind me every day". Once a day, around the time you last used the list,
one notification: "Your five passwords for today are ready." Tap it, unlock, and the list opens. It stops when nothing is left and
stays quiet on a day the five are done.
**Builds on.** `core/Fixes.kt` (the day's choice), `android/SyncJobService.kt` (how a job is scheduled here, without a boot permission),
`src/PasswordCheckScreen.tsx`. The notification permission is already declared.
**Data.** The switch, the time, the last day opened or reminded, and a yes or no for "nothing left", in the app's own settings. No count, name or site there or in the notification:
the vault is locked when it shows, and a lock screen is public.
**Leaves the phone.** Nothing.
**Could go wrong.** HyperOS may delay or drop the job, so a reminder can be late; the list itself never depends on it. A phone restart
drops the job until Strongroom next runs.
**Tests.** Kotlin: when to remind (off, done today, nothing left, already reminded). Phone: one real reminder, and the lock screen.
**Left out.** Streaks, scores, a home screen widget, a leak check against an online list (that would send something out).

## B. Passkeys (large)
**What you see.** A site or app offers "Create a passkey"; Android's sheet lists Strongroom; one fingerprint and it is saved. Next time
the same sheet signs you in with one fingerprint and nothing to type. The login's page shows "Passkey" with Delete. In "Fix 5 today" a
site with a passkey can be marked as done with passwords.
**Builds on.** A new `CredentialProviderService` beside `StrongroomAutofillService.kt`, the unlock screen (`UnlockActivity.kt`), the trusted
browser list (`core/Browsers.kt`), `Matching.kt` for the site rule, and the vault's records (`core/Entry.kt`, `strongroom-core`).
**Needs.** Android 14 or newer (older phones keep autofill), and the `androidx.credentials` library: a new dependency, to be ruled on.
**Data.** A new record type, not a field on a login: older builds and the extension keep a type they don't know untouched and count it as
one they can't open. It holds the site, the account id and the private key, sealed like every record. It needs a shared test vector first.
**Leaves the phone.** The signed answer goes to the site you sign in to. The private key leaves only sealed, through your own sync and
backup file. The CSV export can't carry it and must say so.
**Could go wrong.** A passkey deleted by mistake can lock you out of a site, so Delete asks first and says to keep another way in. A browser
that isn't on the trusted list must be refused, or a fake one could ask for any site. A site may accept only one passkey.
**Tests.** Kotlin: the signature and data format against published WebAuthn examples, the site rule, refusal of unknown browsers, an older
reader keeping the record. Phone: create and sign in on a test site in Chrome and in one app. Then a security review.
**Left out.** Passkeys in the Chrome extension (Chrome gives extensions no plain way to be a passkey store), and moving passkeys in from
Google (its password file holds none; check for a newer way before starting).

## Size and order
A: about a day. B: its own phase with a plan and a review before and after. A first; B only once everyday sync has run well for a while,
because a lost passkey is harder to replace than a lost password.

## Questions for the owner
1. A: do you want the reminder, and at a fixed hour or around the time you last used the list?
2. May Open site go straight to a site's own change-password page (the standard address `/.well-known/change-password`)? It saves
   searching, but it opens more than the address you saved, and some sites don't have it.
3. B: is a new Google-made open source library (`androidx.credentials`) fine in this app?
4. B: is phone only good enough to start, with the Mac still using passwords?
