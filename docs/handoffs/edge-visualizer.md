# Edge visualizer (own Muviz Edge equivalent) — handoff

## Resume prompt
(2026-11-18) Work only in the worktree ~/Documents/apps-hub-wt/halo (branch `halo`). Read this file completely first,
then docs/handoffs/halo-sdd-ledger.md (task-by-task log; tasks marked complete are done), the approved designs
docs/superpowers/specs/2026-11-17-edge-visualizer-design.md (§13 = phone results) and
docs/superpowers/specs/2026-11-17-halo-stages-3-5-design.md, and the approved plan
docs/superpowers/plans/2026-11-17-halo-stages-3-5.md. Trust the verified facts; do not redo them. Follow the handoff
contract in ~/.claude/CLAUDE.md and execute with cd-engineering-tools:parallel-agents-coord (agent per task, briefs in
.sdd/, filelock for shared files, reviews). Releases: `pnpm release halo` is pre-approved — run it from the detached
worktree ~/Documents/apps-hub-wt/halo-release after `git -C ../halo-release checkout --detach <sha>`, then re-fetch
manifest.json and check nothing clobbered it. Store releases need the owner's go. Phone: claim
device:<phone-serial> with coord, install only through the Store app on the phone. Continue from
"Current state + next step".

## Goal and fixed constraints
- The owner wants their own Android app that does what Muviz Edge (com.sparkine.muvizedge 2.1.5.1) does, for personal use, with no third-party app.
- Original code and art: learn the mechanisms from the APK, never copy its decompiled code, assets or name.
- v1 scope (owner, 2026-11-17): edge lights to music, album-art colours, notification edge flash, AOD screen.
- Lives in apps-hub, shipped via the private Store (owner, 2026-11-17). Kotlin owns services/overlay/visualizer; RN renders settings with @apps-hub/ui (Deputy/Strongroom pattern). Android only.
- No ads, analytics, billing, Firebase or Play Services (AGENTS.md FOSS rule).
- Test phone is HyperOS (Xiaomi phone): owner enables special permissions; Autostart needed (see memory hyperos-accessibility-setup).

## Verified facts (from the pulled APK, 2026-11-17)
APK copy: scratchpad only (not committed). Manifest dump via aapt2 `dump xmltree`, strings via `aapt2 dump resources`.
- minSdk 32, targetSdk 36. App code is wrapped by pairip (com.pairip.application.Application) — decompiling its logic is not useful; the manifest + strings + API refs are enough.
- Audio: `android.media.audiofx.Visualizer` (global mix, session 0). Permissions RECORD_AUDIO + MODIFY_AUDIO_SETTINGS. No MediaProjection / AudioPlaybackCapture referenced in dex.
  Fallback "Random mode" when an app yields no FFT data. Ships res/raw/workaround_1min.mp3 (likely silent keep-alive; not verified).
  Error copy: "Unable to access Audio FX layers ... Disable other music visualizers" → only one Visualizer client works reliably.
- Drawing: TYPE_APPLICATION_OVERLAY via SYSTEM_ALERT_WINDOW (no AccessibilityService). Uses DisplayCutout + getRoundedCorner; has a manual "Define Screen Edges" screen and "Roundness" setting.
- Service: `service.AppService` foregroundServiceType=mediaPlayback (FOREGROUND_SERVICE_MEDIA_PLAYBACK), BootReceiver (BOOT_COMPLETED, QUICKBOOT_POWERON), WAKE_LOCK.
- Media + notifications: `AppNotificationListener` (NotificationListenerService) + MediaSessionManager/MediaController/PlaybackState → playing app, state, album art.
- Tiles: OverlayTileService and AODTileService (Quick Settings).
- Per-app/conditions: PACKAGE_USAGE_STATS (hide over selected apps, fullscreen, landscape), READ_PHONE_STATE (disable during calls), battery saver, proximity "Pocket mode".
- Features by string: Edge lights 24 patterns in groups Lights/Lines/Particles/Waves (names e.g. Side Waves, Bars Around, Fire Dance, Snow Particles); options colours 1-4, thickness, speed, spread, glow, padding, roundness, mirrored/clockwise.
  Music overlay with controls. AOD: 15 clock styles, music, notifications, burn-in pixel shift, pocket mode, timeout, off schedule, "while charging"/"on music" triggers, double tap to wake.
  Colours: palettes, fetch from album art, from wallpaper. Dim background, custom background image.
- Dropped on purpose: AdMob, Firebase, Play billing, license check.

## Decisions made
- 2026-11-17: scope widened by owner to "a complete app replica" = full Muviz Edge feature parity (own code, art, name).
- 2026-11-17: approach A picked by owner: Android 2D Canvas drawing in Kotlin; any single pattern over budget may move to an AGSL shader later.
- Builder calls (in the design, owner can veto): name Halo / com.haroon.halo / apps/halo / module halo-engine / release id + brand key `halo`;
  live preview = the real overlay over the settings screen; 5 stages (spike, edge lights, flash+rules, AOD, extras);
  calls detected via AudioManager mode listener (no READ_PHONE_STATE).
- 2026-11-17 owner: may `pnpm release halo` without asking each time (tell owner each time; Halo only).
- 2026-11-17 owner: may force-stop Muviz (data kept) before audio tests while holding the device claim.
- 2026-11-17 owner: wants stages 3-5 widened (AOD with any timeout incl. never, faces + themes, notification customisation, extras); kept every proposed item; picked approach A (native Kotlin AOD) and order notifications → AOD → extras. Design: docs/superpowers/specs/2026-11-17-halo-stages-3-5-design.md (awaiting approval).
- Builder calls after builder check: spike failure = stop and ask owner; stage 2 and 4 ship in two batches;
  emulator for fast rounds, phone only via Store; `halo` joins apps.ts at stage 1.

## File map
- docs/handoffs/edge-visualizer.md (this file)
- docs/superpowers/specs/2026-11-17-edge-visualizer-design.md (design, APPROVED 2026-11-17)
- docs/superpowers/plans/2026-11-17-halo.md (plan for stages 1-2; stages 3-5 get a plan after the spike)
- Worktree: ~/Documents/apps-hub-wt/halo, branch `halo` (off main 226a947)
- Phone serial for coord: run `adb shell getprop ro.serialno` (phone runs Android 16).

## Session log
- 2026-11-17: pulled APK, mapped mechanisms and features (above). Owner chose v1 scope and apps-hub. Brainstorming started; owner asked for a new-chat prompt to start building.

## Session log (cont.)
- 2026-11-18 (session 3): read handoff/ledger/plan; Task 4.1 brief written (.sdd/task-4.1-brief.md), implementer dispatched (sonnet, base 0efbbf9).
- Task 4.1 complete (1ae0888; app-open restart, aod/themes settings, AodPolicy). Task 4.2 dispatched (opus, brief .sdd/task-4.2-brief.md); session restart interrupted it with WIP uncommitted (DrawList text op, FaceView, BurnIn, Face/Faces, faces/, tests, temporary FaceDebugActivity), resumed the same agent by SendMessage.
- Task 4.2 complete (1c10ae0: text op, BurnIn, Face API, FaceView, 3 faces). Tasks 4.3 (t43, opus) + 4.5 (t45, sonnet) dispatched in parallel (briefs .sdd/task-4.3-brief.md, .sdd/task-4.5-brief.md; t45 commits core/Themes.kt first; shared files under filelock). Task 4.5 complete (8a4a41b, bbc6fd8, 31833ce). Task 4.4 wave dispatched (f1-f4, sonnet, brief .sdd/task-4.4-brief.md, Faces.kt under filelock, no emulator; afterwards: controller sets FacesTest count to 15 and one visual contact-sheet pass). Task 4.3 complete (fb6719f, 3800370, f48247a: real always-on screen, preview activity, wake). Task 4.6 dispatched (t46, sonnet, brief .sdd/task-4.6-brief.md; adds module listFaces + renderFaceThumb) in parallel with the 4.4 wave. Remaining after those: controller sets FacesTest count 15 + contact-sheet visual pass, then 4.7 (review wave incl. security re-check, 0.5.0 release from halo-release, phone check with owner). Task 4.4 complete (all 15 faces; 9c5a524, f81a1e2, 68748dc, 20eac6d, 3ddb6ce; JVM 123/123). Task 4.6 complete (dd79fe7; TS 87/87; Always-on + Theme screens). Contact sheets viewed: all 15 faces fine; fix-wave items: big-hour/typewriter hug the right edge at M/L, big-hour L = M. Task 4.7 step 1: reviews done over 0efbbf9..dd79fe7 (findings + rulings in the ledger under "Task 4.7"); TWO fix agents running (fixa opus = always-on lifecycle/privacy, fixb sonnet = codec/theme/preview/face margins; briefs .sdd/task-4.7-fixA-brief.md, -fixB-brief.md). If a restart interrupts: git status, `filelock status`, resume each by SendMessage. Next: controller checks, scoped re-review of fixA (lock-screen paths, opus), then controller re-checks, version 0.5.0, release from halo-release, verify manifest, then owner phone check (Step 2). If a session restart interrupts them: check git status for WIP, `filelock status`, resume each agent by SendMessage.
- 2026-11-18 (session 3 end): Task 4.7 step 1 done: reviews, fix wave (fixB 962d805, fixA e34588a), scoped re-review, version 0.5.0 (f90a5eb), `pnpm release halo` → Halo 7 published, manifest verified. Step 2 (phone check) waits for the owner. Handed off to a new chat.
- 2026-11-18 (session 2 end): stage 4 approved; handed off to a new chat to build it.
- 2026-11-17 (session 2): owner asked for full replica, picked approach A. Design doc written; builder check done and folded in; owner answered release + Muviz questions. Design approved; plan written.

## Current state + next step (2026-11-18, end of session 3)
Stage 4 is BUILT, reviewed and RELEASED: Halo 0.5.0 = versionCode 7 (commit f90a5eb on branch `halo`, released from
halo-release; manifest re-fetched: store 19, netlens 12, open-tunnel 16, pdf-editor 16, deputy 17, clipboard 9, strongroom 18,
design-editor 13, inflow 2, halo 7 — nothing clobbered). The owner has NOT installed 0.5.0 yet (Store build 7). Gates at HEAD:
JVM 136/136 (--rerun-tasks), TS 90/90, typecheck clean, assembleDebug OK. Nothing pushed.
What 0.5.0 contains: aod/themes settings, AodPolicy, restart-on-app-open fix (the 0.4.0 bug), 15 clock faces, themes + time slots,
background photo, real always-on screen (music card, icon row, edge lights, pocket, double tap, notification wake), Always-on + Theme
screens, tabs Home/Lights/Alerts/Always-on. Reviews: whole-stage review (opus) + security re-check (opus) + scoped re-review of the
fix: findings and rulings in docs/handoffs/halo-sdd-ledger.md under "Task 4.7".
Fixed on eco/halo (commit 0f60b826 on eco/halo; JVM-tested via AodScreen.clearCloseOnStop and AodScreen.markTimedOut, phone check not run): (m1) Home gesture
on the always-on screen then no unlock: AodActivity.onStop clears aodClose only while PowerManager.isInteractive, onResume sets it again, so the keyguard's
screen-off is no longer read as a power press; (m2) AodActivity.end() calls onTimedOut() only when not isFinishing and the keyguard is locked.
Also open: AOSP "Viewing full screen" hint may appear once (check HyperOS); AOD EdgeView also writes HaloService.frameP95Ms; photo refresh on
ThemeScreen after changing a photo was not checked on a device; reminder wake only compiled.
NEXT STEP 1 (owner present): phone check of 0.5.0 (Task 4.7 Step 2): claim device:<phone-serial> with coord, owner installs 0.5.0 via the
Store app; check each starter theme (night, pulse, glass, mono), Never stop for ~1 h (battery % before/after, burn-in movement visible),
pocket (ends after 3 s), power button on the always-on screen (turns it off), double tap, notification wake (incl. off hours), music card
controls, music trigger with lights off, time slot switch, Home-gesture case (m1) and lock-then-timeout case (m2), photo pick/remove. Record results in this file and the
spec §13; fix what fails (a 0.5.1) via parallel-agents-coord.
NEXT STEP 2: Stage 5 (extras, 0.6.0): only an outline exists (plan "Stage 5 — extras", 5.1-5.6: charging + low battery events, call glow,
Quick Settings tiles, music overlay, theme export/import incl. NaN-safe decode, battery-exemption prompt + boot polish). Write its detailed
plan first (same style as Stage 4 tasks: files, interfaces, tests named, review focus), get the owner's OK on the plan, then execute.
Phone claim: none held. Briefs live in .sdd/ (uncommitted on purpose).

## Previous state (session 1, superseded)
Owner asked for a new chat to start building. Already told to the owner and accepted without objection:
one Visualizer client at a time (they will uninstall Muviz once ours works); AOD is a black full-screen
lock-screen activity, not hardware AOD; HyperOS needs "Display pop-up windows while running in background" + Autostart.
Unanswered question put to the owner: which Muviz patterns/screens they use day to day and what they like about them
(drives which of our own patterns and clock styles come first).
Next step: ask that one question, then lay out approaches, write the design doc at
docs/superpowers/specs/2026-11-17-edge-visualizer-design.md, get approval, then superpowers:writing-plans, then build.
Open naming: app name, package (com.haroon.<name>), Store release id, @apps-hub/ui brand key — propose one, owner confirms.

## C6: progress ring on the pill (2026-11-23, branch eco/halo)
- What: while another app's ongoing notification carries progress, a ring around the camera hole in the folded pill fills
  with it (indeterminate: a short arc spins at about 15 fps, `ProgressRing.SPIN_FRAME_MS` = 66 ms, the same cap as the
  always-on edge). Open card unchanged: the existing progress card still shows title, app and bar.
- Model: `notch-island` `core/ProgressRing.kt` (JVM-tested in `ProgressRingTest`, 17 tests). Most recently updated wins
  (ties by key); max <= 0 ignored unless indeterminate; Halo's own, secret-visibility and not-ongoing notifications never
  ring; removal clears at once; a ring at 100% holds 2.5 s from when it got there, then clears, even if the notification
  stays or is removed. Fraction clamped to 0..1.
- Feed: `NotchFeed.ringPosted` in the one listener (HaloListener), no second listener. Hold expiry re-publishes via a
  main-thread Handler. Drawing: `android/RingView.kt`, redraws only when the whole-degree sweep, the spin state or the
  accent changes; the spin stops while the card is open (ring at alpha 0) and when the screen is off (no draws). Hidden
  during a call (the call timer owns the pill).
- Setting: `progressRing` (TS `src/island/settings.ts`, Kotlin `NotchSettings`), default ON (my call: the comparable
  progress and alarm cards default on; message peek is off only because it reads text). Switch "Progress ring" under
  the progress card switch in Island settings.
- Notification data (for Halo's AGENTS.md paragraph): for the ring, only while its switch is on, the listener reads the
  package name, isOngoing, whether visibility is secret, the post time, the notification key and EXTRA_PROGRESS,
  EXTRA_PROGRESS_MAX and EXTRA_PROGRESS_INDETERMINATE; kept in memory only, never text. The ring shows a fraction only,
  so it obeys the lock-screen text rule; secret notifications never ring.
- Not checked on the phone: ring position around the real hole (the cutout rect's vertical centre is assumed to be the
  hole's centre), look on the tinted pill, indeterminate spin cost. Steps: start a Design Editor export (or any app's
  download), watch the folded pill while unlocked and on the lock screen; let it finish (100% holds ~2.5 s then clears);
  open the card (ring hides); turn off "Progress ring" (ring gone).

## P3: other apps on the edge and the always-on screen (2026-11-24, branch eco/halo)
- What: Autopilot stage 2 (Halo side), B1 briefing rows and the B4 red pulse. A new "Your other apps" screen (Home tab) holds six
  switches, all OFF by default (`links` in the settings document, TS `settings.ts` and Kotlin `Settings.kt`, fixture cases added):
  red pulse (`shieldPulse`), waiting pulse (`waitingPulse`), waiting on the always-on screen (`waitingAod`), waiting bubble
  (`bubble`), briefing on the always-on screen (`briefing`), private briefing lines (`briefingPrivate`, shown only while briefing is on).
- Reads (only for switches that are on; `android/Links.kt`, ContentResolver on a background thread, 2 s timeout per share, any
  failure = no data): TunnelWall `shield` + its `health` row (red pulse), HomeNet `new_devices` (red pulse), HomeNet `who_is_home`
  (count only, only with the private switch), Inflow `suggestions` + Deputy `waiting` (waiting pulse, row, bubble), Inflow `briefing`.
  Readers are pure and tolerant (`core/LinkShares.kt`: bad rows skipped, extra columns ignored, maxRows cap, text cleaned of control
  and direction characters and cut to 60). Share definitions live in a test-only TS module (`src/__tests__/link-shares.ts`, copied
  from the owner branches) bound to `modules/halo-engine/fixtures/link-shares.json`, which `LinkSharesTest` reads; sample rows in
  `fixtures/link-rows.sample.json` (valid, invalid, bad flags) are run by both sides. `@apps-hub/app-link-contract` is a devDependency
  only, so Metro never resolves it.
- Inflow `briefing` column: the brief said `private`, but `defineShare` refuses that name, so Halo reads `personal` (my call; Inflow's
  P2 must use the same name or tell Halo). Inflow has not declared the share on eco/inflow yet.
- AppLinkTarget (2026-11-24, replaces `ProviderTrust`): `applink/AppLinkTarget.kt` (canonical copy, `SiblingPackages`) and its test are copied in;
  `core/ShareOwners.kt` maps each share authority to its `SiblingPackages` owner (HomeNet, TunnelWall, Deputy, Inflow) and `Links.query` calls
  `AppLinkTarget.trustedProvider(ctx, authority, owner)` before every query through `ShareOwners.read` (the trust check is a parameter, so
  `ShareOwnersTest` feeds it Spoofed, NotInstalled and unknown-authority decisions). The waiting bubble calls
  `AppLinkTarget.trustedActivity(ctx, launchIntent, requireLinkPermission = false)` before it opens Inflow or Deputy (a launcher activity is not a link
  action); false does nothing, like the old quiet failure. No `<queries>`: Halo holds QUERY_ALL_PACKAGES.
- When Halo re-reads (`core/LinkTiming.kt` RereadGate): a CHANGED ping reads 5 s after the first ping of a burst; app open (getStatus)
  and service start read at once; never two reads within a minute; the always-on screen re-reads only data older than 15 minutes when
  it opens (my call: this replaces a 15-minute worker, so there is no timer and no wake-up).
- CHANGED receiver: `android/ChangedReceiver.kt`, exported, `android:permission` AUTOPILOT, action only, reads no extras (JVM test reads
  its source); module manifest declares the signature `<permission>` and `<uses-permission>`.
- Surfaces (pure decisions in `core/LinkSurfaces.kt`, timing in `core/LinkTiming.kt`):
  - Red pulse (edge, not the pill; my call: the edge flash path already honours the hide rules, the always-on edge and quiet hours):
    Shields on AND (untrusted network that is fresh OR an unacknowledged HomeNet device first seen in the last 24 h). Fresh = TunnelWall's
    `since` or its health `last_seen_at` within 2 h and not more than 5 min in the future (my calls); stale = quiet. Red #EF4444, at
    once then every 5 min while true.
  - Waiting pulse: amber #F5A524 every 10 min while anything waits (Inflow suggestions in state waiting and not expired; Deputy
    `waiting_for_ok` not past its time, and `draft`; Deputy `scheduled` rows do not count: they need no one, my call). Red goes first.
    Both pulses skip quiet hours and a dark screen, and run without the notification-flash switch (`HaloService.pulse`).
  - Always-on rows (`AodContent`, model `LinkSurfaces.aod(snapshot, links, locked, now)`). Lock screen fails CLOSED (security finding,
    replaces the first build's money regex, which failed open and is removed): while locked (the real always-on screen always counts
    as locked; the in-app preview reads `KeyguardManager.isKeyguardLocked`) Halo shows only its own phrases built from counts:
    "1 thing is waiting" / "N things are waiting" and "Briefing ready" (only when a non-private line exists). No text column from
    another app (Inflow titles and briefing lines, Deputy labels, HomeNet names) ever reaches the locked screen, and the private switch
    does not change that. Unlocked (preview): the count, up to 3 titles, "Briefing" plus up to 4 lines; private lines (medicine, steps)
    and the people-at-home count only with "Show private briefing lines" (off by default), names never. `LinkSurfacesTest` runs every
    switch combination locked and unlocked against hostile lines ("Pay Ali rupees 4,200", no-break and figure spaces, names, a
    direction override) and proves no source text reaches the locked output. Practical effect: the always-on screen shows counts only.
  - Bubble (`android/WaitingBubble.kt`): a 48 dp touchable overlay with the count only, draggable; a tap opens Inflow when one of its
    suggestions waits, else Deputy. No list, no Run or Skip in Halo (my call: Halo stays a reader and never writes to Inflow or starts a
    Deputy run; Run and Skip stay in Inflow). Position kept in memory only.
  - Daily digest: Inflow's job (spec 8.4), nothing in Halo.
- Health row: `HaloLinkProvider` on `com.haroon.halo.applink`, path `health`, exported, read/write permission AUTOPILOT,
  `AppLinkCaller.allowed` first; canonical guard copies in `applink/` (copies.test passes). accessibility = Notch service in
  Settings.Secure `enabled_accessibility_services` (`serviceEnabled`, full or short form), listener =
  `isNotificationListenerAccessGranted(HaloListener)`, ai_source `none`, `last_seen_at` = heartbeat written on service start and app
  open (SharedPreferences `applink`); a query never writes. `HaloHealthTest` binds it to `app-health.share.json`.
- Battery: no new loops; the pulse timer exists only while a pulse is wanted; the always-on rows redraw only when the snapshot changes.
- Gates (2026-11-24): halo-engine JVM 206 (165), notch-island 128 (127), assembleDebug ok, merged manifest `auditManifest` = [];
  halo ts 137 (127), typecheck clean, app-link-contract 133. Mutations checked: private filter, freshness, receiver extras, settle
  time, guard copy drift, share fixture drift, the provider signer check and the locked gate all fail their tests.
- Fix wave 2026-11-25 (branch fix/halo): the re-read gate wiring is now testable. `RereadSlot` (core/LinkTiming.kt) owns the posted read; `Links.stop()` (service ends) and `Links.clear()` (every link switch off) both call `slot.cancel()`, which removes the posted read and frees the gate (the audit's two `gate.cancel()` calls; neither is about an untrusted read). JVM tests in `LinkTimingTest`, source pin in `links.test.ts`. The private-lines switch now reads "Show private briefing lines in the preview" (the always-on screen shows counts only). Still phone-only: that `Links.stop` runs from `HaloService.onDestroy` and `Links.clear` from the settings write (item 1 below covers the switches-off case).
- Not checked on the phone (needs Store-signed builds of Halo, TunnelWall, HomeNet, Inflow and Deputy; debug builds refuse each other):
  1. Halo: with every switch in Your other apps off, the Diagnostics event log shows no `links read` line; turn one on and one appears.
  2. TunnelWall Shields on, join a Wi-Fi not in the trusted list: within ~5 s of its ping the edge pulses red, again after 5 min;
     join a trusted Wi-Fi: the pulse stops. Force-stop TunnelWall on an untrusted network and wait 2 h: the pulse stops.
  3. HomeNet: let its background check find a new device: red pulse; mark it as yours: stops after the next ping.
  4. Inflow with a waiting suggestion: amber pulse every 10 min, the bubble shows the count; tap opens Inflow; drag moves it.
  5. Always-on screen with waiting and briefing on: only "N things are waiting" and "Briefing ready", never a title, line or name,
     whatever the private switch says. Preview from Halo (unlocked): titles and lines; medicine and steps only with the private switch.
  6. `adb shell content query --uri content://com.haroon.halo.applink/health` must fail with a permission denial; the Store's
     health screen shows Halo's row (accessibility, listener, last seen).
  7. `adb shell am broadcast -a com.haroon.autopilot.CHANGED -p com.haroon.halo` must be refused (shell lacks the permission).

- 2026-12-02 Wave 1: Notch shows "On, but stopped" when switched on in Accessibility but not running. Gates: halo 142/142. Not phone-checked; Android code not compiled in the cloud run, Mac gates required.

- 2026-12-02 Wave 4: Settings and themes file (link switches never imported on); the audio tap rests while the screen is off; the Notch card's waiting and briefing lines show only while unlocked, with a 500 ms lock check. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 4).
- 2026-12-02 Wave 6: two Quick Settings tiles (Edge lights, Always-on screen) that flip the stored switches. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 6).
- 2026-12-02 Wave 7 (test-and-fix): Notch honours the owner's channel lock-screen setting; peeks and progress cards clear on lock; clock-back and time-zone fixes; invisible characters stripped. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 7).
- 2026-12-02 Wave 9 (red team): `BootReceiver` checks the action before logging; one wiring test covers every exported receiver. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 9).
- 2026-12-02 Wave 10: `probe.log` holds no app names and the older log is deleted once (`probe.log.wiped-v2`). Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 10).

## Staying on (2026-12-27, branch up/halo)
Cause of "off for two and a half hours": `HaloService.onStartCommand` always returned `START_NOT_STICKY`, so Android never re-created it.
- **Android's rules, with the source.** `Service.START_STICKY` (reference): re-created with a null intent, and the Android 12 limit on starts from the
  background "doesn't impact restarts of a sticky foreground service". A start from the listener or a job is a background start: allowed here only while
  battery use is unrestricted (guide "Restrictions on starting a foreground service from the background"; since Android 15 the overlay permission counts
  only with a visible window). A boot start may not be `mediaPlayback` (Android 15 changes), so every start without the person uses `specialUse`.
  Memory warnings (`onTrimMemory` running levels) do not reach apps on Android 14 to 17, so memory is freed at known quiet moments instead.
- **HyperOS.** Android's documents say nothing about Autostart, and an app cannot read it. Measured here earlier: start after boot works with it on.
- **How it comes back:** Android's own restart, the notification listener, phone start, an app update, and a check every 15 minutes (`ComebackJob`), all
  through `core/Comeback.kt`: at most 5 starts an hour without the person. Refused, over the limit, or closed by the person in the system: one quiet "Halo
  has stopped" notice. One "user requested" end since the person last switched Halo on (or opened the app) outweighs every later end, and is remembered.
- **Tiles** say "On" only while Halo runs; "Stopped" when only the switch is on, and a tap then starts it.
- **Stop is kept** (`halo_run` preferences) until Start, Restart Halo, "Turn on" or turning on a switch; before, a new process forgot it.
- **Memory:** the lights window gives its surface back while nothing moves, a rule hides it or the screen is dark (`core/OverlayPower.kt`); React Native
  loads only when the app's screen opens, and is freed when that screen is closed for good (swiped away in Recents). **Back and Home do not free it:**
  since Android 12 Back only moves the app to the background, and Android asks apps not to finish the screen there (behaviour changes, "Root launcher
  activities are no longer finished on Back press"), so freeing on Back would mean a full reload at every reopen. Nothing measured on the phone yet.
- **Style pictures:** `core/PatternSample.kt` plus `FacePreview.renderStyle`, drawn into the cache folder; no picture files in the app.

## Faces made in Design Editor (2026-12-29, branch bl/aod)
- A theme with face `design` has `Theme.design` (`core/FaceDesign.kt`, `settings.ts`): up to eight live parts (time, date, battery, icons) as page fractions. Its picture is
  the theme's photo file, so Delete with Undo, backup and restore need nothing of their own. Without the picture the parts stay; without `design` it draws Big digits.
- `FaceView` draws the picture and `core/faces/DesignFace.kt` the text under one burn-in shift, full screen; the icon row sits at its part and moves along. Not in
  `Faces.all`, so the face grid never offers it.
- It arrives through `AddFaceActivity` (`com.haroon.halo.action.ADD_FACE`; format in `packages/app-link-contract/README.md`). Nothing is saved before Add or Add and use.
- Theme photos drift with the clock now, drawn a little larger so no edge shows (`BurnIn.cover`).
- Not seen on the phone yet. Release Halo before Design Editor.

## Owner's list of 2026-12-29 (branch bl/halo), not on the phone yet
- **Themes:** each row on the Screen tab has a three-dot menu with Edit and Delete. Undo for 5 s; the theme, its time slots and `bg/<id>.jpg` go only
  after that. Leaving Halo during those seconds keeps the theme until Halo is open again (nothing is half deleted). `update()` also takes a function of
  the newest settings, for a change that ends later than its tap.
- **The Notch goes off by itself.** Seen on the phone: `LockScreenClean` (reason 10, any sub-reason) and `OneKeyClean` (reason 13) close Halo, and the last
  writer of `enabled_accessibility_services` was Xiaomi's Screenshot app while Halo was alive. Which one drops the Notch is not proven. Halo never writes that list.
  `NotchSwitch` (rule) and `NotchWatch` (glue) in notch-island: the setting is watched while Halo runs and looked at on every start; off for 5 s after it was
  on gives one notice and a notice on Home ("Turn on", "Keep it off"). The probe log says when the list changed, how many others left or joined, and
  Halo's newest end. The health row is null for a Notch left off, 0 only for one that went off: **Halo must reach the phone before the new Store**, because
  Halo 16 sends 0 for both.
- **Comeback:** neither clean-up counts as closed by the person any more.
- **Battery page, phase 1** of `docs/superpowers/specs/2026-12-27-battery-manager-design.md`. Rules `core/Battery.kt`, receiver `BatteryWatch` in `HaloService` (runs with the
  lights off, no timer, no wake lock), `battery.db` (charges 90 days, one line of totals a day for two years), sums and words `src/battery.ts`. Off until switched
  on. Single level readings are not stored: the totals are added up as they come. Battery settings are not in the settings file; an import keeps the phone's.
  `DUMP` and `BATTERY_STATS` are declared for "Check battery access" only.

## Ready-made themes (2026-12-29, branch bl/aod), not on the phone yet
- `core/ReadyThemes.kt` holds 20 themes in four groups. "Add theme" on the Screen tab opens them (`GalleryScreen.tsx`); adding one copies it into the person's list with its own
  id and a free name (`addReady`), so everything else treats it as any other theme. `STARTER_THEMES` is unchanged: it is read only when no theme is stored.
- Six faces are new: moon, book page, tall lines, handwritten, month, radio dial. The moon is counted from the date alone (`moonPhase`, at most about 14 hours off) and
  drawn as seen north of the equator. No shipped font has Eastern Arabic digits, so there is no such face.
- `ReadyThemesTest` paints every ready-made theme, and every face at its largest, with the real fonts (`Raster`, Java2D by reflection) and measures: under 15% lit, nothing
  off the screen while it drifts, no two alike. A new face or theme is covered by being in the list.
- Theme pictures in the app show the edge lights now, thicker than on the real screen.
