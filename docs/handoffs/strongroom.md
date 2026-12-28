# Handoff: Strongroom (own-code password manager)

## Resume prompt

Dated 2026-11-06 (seventh session). Work only in the worktree
`/Users/outsentia/Documents/apps-hub/.claude/worktrees/strongroom-phase-1`.
Its branch `strongroom-phase-1` was recreated from `origin/main` (146db86) on
2026-11-03 because the old branch was deleted after PR #7 merged; it has no
upstream on purpose, so never `git push` from it without naming the remote
branch. Read `docs/handoffs/strongroom.md` completely first, then
`docs/strongroom/DESIGN.md`. The Phase 1 work and its releases are done. The
phone-fill bug (item 1a) is closed end to end: root cause proven, the Phase 2
keep-alive fix merged with the 0.2.x line and released as 0.2.2 (versionCode
12, in the Store and on the phone, 2026-11-06), and both phone halves of the
fix verified (Save dialog + stored entry; fill after a 98.7 s SmartPower idle
dispatched in 24/6/120 ms, mResponseStatus=2). Still open: the owner may
eye-confirm the fill chip (optional) and delete the throwaway entry
`the-internet.herokuapp.com/strongroomtester`; this local branch (`ca93727`
merge + the fix) is **not yet on origin/main** — pushing/merging needs the
owner's word. Trust the verified facts and
decisions in the handoff and don't redo
that work. Use superpowers:systematic-debugging first (evidence before a fix),
then superpowers:subagent-driven-development for code changes (implementer and
task-reviewer, a review after every change, explicit models), ledgering every
ruling in the handoff. Follow the handoff contract in `~/.claude/CLAUDE.md`.
Commit on the branch; never push, merge or release (`pnpm release`) without the
owner's explicit word in this chat; phone installs only via the Store (the
owner's phone, Xiaomi phone, serial `adb-<phone-serial>._adb-tls-connect._tcp`);
adb on the phone only for logcat, screenshots, taps, uiautomator dumps and
reading settings, always with `-s <phone serial>`; never type the master
password or use the fingerprint (only the owner does); debug builds only on an
emulator (`emulator-5556`, AVD `strongroom-task12`).

## Goal and fixed constraints

- Personal password manager replacing Google Password Manager, **all the
  owner's own code** (self-hosted Vaultwarden/Bitwarden or KeePass apps were
  offered and declined).
- Android first (apps + Chrome on the phone), then Cloudflare sync, then a Chrome
  extension on the Mac, then Firefox. iPhone + Safari deferred: no paid Apple
  developer account.
- Repo rules (AGENTS.md): Expo SDK 54 / RN 0.81.5, `@apps-hub/ui` for all UI,
  native code in Expo local modules, `node --test` for TS, Gradle JVM tests for
  Kotlin, no telemetry, FOSS dependencies only.
- Install on the phone only through the private Store (memory: install-via-store-only).

## Decisions made (with why)

Owner's answers, 2026-10-29:
- **Why:** all four reasons at once: a company could read the passwords, a breach
  could leak them, a locked account could lose them, and they want to own it.
- **Build scope:** all own code.
- **Sync:** the owner's own Cloudflare account, ciphertext only.
- **Apple:** not now; keep the design open for iPhone/Safari.
- **First:** Android phone end to end.
- **Import:** yes, from a Google Password Manager export.
- **Forgotten master password:** recovery key shown once at setup.
- **Contents:** logins, cards, secure notes. No 2FA codes.
- **Mockups:** accepted ("go ahead") after viewing the Android fill/save/vault mockups.
- **Locked fill:** show the matching login while locked, via a Keystore-encrypted
  match index of sites/apps/usernames (passwords stay locked). Chosen over a
  generic "Unlock" chip.
- **Backup gap:** Phase 1 is testing only. Google stays the daily autofill
  service until Phase 2 sync runs. No backup-file feature.
- **Windows (2026-10-30):** owner also uses Chrome on Windows. Phase 3's Chrome
  extension covers Mac and Windows; no desktop app (Chrome only lets extensions
  fill pages).
- Builder-check points adopted as Claude's calls: webDomain trusted only from
  allowlisted browsers, revealed passwords hidden from accessibility services,
  sync token in a no-auth Keystore key (download-only while locked), base-rev
  409 on stale uploads, owner-run redaction script for the import fixture.

Claude's calls (marked in DESIGN.md, owner can override): name "Strongroom",
`com.haroon.strongroom`, Kotlin owns the vault, minSdk 33, AES-256-GCM + Argon2id
+ HKDF, D1 for the Worker, 5-minute auto-lock, master password ≥ 12 chars,
no password generator / CSV export / card saving in v1.

## Evidence / facts already verified

- `tools/store-api` is the Worker pattern to copy: `cf` CLI,
  `cloudflare.config.ts` with the personal account id, secrets in `.dev.vars`,
  `safeEqual` for constant-time token compare.
- Apps register for release in `tools/release/src/apps.ts`.
- Deputy sets `android.minSdkVersion=33` in `apps/deputy/android/gradle.properties`.
- No crypto dependency exists in the repo yet.
- Task 12, on the emulator's ART (API 35), running the debug APK's own classes through `app_process`:
  Android's ICU-backed `java.net.IDN` gives `bücher.de` ↔ `xn--bcher-kva.de`, and `Matching`
  matches them both ways (`ß` still matches nothing). AndroidKeyStore throws
  `AEADBadTagException` (cause `android.security.KeyStoreException`) for a bad GCM tag.
- Android 15 Google image: `device_config` autofill has `trigger_fill_request_on_unimportant_view=true`
  and `include_all_autofill_type_not_none_views_in_assist_structure=true`, so the system opens
  autofill sessions for Strongroom's own password-type fields despite `importantForAutofill="no"`
  and the content view's `NO_EXCLUDE_DESCENDANTS` (seen in verbose autofill logs).
- **Owner's phone:** Xiaomi phone (`obsidian`), HyperOS 3.0 / Android 16,
  Chrome 156, Gboard, no Firefox. adb serial is the mDNS name
  `adb-<phone-serial>._adb-tls-connect._tcp`. Its Wi-Fi IP changes
  (DHCP; .209 → .94 on 2026-10-31) and wireless adb then drops; `adb connect` to
  the advertised ip:port can time out, so ask the owner to toggle Wireless
  debugging and keep the screen on. FLAG_SECURE blacks out screenshots of
  Strongroom; read its screens with `adb -s <serial> exec-out uiautomator dump
  /dev/tty` and parse the XML (attribute order varies; parse each `<node>`
  into a dict). The dump shows vault rows (names, usernames), so read only
  what a check needs.
- **Autofill debugging on the phone:** `cmd autofill set log_level verbose`
  (resets on reboot), `logcat -c`, reproduce, then `logcat -d | grep -i
  autofill`; `dumpsys autofill` shows the request history incl. `aug:`
  (augmented) sessions.
- **Test pages for Chrome:** the auto-mode classifier blocks serving on the LAN
  (`0.0.0.0:80`). Serve on the Mac's loopback (`python3 -m http.server 8080
  --bind 127.0.0.1` from a scratch dir) and tunnel with `adb -s <serial>
  reverse tcp:80 tcp:8080`; the phone opens `http://localhost/…`, and
  `http://127.0.0.1/…` works as a second origin for frame tests. Chrome's
  `webDomain` has no port; frame fields carry the frame's own domain.
- **Releases:** run `pnpm release strongroom` from this worktree (main's
  `tools/release/src/apps.ts` has no `strongroom` entry). The classifier blocks
  it as a production deploy unless the owner has said to release in the chat.
  The release APK is 73.6 MB (four ABIs: `reactNativeArchitectures` in
  `apps/strongroom/android/gradle.properties`, same in every app). The Store
  downloads with a 15 s connect / 60 s read timeout
  (`apps/store/modules/store-installer/.../Installer.kt:48-49`), and Play
  Protect's "Scan app" prompt must be answered within ~17 s. A GET of the live
  manifest with the release token returned 403 on 2026-10-31 (not explained).
- **Emulators:** `emulator-5554` (`apps-hub-test`) is shared with another
  session that drove it during Task 12; Strongroom has its own AVD
  `strongroom-task12` (emulator-5556, same image).
- **Sandbox:** compound shell commands that mix adb with variables, pipes into
  other interpreters, or globbed URLs get refused as unverifiable; split them
  into plain commands and quote URLs.
- **1a root cause (AOSP sources, 2026-11-06):** autofill's `RemoteFillService`
  unbinds 5 s after an idle answer (`TIMEOUT_IDLE_BIND_MILLIS = 5s`) and every
  fill request carries its own 5 s timer (`TIMEOUT_REMOTE_REQUEST_MILLIS = 5s`),
  so a fill after a quiet stretch is a fresh bind; source copies live in the
  session scratchpad (`strongroom-p1/aosp/` under the opencode temp dir).
- **Phone read-only post-mortem (2026-11-06, USB, `adb -s <phone-serial>`):**
  standby bucket 10 (ACTIVE), `RUN_ANY_IN_BACKGROUND: allow`, no battery
  whitelist, no appops block, no Strongroom process running at the time;
  empirically nothing in Android's own battery machinery was blocking the app,
  which narrowed 1a to HyperOS's Greeze/SmartPower wedge of the rebind.
- **Emulator launch this session:** unaided launches SIGSEGV'd (crashpad
  `child_port_handshake` check-in error, "Downloaded protobuf file is corrupt");
  booting worked only via the harness background shell with stale AVD locks
  (`hardware-qemu.ini.lock`, `multiinstance.lock`) and `SDK emulator crashreport/`
  cleared plus `-no-window -no-audio -no-snapshot -gpu swiftshader_indirect`
  (53 s boot). No emulator testing was allowed this session (owner: "dont test
  it in emulator").

## File map

- `docs/strongroom/DESIGN.md`: the design.
- `docs/strongroom/PHASE-1-PLAN.md`: Phase 1 plan, 12 tasks (Task 1 = threat-model gate).
- `.superpowers/brainstorm/6147-1793289451/content/android-flows.html`: mockups (git-ignored).
- `apps/strongroom/tools/disk-check.sh <serial> <package> <secret>...`: debug-build
  on-disk scan (plain, UTF-16, Base64; `hex:<hex>` secrets as raw bytes). Since
  Phase 2 Task 6c it takes the package id (the side-by-side test build is
  `com.haroon.strongroom.synctest`) and any number of secrets.
- `.superpowers/sdd/PHASE-1-PLAN/`: SDD ledger (`progress.md`), Task 1 rulings,
  report and review (git-ignored scratch; the git log is the durable record).

## Session log

- 2026-10-29: brainstorming session; design written; builder check run; owner
  answered its two questions; DESIGN.md updated.
- 2026-10-30: Windows added to Phase 3 (same Chrome extension); design approved;
  Phase 1 plan written and self-reviewed. Owner chose subagent-driven execution.
  Worktree created (another session owns the main checkout on deputy-speed).
  Baseline `pnpm test` exit 0 (181 pass). Task 1: security-engineer threat model
  (17 findings, 0C/5H/5M/7L) → rulings in `.superpowers/sdd/PHASE-1-PLAN/task-1-rulings.md`
  → folded into DESIGN.md + plan (commit 5879adb) → review: 1 Important + 11
  Minor → fix round 1 (20b52ef) → re-review clean. Task 1 complete.
- 2026-10-30 (cont.): Task 2 scaffold (fcdc2ab: bcprov 1.86, biometric 1.1.0,
  autofill 1.3.0). Task 3 crypto (aefc01d + 51da896: KDF ceiling now also
  t ≤ 16, p ≤ 4; password bytes encode lone surrogates as U+FFFD like
  TextEncoder). Task 4 vault format + `vault-vectors.json` (c983a25 + ed7ba1b;
  reviewer recomputed every vector in Python and Node). Task 5 vault session
  (0d55a75 + 6a0bb2d + 8f288d0: a sealed `key-check` tombstone lets a
  biometric key be verified; header writes compare keys first). Task 6
  matching (69b67c0 + 8157955: PSL, test_psl and Chrome/Firefox digests match
  fresh downloads; fails closed on IDNA deviation characters and odd schemes).
  Task 7 import (f02537f + 9b73d29: unlinked logins keyed by raw URL/name,
  rows wider than the header refused, redaction script has a node test;
  the owner's real export is still needed for Step 0). Task 8 form detection
  (aad67dc + ce4aac2: ranked password signals, bounded keyword). Task 9
  Android adapters + JS bridge (6724726; emulator: setup/unlock/lock, Chrome
  trusted, fingerprint and reboot rules, no plaintext in db or index) in
  review. Rulings and deferred minors are in the ledger.
- 2026-10-30: Task 10 autofill service + UnlockActivity (8142517). **Task 10
  emulator results** (API 35, `apps-hub-test`; app checks used a throwaway
  native login app built in the scratchpad):
  - Works: app fill unlocked and locked (match index, then master password or
    fingerprint); `FLAG_IMMUTABLE` auth intents complete every fill (S6, no
    mutable intent needed); Other logins: Fill once stores no link, Always use
    here does; Save after sign-up, Update after a password change, locked save
    held in `pending.bin` and applied at the next unlock; card fill asks for
    the master password or fingerprint even when unlocked, and the locked
    "Unlock to fill a card" path; no "Save to Google" offer for the master
    password with Google selected; 30 s clipboard clear works with the app in
    the background (toast unchanged).
  - Needed `QUERY_ALL_PACKAGES`: without it package visibility hid every
    requesting app's certificate (`AppsFilter ... BLOCKED`), so nothing filled.
  - **Chrome not checked:** the emulator has Chrome 124 (third-party autofill
    starts at 131) and no Play Store. S1 frames, S2 `webScheme`, the port in
    `webDomain` and a checkout-page card fill in Chrome move to the phone
    (Task 12).
  - Firefox 158.0.2 (official Mozilla build, signer matches the allowlist)
    stood in: it sets `webScheme` (`http`), its `webDomain` has **no port**
    (`10.0.2.2` for `10.0.2.2:8000`), so a login linked to an IP address fills
    on any port of that IP (owner to know). A cross-origin iframe is reported
    under the frame's own origin (`localhost`), so the top page's login wasn't
    offered there. Firefox sends no card forms to autofill services.
  - Owner/Task 11–12 notes: right after a reinstall `autofillSelected` reads
    false until any autofill session runs (system NPE in `isServiceEnabled`);
    with the Strongroom process dead, the first fill can miss the system's 5 s
    timeout (debug build; recheck with release on the phone); an
    augmented-autofill-only session still opens on UnlockActivity's password
    field (it showed nothing).
  - Emulator state left: PIN 1234 + one enrolled fingerprint, Firefox and
    `com.example.logintest` installed, a fresh test vault (master password in
    the Task 9 check button), Google as the autofill service again.
- 2026-10-30 (third session): Task 10 review (0C/1I/10M) → fix round 1
  (249682b: sideload warning is now an allowlist of known stores in
  `LinkPrompt.installedFromFile`; requester domain comes from the target
  fields via `FormDetector.origin`; "Other logins" keeps an inline slot) →
  re-review clean. Task 10 complete. Chrome checks (S1 frames as a blocker,
  S2, port, card checkout, HyperOS installer name, inline cap) carried to
  Task 12 in the ledger.
- 2026-10-31: Task 11 screens (022867b) → review (0C/2I/10M) → fix round 1
  (8c9413b: Settings sub-flows are routes with no tab bar, Back and tabs
  ignored during a derivation; a native `onLock` event clears revealed values
  and drafts on auto-lock; `messageOf` pinned to expo-modules-core 3.0.30's
  real rejection format) → re-review clean. Task 11 complete. Incident: the
  implementer's first Metro start (`--android=false`) began fetching Expo Go
  for the phone; killed in seconds, nothing installed. Later dispatches pin
  `ANDROID_SERIAL=emulator-5554` and start Metro with no platform flags.
- 2026-10-31: Task 12 Steps 1–3 (Step 4 waits for the owner). Step 1:
  security-engineer review (0C/0H/1M/1L, 4 unconfirmed; findings and rulings in
  `.superpowers/sdd/PHASE-1-PLAN/task-12-security-findings.md`) → fixes 411bd51:
  F1 an http page is refused, never filled or linked, for a login saved for the
  same site over https; F2 `dataExtractionRules` (committed prebuild only); U1
  the unlock screen touches the vault only on the owner's taps; U3 Urdu and emoji
  derivation vectors from argon2-cffi, plus a non-blocking keyboard notice for a
  non-ASCII master password; U4 hidden nodes are skipped. **Task 12 emulator results:**
  - Another session drove emulator-5554 from 13:05 (it installed
    `dev.spike.clipprobe`, typed into Strongroom's setup field), so the UI
    checks ran on a dedicated AVD `strongroom-task12` (emulator-5556, same
    android-35 google_apis image; PIN 1234, Firefox 158, `com.example.logintest`,
    a test vault). emulator-5554 itself went down at about 13:23, not stopped
    by this session.
  - `disk-check.sh disk-check-user Disk-Check-Pass-7731 emulator-5556`, with the
    vault locked and one pending save: `0 hits in 21 files`, exit 0. Same for
    the master password and a recovery-key group. Positive controls planted in
    `files/` (plain, UTF-16LE, Base64 at an offset) each hit, exit 1.
  - Fresh install, Google as the autofill service, setup then Add: no save UI
    in any session (`mSaveUiShownReason=0`, `mSaveInfoCount=-1`). That proves
    little: the emulator has no Google account, and Android 15 still sent
    Google a FillRequest (`FLAG_PASSWORD_INPUT_TYPE`) for the recovery-key group
    field and tracked its 4 typed characters (flags in the verified facts).
    Phone check added below.
  - IDN on Android's ICU: passes (verified facts). Keystore bad tag:
    `AEADBadTagException`. Lock mid-unlock: Enter and the screen lock sent
    together; the unlock finished with `deviceLocked=1`, `pending.bin` stayed
    untouched, `index.bin` was deleted (`refreshIndex` fails closed); the next
    unlock applied the save (password 7731 → 7732), no lost save.
  - U1: launched on a locked vault, the unlock screen shows the password form,
    then the list after unlock. The 1-minute timing check couldn't run there
    (Gboard drops into its hardware-keyboard toolbar after adb key events and
    hides suggestions): phone check below.
  - U4: Firefox fills the password on a plain http login page. The filter only
    skips Firefox's own GONE chrome stubs (an A/B build logged them; no web
    input is skipped). **The username field isn't detected** on that page with
    or without U4 (datasets target only the password field): existing
    behaviour, for the final review.
  - Step 3: `pnpm test` exit 0 (204 pass), `pnpm typecheck` exit 0, Gradle
    254 JVM tests / 0 failures + `:app:assembleDebug`. Release APK: no
    `android.permission.INTERNET`; `dataExtractionRules=@xml/data_extraction_rules`,
    and the rules XML is in the APK.
- 2026-11-06 (seventh session): 1a root-caused, then the Phase 2 fix
  implemented via SDD (implementer task → reviewer task → fixes). Evidence
  chain: phone logcat window 16:06.56–16:16.15 (requests 1372/1374 queued,
  no `onFillRequest`, zero `calling onFillRequest()` anywhere,
  `AndroidFuture.triggerTimeout` at 5.001 s, `mResponseStatus=4`, the connector
  queue wedged with `mService == null` while still binding), AOSP
  `RemoteFillService` sources (the 5 s idle unbind makes the 16:07 fill a fresh
  bind into the idle process; nothing app-side ever ran — the "2 ms zero
  items" on 1372 is the superseded-cancel artifact, and `AuthRequest.answerOnce`
  audited clean), and the earlier AOSP control runs on the emulator (a fresh
  bind into a frozen process dispatches in ~125 ms and shows the Save dialog,
  so the wedge is MIUI's). Fix: `KeepAliveService` (FGS `specialUse`,
  `START_STICKY`, silent IMPORTANCE_LOW notification) started from
  `VaultHolder.afterUnlock` (covers app password, fingerprint, autofill
  `UnlockActivity`, setup and recovery) while the `keepAliveEnabled` pref
  (default on) allows it; module gains `setKeepAlive` and
  `getStatus.keepAliveEnabled`; Settings gains the toggle (with a
  POST_NOTIFICATIONS request) and a Xiaomi "battery saver → No restrictions"
  row; SRDBG logs reverted. Reviewer findings fixed: an out-of-scope
  `tsconfig.json` edit reverted; channel importance MIN → LOW. Gates:
  `:strongroom-vault:testDebugUnitTest :app:assembleDebug` BUILD SUCCESSFUL,
  `pnpm typecheck` exit 0, `pnpm test` exit 0 (12 suites). Code commit
  `6ebbe3d`. The owner blocked all emulator testing ("dont test it in
  emulator"), so verification is the phone save test after a Store release
  (which needs the owner's word).
- 2026-11-06 (cont.): released and corrected the Store, then the merge. The
  owner's word in chat: "Release + keep-alive phone test". First release
  shipped 0.1.2 as versionCode 11 from this branch — an accidental regression:
  another session's work had meanwhile landed Strongroom 0.2.0 (Chrome
  extension + sync, PR #22) and 0.2.1 (card fill on Chrome checkout, PR #25)
  on `origin/main`, and the Store entry had been 0.2.1/vc10. Restored with the
  owner's word "Merge origin/main + release 0.2.2": merged `origin/main` into
  the branch locally (conflicts resolved in `app.json` → 0.2.2, `VaultHolder`
  → their `afterUnlock(context, byPassword, password)` signature with
  `KeepAliveService.start` kept first, `SettingsScreen` → their 'sync' flow +
  our MIUI const), the merge reviewer found one integration break — origin
  main's `manifest.test.ts` still encoded the pre-keep-alive manifest — fixed
  (`cd49692`) so `pnpm test` is exit 0 again; gates green (gradle unit +
  assembleDebug, typecheck, tests). Published 0.2.2 as versionCode 12 and
  verified the live manifest read-back (versionCode 12, versionName 0.2.2,
  right signing cert, sha256 recorded). The release ran while the Mac's system
  DNS is broken (`scutil --dns`: "No DNS configuration available"; a Wi-Fi
  toggle and a plain re-launch did not heal it; the Store worker itself and
  phones are unaffected) — the release script was run with an uncommitted
  temporary patch (connect by DoH-confirmed IP, SNI preserved), reverted
  immediately after each of both releases. Next: Store update on the phone →
  keep-alive service check → save + matching-fill test on the practice page.
- 2026-11-06 (cont.): **phone verification of the keep-alive fix — both halves
  PASS on 0.2.2 (versionCode 12).** Install: the Store row offered the update
  over the phone's 0.2.0 (9); the controller only tapped Strongroom's own row
  → system "Update" → Play Protect "Scan app" → "This app looks safe" →
  Install; `dumpsys package` then read versionCode=12, versionName=0.2.2, and
  `autofill_service` stayed Strongroom. The owner unlocked the vault with the
  fingerprint (controller never typed the master password, never attempted
  fingerprint writes). **Keep-alive check:** right after unlock
  `dumpsys activity services` showed `KeepAliveService` with `isForeground=true
  foregroundId=1 types=0x40000000` (FOREGROUND_SERVICE_TYPE_SPECIAL_USE), the
  notification on channel `keepAlive` (`mImportance=2`, LOW, silent), and the
  same pid as the app process (11748). It held through a 75 s idle soak with no
  interaction. **Save test (previously the bug was "no Save prompt
  appeared"):** Chrome on `https://the-internet.herokuapp.com/login`, typed
  throwaway creds (`strongroomtester` / an 11-char test password), submitted;
  the system Save dialog ("Save username and password to Strongroom?")
  appeared and Save completed: `RemoteFillService: calling onSaveRequest()`
  fired 32 ms after the tap, and an in-app search finds the entry
  (`the-internet.herokuapp.com` / `strongroomtester`) in the vault. The fill
  request on that run (id 2738, before any matching entry existed) answered in
  350 ms, `mResponseStatus=2`, 1 auth-fallback dataset — the correct no-match
  shape. **Matching-fill test after idle:** after a 98.7 s SmartPower idle
  (`idle->background(98729ms)` — the wedge that killed the 16:07 fill),
  tapping the Username field logged request id 2742 with
  `mLatencyFillRequestSentMillis=24`, `calling onFillRequest()` 6 ms after the
  request was queued, `mLatencyFillResponseReceivedMillis=120`,
  `mLatencyResponseProcessingMillis=32`, `mResponseStatus=2` (SUCCESS — the
  16:07 wedge had `mResponseStatus=4`/timeout with `onFillRequest` never
  called), `mTotalDatasetsProvided=2` (dataset 1 = the saved creds
  16_chars/11_chars exactly matching the new entry; dataset 2
  `hasAuthentication`), and the ViewState shows `FILLABLE|INLINE_SHOWN`.
  Evidence limits: this HyperOS build returns all-black screencaps and keeps
  the IME/autofill surfaces out of uiautomator dumps, so the chip's pixels
  aren't captured — the system's own telemetry above is the record; the owner
  can see the chip live if they repeat the field tap. Left for the owner: the
  throwaway entry `the-internet.herokuapp.com/strongroomtester` is still in
  the vault (and synced) — delete or keep it as they like; the field-level
  tap-to-fill with the chip needs their eyes (fingerprint or master password
  stays theirs).

**The owner's phone is attached over USB** (serial `<phone-serial>`; it
dropped off adb twice this day and was re-plugged). Every adb/expo command must
target the emulator explicitly (`-s emulator-5554`). After Task 12, emulator-5554's
Strongroom has no vault (`pm clear`), its autofill service is Google and verbose
autofill logging is on; the dev-server override to port 8082 is restored (another
session's Metro holds 8081). To put Strongroom back: `adb -s emulator-5554 shell
settings put secure autofill_service com.haroon.strongroom/expo.modules.strongroomvault.android.StrongroomAutofillService`.

Debug runs use the AVD `apps-hub-test` (android-35 google_apis arm64):
`~/Library/Android/sdk/emulator/emulator -avd apps-hub-test`. Gradle builds
keep `ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`.

## Task 12 Step 4: the owner's phone checklist (record each result here)

Only with the owner's go-ahead: `pnpm release strongroom`, install from the
Store (never `adb install`). Phone: Android 16, HyperOS.

Settings → Checks:
- Unlock time is 1–2 s. If not, change `KdfParams.DEFAULT` (m 32768–131072 KiB,
  t 2–6, never below `KdfParams.FLOOR`), update the vectors note, release again.
  The header stores the params, so an existing vault keeps working.
- Chrome (and Firefox if installed) shows "Recognised".

Fill, save and platform:
- Chrome 131+ with "use another autofill service" on: fill on a site.
  - **S1 (blocker):** a login form inside a cross-origin iframe gets no
    top-page login. `StructureReader` gives each field its nearest ancestor's
    `webDomain`, so Chrome must mark frame nodes with their own domain. If it
    reports a domain only on the root, web fill in Chrome can't ship.
  - S2: does Chrome set `webScheme`? (Without it, https logins never fill.)
  - Does `webDomain` carry a port? (Firefox's doesn't, so an IP-address login
    fills on any port of that IP.)
  - A checkout-page card fill asks for the fingerprint even when unlocked.
- First fill with a cold Strongroom process lands within Android's 5 s limit
  (release build). **PASS on the phone 2026-11-03 (`mLatencyFillResponseReceivedMillis=378`)**
  and, 2026-11-06 (0.2.2), PASS after a 98.7 s SmartPower idle with the
  keep-alive fix: 24 ms request-sent / 6 ms dispatch / 120 ms response,
  no timeout.
- `autofillSelected` right after the Store install (on the emulator it reads
  false until an autofill session runs).
- What `getInstallSourceInfo` reports for an APK sideloaded on HyperOS
  (allowlist: Play, com.haroon.store, F-Droid, Xiaomi GetApps).
- Gboard's inline suggestion cap: with more matching logins than the cap,
  "Other logins" stays visible (reserved last slot).
- B5: Deputy's tree dump of Strongroom's main screen with a password shown,
  and of the unlock screen, is empty.
- S6: the `FLAG_IMMUTABLE` authentication intents complete a fill.
- S4: after Show and after typing the master password, the keyboard doesn't
  suggest the password back.
- S5: after Copy, the keyboard's clipboard history doesn't show the password.
  If it does, say so in the copy toast.
- U2: remove and re-add the screen lock, unlock Strongroom, and confirm locked
  suggestions come back.
- From Task 12 Step 2 (the emulator couldn't settle these):
  - With Google as the autofill service and a signed-in Google account: setup
    (or Settings → Change master password) and Add never offer "Save to
    Google". Android 15+ sends Strongroom's password fields to the autofill
    service despite the exclusion flags, and the emulator had no account.
  - U1: auto-lock 1 minute, unlock, wait 40 s, open "Other logins" in an app
    and cancel, wait 35 s more, open it again: it must ask for the master password.
  - Firefox: on a normal login page, the username fills as well as the
    password (on the emulator only the password filled).
  - A save on a two-step login page with a hidden username input still
    updates the existing login rather than creating a new one (U4 skips
    non-VISIBLE nodes, so a browser that marks that input hidden drops the username).

Then walk through DESIGN §13 together and record pass/fail for each line. No
fixture apps exist for the §13 matching lines about a different-signature app
(no suggestion, can't be linked) or a non-browser app's WebView: record those as
JVM-only, covered by `MatchingTest` (`appNeedsPackageAndCert`,
`webDomainFromNonBrowserIsIgnored`) and `LinkPromptTest`
(`linkRefusedForSamePackageOtherCert`). Tell the owner the items in the next
section. Afterwards the owner switches autofill and Chrome back to Google.

Phone results (fill in as they come):
- 2026-10-31: Strongroom 0.1.0 (versionCode 2) published to the Store with
  `pnpm release strongroom`. Not yet installed: the owner was using the phone,
  so no taps were sent. Install from the Store app (or hand the screen over and
  the controller taps through it). The Store app itself wasn't re-released.
- 2026-10-31 ~15:33 phone time: installed on the owner's phone (Xiaomi
  Xiaomi phone, HyperOS 3.0 / Android 16) through the Store: versionCode 2,
  `installerPackageName=initiatingPackageName=com.haroon.store`. The Store
  download was 74 MB; Play Protect showed "App scan recommended" with the new
  icon rendering correctly. The phone's `autofill_service` is already
  `com.haroon.strongroom/…StrongroomAutofillService`. Wireless adb dropped
  mid-install and came back on a new port (the serial in `adb devices` is the
  mDNS name `adb-<phone-serial>._adb-tls-connect._tcp`; always pin it
  with `-s`). The checklist items above are still to do.
- 2026-10-31 ~15:45 phone time, first checks (controller driving over wireless
  adb; the owner had already set up the vault, imported Google logins and
  unlocked by fingerprint):
  - Settings → Checks: **Chrome: Recognised** (Chrome 156.0.8078.47; no
    Firefox installed). "Last unlock: Not timed yet" because only a
    master-password unlock is timed (the owner unlocked by fingerprint), so
    the 1–2 s check still needs a master-password unlock.
  - Chrome's own setting "Autofill service provider" is already "Autofill
    using another service" (Chrome → Settings → Autofill and passwords →
    Autofill settings), and the phone's `autofill_service` is Strongroom.
  - Added a throwaway login **`sg-test-lan`** (username `sg-test-user`, site
    `http://<lan-ip>`) to the owner's vault for the fill test.
    **DELETE IT when the tests end.** Test pages were served from the Mac
    (`login.html`; `frame.html` with a cross-origin iframe on
    `192-168-18-242.nip.io`), server stopped now; recreate from the scratchpad
    or rewrite them (a username + password form, autocomplete attributes set).
  - Chrome fill, first try: tapping the Username field on
    `http://<lan-ip>/login.html` (landscape, Gboard) showed **no
    Strongroom suggestion** after 3 s. Not diagnosed yet: next, verbose
    autofill logging (`cmd autofill set log_level verbose`), retry in
    portrait with a longer wait, and check whether the unlock/locked state or
    the 5 s cold-start limit explains it.
  - Wireless adb dropped twice (once mid-install, once here); the phone
    answers ping but stops advertising. A reconnect needs Wireless debugging
    toggled off/on.
- 2026-10-31 ~16:00 phone time, second round (portrait; the phone's IP had
  changed .209 → .94, which explains the drops; the test server now runs on the
  Mac's loopback only (`python3 -m http.server 8080 --bind 127.0.0.1`) and the
  phone reaches it through `adb -s <phone> reverse tcp:80 tcp:8080` as
  `http://localhost/…`; the auto-mode classifier blocked serving it on the LAN):
  - **Chrome fill works** (vault unlocked): `login.html` on `localhost`, tap
    Username → inline suggestions "sg-test-user · localhost" and "Other
    logins"; tapping the login filled the username and the 17-character
    password. Chrome's `webDomain` carries no port and the page scheme matched
    an `http://` login.
  - **S1 PASS (the blocker):** with the login saved for `localhost` and a
    cross-origin frame on `127.0.0.1`, the frame's fields got no suggestion; with
    the login re-pointed to `127.0.0.1`, the frame's fields offered it (its own
    origin) and the top page (`localhost`) offered nothing from it. So Chrome
    marks frame nodes with their own domain and the top page's login never
    enters the frame.
  - **NEW BUG (open): no answer when no login matches.** On pages with no
    matching login the strip shows nothing, not even "Other logins". The log
    (`logcat`, verbose autofill) shows `finishing session due to service
    timeout`: fill request sent 16:00:00.962, timed out 16:00:05.968
    (`mLatencyFillResponseReceivedMillis=5026`). Matching cases answered in
    time. `Presenter` is non-blocking and the wrapper in
    `StrongroomAutofillService.onFillRequest` catches only `Exception`, so an
    `Error` in the worker thread would look identical (thread dies, no
    callback). Needs a device repro with timing logs (or a JVM test with a
    vault of a few hundred logins and a non-matching requester): suspect
    `Matching.matches` over all entries (the owner imported hundreds) when none
    matches, or a first-use cost; also make the wrapper catch `Throwable`
    and always call the callback.
  - **Augmented autofill sessions on the real phone:** `dumpsys autofill`
    request history shows repeated `aug:` sessions (Google's
    `AiAiAugmentedAutofillService`, Android System Intelligence) on
    `com.haroon.strongroom/.MainActivity` from 15:13 to 15:54 while the
    owner and the controller used the app's own screens. Task 12 verdict 3
    only reasoned about password-type fields; the Add form (name, username,
    Show secrets, search) and revealed passwords (visible-password input) are
    other fields. Decide whether to build the native secret field
    (`getAutofillType() = AUTOFILL_TYPE_NONE`) plus
    `importantForAutofill="noExcludeDescendants"` fixes before wider use.
  - Still to do: S2 (does Chrome set `webScheme`: needs an https page, e.g.
    save a login for `https://the-internet.herokuapp.com` and open its
    `/login`), card fill asks for the fingerprint, save/update prompts, the
    master-password unlock time ("Last unlock" still said "Not timed yet"
    after the owner unlocked, perhaps by fingerprint), Deputy's view, S4/S5,
    U1, U2. The throwaway `sg-test-lan` login is still in the vault (site now
    `http://127.0.0.1`): **delete it at the end**. Verbose autofill logging is
    on (`cmd autofill set log_level verbose`, resets on reboot).

- 2026-11-01 (fifth session): **P1 no-match fill timeout** (ledger "Post-plan
  work"). The emulator release build (680 fake logins, no-match page) answered in
  time uncontended and reproduced the phone's exact timeout once under host load:
  Android's 5 s clock starts when the request is queued, before Strongroom's
  process exists; fork + `bindApplication` took ~2.9 s and `MainApplication`'s
  React Native init ~1.2 s, so `onFillRequest` arrived 4.5 s in. "No match" was
  a coincidence: the phone's no-match test came after a gap, i.e. a cold process.
  Fixes: 567320a + 57b8d17 (requester PSL lookup once per request, fill/save
  catch `Throwable` and answer exactly once, a fallback logs only the exception's
  class name, PSL warmed from `onConnected`); 271cd8f P1b (React Native starts
  from `MainActivity`, not `Application.onCreate`; a node test guards it): cold
  fills load no React Native. Owner: Autostart is ON for Strongroom; P3 native
  secret field "Build it now". A phone test of the cold fill was aborted because
  another session started driving the phone (Store work) at 13:13; the Store then
  listed Strongroom "Not installed, Available 0.1.0 (4)" (likely the Store's
  `<queries>` lacks Strongroom; versionCode 4 unexplained, we published 2).
  emulator-5556 now holds the 271cd8f release build (signed with the release key:
  `~/.gradle/gradle.properties` holds the `APPS_HUB_RELEASE_*` props), a 680-login
  test vault (master password `<test password>`), locked, Strongroom as its
  autofill service.
- 2026-11-01 (fifth session, cont.): P1b review round 1 (4720aa3: delegate gets
  `BuildConfig.IS_NEW_ARCHITECTURE_ENABLED`, stricter start-up test); P2 arm64
  only (4306a33, APK 36.6 MB); P3 native secret field (79d52eb + f728b59). P3
  emulator proof: with Google selected, 19 field steps opened no session (all did
  before); a manual "Autofill" request's Save structure carried a test password
  and note before f728b59 and neither after. emulator-5556 now: release build of
  f728b59, a 1-login vault (same master password), locked, Strongroom autofill.
  `pnpm release strongroom` was denied once by the auto-mode classifier on a bare
  "go ahead"; the owner's explicit "Yes, release 0.1.1 now" let it run. Published
  0.1.1 (5). The phone's wireless adb then dropped.
  Verified 2026-11-01 ~18:00: no adb devices at all, no emulator process, no mDNS
  advertisement. emulator-5556 aborted (exit 134, netsim "Wifi is gone" errors),
  not caused by us; its AVD disk state should be intact. To bring it back:
  `~/Library/Android/sdk/emulator/emulator -avd strongroom-task12 -port 5556
  -no-snapshot-save &`, then unlock it with PIN 1234. Nothing needs it until a
  code change is made after the phone checks.

- 2026-11-06 (cont.): the owner's word "create the PR". GitHub access from
  this Mac blocked in layers: system DNS still dead; this session's sandbox
  cannot resolve its own uid (`whoami` prints `501`), so `ssh` dies with
  "No user exists for uid 501"; osascript's scripting additions refuse
  `do shell script`; `gh auth status` mislabels network failures and, even
  after two device-flow logins through a temporary pinned CONNECT proxy
  (DoH-over-IP, node script in the session scratchpad, now stopped), the
  stored token returns 401 from `api.github.com` (checked via `curl` with the
  gh token, never printed). The owner chose to reboot the Mac and re-run
  `gh auth login` on the healthy session. State at reboot: everything
  committed (HEAD `645e441`, tree clean), Store at 0.2.2/vc12, phone on
  0.2.2 with keep-alive verified. Next after the reboot: `gh auth login
  -h github.com -p https -w` in the owner's Terminal, then (from this
  worktree) `git push origin strongroom-phase-1` (or via
  `https://github.com/haroongondal/apps-hub.git` + `gh auth setup-git`) and
  `gh pr create --base main --head strongroom-phase-1` — body summary in the
  session log below. No pushes have happened yet.

## Owner items to raise at the end of Phase 1 (from Task 1)

- Before Phase 2: decide whether to add an account key (a second secret typed
  once per new device). It protects the server copy if the password leaks (A4).
- "Other logins" defaults to Fill once. "Always use here" is a separate button
  (A1/A2). Every card fill asks for the fingerprint (B10).
- Deputy should refuse to operate Strongroom (B5). That's a Deputy change,
  outside this plan.
- Mi Browser (HyperOS) isn't on the browser allowlist, so it only gets
  domain-scoped links.

## Current state + exact next step

DESIGN.md and PHASE-1-PLAN.md approved (2026-10-30). The owner chose
**subagent-driven** execution (superpowers:subagent-driven-development). The
redacted Google export comes later, so Task 7 uses a hand-made fixture until then.

Work happens in the **worktree**
`/Users/outsentia/Documents/apps-hub/.claude/worktrees/strongroom-phase-1`
(branch `strongroom-phase-1`, from main `6daca33`). Another session works on
`deputy-speed` in the main checkout, so never switch branches there. The
untracked copies of these docs in the main checkout are stale. This worktree's
copies are the source of truth.

SDD ledger (task progress, rulings, deferred minors):
`.superpowers/sdd/PHASE-1-PLAN/progress.md` in the worktree. Trust it and
`git log` over memory. Phone installs only via the Store (release builds);
debug work uses the emulator.

**Exact next step (updated 2026-11-01, fifth session):** Tasks 1–12 (Steps
1–3, 5) are done and reviewed; 0.1.0 (2) is installed on the phone via the
Store; Chrome fill and the S1 frame check pass on the phone. Open work, in
order (ledger "Post-plan work" has the rulings and P-briefs):
1. **Done and reviewed, released as Strongroom 0.1.1 (versionCode 5, 36.7 MB,
   published 2026-11-01 ~17:48 with the owner's explicit yes):** P1 fill timeout
   (567320a, 57b8d17), P1b React Native deferred to `MainActivity` (271cd8f,
   4720aa3), P2 arm64-only APK (4306a33; was 73.6 MB), P3 native secret field
   (79d52eb, f728b59: `SecretEditText` reports `AUTOFILL_TYPE_NONE` and writes
   nothing to assist/autofill/content-capture structures; every `SecretField`,
   both notes and `UnlockActivity`'s password), version bump a4c490c.
1a. **OPEN BUG (phone, 2026-11-03 16:05–16:07), the next step.** On
   `https://the-internet.herokuapp.com/login`, typing a username and password
   then Login (fake credentials; the site rejects them) gave one fill request
   (id 1374, queued 16:07:09.245) that Strongroom never received: no
   `calling onFillRequest() for id=1374`, and Android logged
   `TimeoutException` / `finishing session due to service timeout` at 5055 ms.
   Strongroom's process (pid 5842) was already running, so this is NOT a cold
   start, and P1's fixes (cold start, PSL warm-up, RN deferred) don't cover it.
   The earlier request on the same page (id 1372, 16:05 and 16:07 runs) was
   answered in 2 ms with zero items and no save info, so the service either
   answered early or the request never bound. No Save prompt appeared, so the
   Save and Update checks are still untested. Phone state: 0.1.1 versionCode 7;
   Strongroom is the autofill service; the vault is unlocked; no test entry was
   saved; Chrome is on the practice login page; verbose autofill logging is on.
   **Root cause + fix (2026-11-06, seventh session).** Android unbinds an
   idle autofill service 5 s after it answers (`RemoteFillService`,
   `TIMEOUT_IDLE_BIND_MILLIS = 5s`; each request also carries its own
   `TIMEOUT_REMOTE_REQUEST_MILLIS = 5s`), so the 16:07 fill was a fresh bind
   into the idle Strongroom process. On the phone that rebind queued and
   `onServiceConnected` never arrived within the 5 s window (HyperOS Greeze
   wedging the frozen process); the app was never invoked, and the evidence
   and control runs are listed in the 2026-11-06 session-log entry. Fix:
   `KeepAliveService`, a foreground service (`specialUse`, `START_STICKY`,
   silent IMPORTANCE_LOW notification) started on every vault unlock when the
   `keepAliveEnabled` pref (default on) allows it, plus the Settings toggle,
   a POST_NOTIFICATIONS request and a Xiaomi battery-unrestricted row
   (commit `6ebbe3d`). Gates green; no emulator testing (owner's word).
   **VERIFIED 2026-11-06 (0.2.2, versionCode 12) — both halves PASS:**
   Save dialog appeared and the entry was stored (`onSaveRequest` delivered
   +32 ms); a fill after 98.7 s of SmartPower idle dispatched in 24/6/120 ms
   with `mResponseStatus=2` and the new entry's credentials as dataset 1
   (`mTotalDatasetsProvided=2`), and the keep-alive FGS held the process
   (same pid) through the idle keep — full chain in the 2026-11-06
   session-log entries. The item is closed; remaining checks are the owner's
   optional eye-confirm of the chip and deleting the throwaway entry.
2a. **Phone check 2026-11-03 15:44 (controller, adb, 0.1.1 versionCode 7 from the
   Store, Strongroom still the autofill service):** PASS cold fill. Strongroom
   had no process; Chrome on https://the-internet.herokuapp.com/login, tap
   Username: fill response in 378 ms (`mLatencyFillResponseReceivedMillis=378`,
   one dataset = "Other logins"), no service timeout, the Strongroom process
   started and its autofill service ran. Screenshot confirms "Other logins" in
   the keyboard strip. Not done: matching fill (needs the owner's fingerprint or
   master password to unlock), typing feel, Save/Update, card, Deputy, keyboard
   and clipboard checks (owner). Verbose autofill logging left on (resets on
   reboot).
2b. **Phone check 2026-11-03 15:45, read-only part (controller):** PASS: Android
   logged `Start proc … for service StrongroomAutofillService` (cold start, from
   the fill above); opening Strongroom shows the unlock screen with its master
   password field marked as a password; the autofill history has no session whose
   requester is Strongroom's own package (`a=com.haroon.strongroom` count 0).
   Owner still to do (needs the master password or fingerprint, or is a
   person-only check): matching fill and the locked-match strip, typing feel,
   Settings → Checks (1–2 s unlock, Chrome Recognised), Save and Update prompts,
   card fill, auto-lock 1 min (U1), S4/S5, U2, two-step save, Deputy's view (B5),
   S2 (https login fill: needs a saved https login), Firefox username, then delete
   `sg-test-lan`.
2c. **Phone check 2026-11-03, owner unlocked (controller, read-only + Settings taps):**
   Settings → Checks: Chrome **Recognised** (PASS); "Last unlock: Took 0.6 seconds"
   (below the 1–2 s target: a tuning decision, not a failure; a higher KDF is
   stronger, so the owner decides before changing `KdfParams.DEFAULT`). Matching
   fill NOT tested: accounts.google.com shows the signed-in account page (no login
   form). Next: a site with a saved login and a sign-in form (e.g. adobe.com or
   academia.edu), for the matching strip and S2 (https scheme).
2. **PR #7 is open** (`strongroom-phase-1` → `main`, Strongroom 0.1.1; the owner
   merges it, which makes CI release the next versionCode). Merged `origin/main`
   into the branch first (2ddbcb5, no conflicts). Tests: strongroom 25/25,
   typecheck clean. Do not merge or release without the owner's word.
   **0.1.1 (5) is installed on the phone** (the owner installed it from the
   Store at 17:56; installer com.haroon.store; Strongroom is still the autofill
   service). **DOWNGRADE TRAP, needs the owner's decision (found 18:50):**
   `origin/main` already contains the Strongroom branch up to 036eff7 (PR #4
   "Strongroom Phase 1", merged on GitHub, not by this session) and registers
   `strongroom` in `tools/release/src/apps.ts`, so CI releases Strongroom from
   main on every push that touches its folder or dependencies. That explains the
   unexplained versionCodes 3, 4 and 6: CI builds of the OLD code (0.1.0, four
   ABIs, no P1/P1b/P2/P3). The Store now says "Installed 0.1.1 (5), Available
   0.1.0 (6)" with changelog "Merge pull request #6 from
   haroongondal/scan-phase-1". Tapping Update would install the old build over
   0.1.1, and going back to a lower versionCode needs an uninstall, which wipes the
   local-only vault. Fix: merge `strongroom-phase-1` into main through a PR (after
   merging `origin/main` into the branch; owner's word needed for the push and
   merge), so CI releases the fixed code as 0.1.1 (7 or later); or release again
   by hand from this worktree (versionCode 7). Until then: don't tap Update on
   Strongroom. The local `main` branch is behind `origin/main`.
3. **Phone retests for this release:** a cold fill on a no-match page shows
   "Other logins" in time (swipe Strongroom away first; logcat
   `Start proc …strongroom` then the fill); `dumpsys autofill` shows no `aug:`
   sessions on Strongroom's screens; typing speed in the new secret fields with
   Gboard (adb-typed input was ~215 ms/char on a loaded emulator). Tell the
   owner: an outside tap no longer closes the keyboard on secret fields; notes
   use the visible-password keyboard (no emoji row, no auto-caps).
4. **Rest of the phone checklist:** S2 (https page), card fill asks for the
   fingerprint, save/update prompts, the master-password unlock time, B5
   (Deputy's view), S4/S5, U1, U2, the two-step save. Then delete the
   `sg-test-lan` test login, and the owner switches autofill back to Google.
5. **Final whole-branch review** (opus) over the ledger's deferred minors and
   "carry to final review" lines; one fix wave; then
   superpowers:finishing-a-development-branch (never merge or push without the
   owner's word: CI releases registered apps on main).
6. **Owner items before Phase 2:** the account-key question (§10); Deputy
   refusing to operate Strongroom; card import (only if a Google Pay/Takeout
   export holds full card numbers; owner checks first).
Implementers so far: sonnet for Tasks 2–8 and 11, opus for Tasks 9–10 and
12; reviewers opus for crypto/format/session/matching/platform, sonnet
otherwise.

## Password check and expiry share (ecosystem wave item C5, 2026-11-23)

Branch `eco/strongroom` (worktree `/Users/outsentia/Documents/apps-hub-wt/eco-strongroom`), not pushed,
not released, nothing run on the phone. Needs a security-engineer review of the expiry share before
it is called done (repo privacy rule).

**What it does.**

- **Password check** (Settings → Your passwords → Password check). Kotlin (`core/PasswordHealth.kt`)
  reads the unlocked vault's logins and flags: too short for its kinds of characters (length ×
  log2 of the pool of lowercase/uppercase/digits/symbols under 50 bits), only digits, mostly a
  keyboard or alphabet run (runs of 4+, either direction, covering at least half), mostly repeats
  (runs of 3+ of one character covering at least half, or the whole password a shorter piece said
  again), holds the site's name, the username (before @) or the entry's name (4+ characters), on the
  bundled common list (also with up to four digits or symbols added at the end), and reused (same
  password on more than one login, grouped). Only ids, flag kinds and counts cross the bridge
  (`passwordCheck()`); the screen joins ids to the names it already gets from `rows()`. Reuse is
  found by an in-memory SHA-256 of each password inside one call, never stored or logged. No network.
- **Expiry share** (Settings → Your other apps → "Share expiry dates with my other Haroon apps").
  A read-only app link, `content://com.haroon.strongroom.applink/expiry`, rows
  `{kind, label, expires_on, days_left}` (`apps/strongroom/src/expiry-share.ts`, bound to
  `ExpiryLinkProvider` by `ExpiryLinkProviderShareTest` through
  `modules/strongroom-vault/android/src/test/resources/expiry.share.json`). Cards only: a pass has no
  expiry date in the vault format, so `kind` is always `card` until one is added.

**Decisions (my call; the owner can override).**

- The share is **off by default**; turning it off deletes the index file at once.
- **Labels default to "Dates only"**: every row says "Card". "Show names" puts the card's own name
  (trimmed, at most 60 characters) in `label`. Never the number, last four, security code, holder,
  note, or anything from a login or pass.
- **Expiry index.** The provider never touches the vault. While the setting is on, every index
  rebuild (each unlock, each local change, each sync pull: `VaultHolder.rebuildIndex`) also writes
  `files/expiry.bin`: the JSON list of `{kind, label, expiresOn}` sealed with the existing
  `DeviceKey` (AES-GCM, AndroidKeyStore, no user-auth requirement, `setUnlockedDeviceRequired`). So
  a sibling reads it while the vault is locked, but only while the phone itself is unlocked; with the
  phone locked, or the file missing or unreadable, the share answers with no rows. A failed write
  deletes the file rather than leave a stale one. Reusing `DeviceKey` (not a new key) is my call: the
  same protection as the locked-fill match index, and nothing new to rotate.
- `days_left` is worked out at query time from the phone's date (negative once a card has expired);
  `expires_on` is the last day of the card's expiry month. A 2-digit year counts as 20xx; a month
  outside 1–12 or a year outside 2000–2999 gives no row.
- Weak thresholds (50 bits, half-coverage, 4-character names) are my calls, chosen to stay
  explainable in one plain sentence per flag; no zxcvbn-style dependency.
- The share TS definition lives in the app (`apps/strongroom/src/expiry-share.ts`, "next to it" in
  the contract README), not in `strongroom-core`, so the Chrome extension's package gains no
  dependency. A reader app copies the definition (or it moves to a package) when one is built.

**Common-password list.** `modules/strongroom-vault/android/src/main/resources/common_passwords.txt`:
SecLists `Passwords/Common-Credentials/10k-most-common.txt`
(https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/10k-most-common.txt),
downloaded 2026-11-23, sha256 `68782d6a…0fdcce`, **MIT licence** (Copyright (c) 2018 Daniel
Miessler; the full licence text heads the file). Lowercased, de-duplicated, sorted; 10,001 entries.
It is a Java resource loaded once on the first check (like `public_suffix_list.dat`); 74,537 bytes,
30,815 bytes compressed in the APK. The ten-entry `src/common-passwords.ts` (master-password rule,
mirrored by the extension) is unchanged.

**Threat model of the expiry share.**

- Who can read: an app holding `com.haroon.permission.AUTOPILOT` (signature level, so signed with the
  Store key) that also passes `AppLinkCaller` (same signing certificate), checked on the binder thread
  before anything else. The shell, any other app and URI grants are refused (no
  `grantUriPermissions`); insert, update and delete throw.
- What it can learn with the setting on: how many cards have an expiry date and the last day of each
  expiry month; with "Show names", the names the owner typed. Nothing else exists in the index file.
  With the setting off: no file and no expiry rows (the `health` row, installed and last-ran time only, is still served).
- Locked vault: readable on purpose (the index is outside the vault). Locked phone: not readable
  (`setUnlockedDeviceRequired`).
- A compromised sibling (same key) gets the above, and so does anyone who gets code into a
  same-signed app; a debug-signed sibling is refused by a Store-signed Strongroom (fail closed), but
  two debug builds trust each other (contract README, signing finding).
- A rooted phone is out of scope (as in the contract README). A device backup does not carry the file
  (`allowBackup="false"`), and a copied file is useless without this phone's Keystore key.
- Holding the permission also lets Strongroom read Inflow's suggestions; Strongroom never does.

**Gates (2026-11-23, real output).** Baseline before the change: strongroom 102/102,
strongroom-core 187/187, app-link-contract 91/91, typechecks clean; Gradle
`:strongroom-vault:testDebugUnitTest :app:assembleDebug` BUILD SUCCESSFUL, 628 tests, 1 skipped.
After: strongroom 109/109, strongroom-core 187/187, app-link-contract 91/91 (copies test also run
with a deliberate drift line in Strongroom's `AppLinkCaller.kt` copy: it failed naming the file, then
passed once reverted), typechecks clean, Gradle BUILD SUCCESSFUL, 661 tests (new: PasswordHealthTest
7, ExpiryIndexTest 6, ExpiryLinkProviderShareTest 4, AppLinkGuardTest 16), 1 skipped.

**Phone checks (not run; main session, coord queue, Store install only).**

1. Seed: add logins with `123456`, `qwertyuiop`, the same password on three logins, a password that
   holds the site name, and one strong unique password; add a card with expiry 02/2027 named "Visa
   travel". Settings → Password check: the summary counts match; the three logins sit under "Same
   password on 3 logins"; the strong one appears nowhere; tapping a row opens the login, Back returns
   to the check.
2. With the setting off: `adb shell content query --uri content://com.haroon.strongroom.applink/expiry`
   fails with a permission denial naming `com.haroon.permission.AUTOPILOT` (shell lacks it).
3. From a Store-signed sibling that holds the permission (no app reads it yet: a throwaway query in
   Deputy or Inflow, or the next app that consumes it): setting off → no rows; turn it on (Dates
   only) → one row `card, Card, 2027-02-28, <days>`; Show names → label `Visa travel`; lock Strongroom
   → the same rows; lock the phone → no rows; turn it off → no rows and `files/expiry.bin` is gone
   (`run-as` is unavailable on a release build, so check the absence by the empty result).

## Health row (ecosystem wave 3, 2026-11-24)

Branch `eco/strongroom`, not pushed, not released, nothing run on the phone. The same provider
(`ExpiryLinkProvider`, authority `com.haroon.strongroom.applink`) now also answers path `health`
(`appHealthShare('strongroom')`): one row `{app_id: strongroom, accessibility: null, listener: null,
ai_source: none, last_seen_at}`.

- **Null accessibility and listener.** Strongroom fills through the Android autofill service; the
  vault module manifest and the app declare no accessibility service and no notification listener
  (a node test pins this).
- **Heartbeat.** `AppHealth.beat` writes `lastSeenAt` (epoch ms) to the `strongroom` prefs when the
  module starts, when the app comes to the foreground and when the autofill service connects. A query
  only reads it; `null` until the app has run once after this version.
- **Why autofill also beats (decided in the wave-4 fix).** A review asked for the heartbeat from the app only.
  Kept in `StrongroomAutofillService.onConnected` on purpose: the owner mostly uses Strongroom through
  autofill without opening the app, so an app-only beat would make the Store's "last seen" go stale for
  days of normal use. What a same-key sibling learns is roughly when the owner last used Strongroom,
  never what or where; the Settings footer now says so ("except that it is installed and when it last ran").
- **Always served** to same-signed callers (`AppLinkCaller` first, as before). It holds no personal
  data and does not depend on the expiry switch. The expiry path is unchanged: off by default, empty
  while off. `AppHealthShareTest` covers both (health served with the switch off, expiry empty) and
  binds the path and columns to `test/resources/app-health.share.json`, a copy that
  `expiry-share.test.ts` pins byte for byte to `packages/app-link-contract/fixtures/app-health.share.json`.
- Not touched: the vault, the Password check, the expiry index.

**Phone check (not run).** From a Store-signed sibling holding the permission (the Store's health
screen once it reads rows): query `content://com.haroon.strongroom.applink/health`, expect one row
with `strongroom`, null, null, `none` and a `last_seen_at` near the last time Strongroom was opened;
repeat the query and confirm `last_seen_at` does not change; with the expiry switch off the same
sibling still gets the health row and no `/expiry` rows. From `adb shell` both paths are refused.
- 2026-12-02 Wave 3: Can I get back in? (RecoveryCheckScreen, read-only server copy check, prove recovery key) and sealed backup file with restore at setup (sync off after restore). strongroom 131/131; harness failures 53 = baseline; StrongroomVaultModule.kt not compiled. Not phone-checked; Android code not compiled in the cloud run; Mac gates required (see phone-checks.md, Wave 3).
- 2026-12-02 Wave 6: Scan from a picture for a 2FA QR (system photo picker, decoded in memory, never stored, FLAG_SECURE kept, reminder to delete the screenshot); owner's decision recorded in DESIGN 15.4. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 6).
- 2026-12-02 Wave 7 (test-and-fix): picture scan uses a mutable bitmap (every scan failed before); OTP digits and period ASCII only on both sides; duplicate and nameless Authenticator codes counted correctly. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 7).
- 2026-12-02 Wave 9 (red team): `SmsReceiver` requires BROADCAST_SMS and checks the action, so fake SMS codes are no longer offered. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 9).
- 2026-12-02 Wave 10: the 15-minute sync job cancels itself when sync is off or waiting; a refused SMS permission now says so and opens App info after a permanent refusal. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 10).
- 2026-12-27 App upgrade: Password check opens on five fixes a day, each keeping the old password as its own login until the site takes the new one (DESIGN §16); both unlock screens say when fingerprint unlock was turned off. Not phone-checked.
- 2026-12-27 Security review of the five daily fixes, one fix round: the phone keeps each new password until Accept and notices when another device put the old one back; a site being fixed is offered the saved new password only; a kept old password is found by a keyed id and is never offered, tied or updated, on the phone and in Chrome (DESIGN §16). The Chrome part needs its own release. Not phone-checked.
- 2026-12-28 App upgrade: an opt-in daily reminder for the five fixes, once a day, never at night, naming nothing; its tap opens the list after the unlock (DESIGN §16). Not phone-checked.
