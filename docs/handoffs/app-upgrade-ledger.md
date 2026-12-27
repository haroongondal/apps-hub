# SDD ledger: plan docs/handoffs/app-upgrade.md

Run folder (not in git): `/Users/outsentia/Documents/apps-hub-wt/up-run` (rules.md, briefs/, gradle-turn, locks/, logs/).
Worktrees `apps-hub-wt/up-<lane>` on `up/<lane>`, all cut from `up/base` b6fa8e4d0 (origin/main 9f25eb086 plus the two handoffs).

## Conflict scan

| Lanes | Shared thing | Ruling |
|---|---|---|
| aihub, nexus (inflow, deputy, design) | `packages/ai-hub-client` error kinds | aihub commits the new kind first; nexus merges `up/aihub` for N2. Old clients read an unknown kind as provider-error |
| inflow, nexus | contract for several to-dos | inflow designs, the lead applies it on `up/base`, both merge it |
| nexus, pdf-editor-desktop | `packages/pdf-editor-engine` | nexus runs the desktop unit tests, never e2e |
| design, design-editor | `packages/media-core`, engine | design runs the desktop unit tests, never e2e |
| all | one Android build at a time | `gradle-turn` holds the lock and checks the disk |

## Rulings

- Ruling: the four owner questions were asked in text, not in a dialog. A dialog would stop the run. Cost if wrong: none.
- Owner decision, 2026-12-27 in chat: fix C2 (deleted clips return). It was parked before because main recorded "no fix" the same day. Brief:
  `briefs/clipboard-c2.md`. Sent to the clipboard implementer with the review's findings.
- Owner answers, 2026-12-27 in chat: clean the old worktrees (done: 342 Android `build` and `.gradle` folders, 10 to 40 GB free, git status unchanged);
  Jarvis reading Inflow and Nexus: decide with the design; captions: sound to Groq through AI hub is allowed, off by default; Nexus's false delete
  error: fix it (sent to nexus). Releases were not answered: the default holds, show everything first.
- Ruling: still one Android build at a time after the clean-up. Builds take about 30 s and the Mac has 16 GB of memory. Cost if wrong: short waits.
- Ruling: a to-do due at 23:59 is an all-day one; Inflow reminds that morning, not at 23:59 (found by nexus, sent to inflow).
- Deputy: an automatic check of the P2 commit found the start-screen gate looks only at the active window (split screen, chooser, failed launch). Sent back.
- Ruling: D2 songs are not downloaded; the lane builds the path and lists candidates to approve. Cost if wrong: one more step.
- Ruling: new AI hub error kind is named `dropped`, without an API version bump unless an old client breaks.

- Ruling: "Add all" is a new action ADD_TODOS (8c16d9603 on `up/base`), not more extras on ADD_TODO, because today's Inflow refuses unknown extras. Red
  until BOTH inflow and nexus are merged, and must be green in the final gate: two tests in app-link-contract `wiring.test.ts` ("each action is
  declared by exactly one activity", "every Kotlin copy of an action extras spec") and one in the Store ("the starters of each action").
  Cost if wrong: one unused action.
- Ruling: I1 changed from the plan. A total equal to the Money tab holds payments that `ASK_TXNS_WHERE` keeps from the AI (push notifications, kept-back
  apps and senders), so totals are never sent: the app writes the sentence, the AI at most says which total is meant. Found by the Jarvis design,
  checked in ItemSql.kt. Cost if wrong: plainer answers.
- Ruling: "AI hub on Deputy's blocked list" and "Strongroom's expiry list answers Inflow alone" wait for the owner (Jarvis questions); neither is in a lane.
- A network drop stopped halo, aihub, inflow, deputy and clipboard at about 17:45. Their unfinished work was looked at (nothing unexpected, nothing pushed)
  and all five were resumed with it.
- Battery facts were read once from the phone (claimed in coord, read-only, released). They are in `briefs/battery.md`.
- Ruling: Inflow's payment categories and reports keep sending the fields of every payment (owner's decision of 2026-11-17, inflow design line 295). "Totals never
  go to the AI" is about Ask AI only.
- Ruling: read-only in a money app refuses words that change something and sign-in words, because the owner asked for read-only access. Open for the owner: allow the
  exact labels Order history, Order book, Trade summary and the like (refused today), and whether answers from money apps stay in Deputy's History.
- Owner, 2026-12-27: yes to six CC0 songs from OpenGameArt. Downloaded to `up-run/songs` with SONGS.md, handed to the design lane.
- 2026-12-27: all 14 designs (12 additions, Jarvis, battery) sent to the owner in one document with a recommended answer for each question and a suggested build
  order: `up-run/designs/all-designs-2026-12-27.md` (not in git; the pages themselves are on the lane branches). Nothing is built before the owner's yes.
- OWNER APPROVED ALL 14 DESIGNS on 2026-12-27 ("All, your order", with the recommended answers in `all-designs-2026-12-27.md`). Order: (1) Inflow What was this
  for, Nexus signature, Clipboard saved texts, Strongroom reminder, Battery phase 1 in Halo; (2) Nexus quick notes, Nexus meeting review, Inflow shared and lent
  money, Inflow budgets; (3) Jarvis phase 1, Deputy morning round, Deputy My usual; (4) Nexus Ask anything, Design Editor captions. Building starts after the
  current fixes are released and checked on the phone.
- The owner's own answers for the approved designs (budget month, morning checks, usual orders) are personal: `up-run/private`, not in git.
- Owner, Deputy in money apps: read-only MAY open Order history, Trade summary and the like (exact labels). Answers from money apps STAY in History.
- Merged into `up/base` on 2026-12-27 without conflicts: aihub, homenet, store, tunnelwall, halo, clipboard, design, jarvis, battery, deputy. Trial merges of nexus,
  inflow and strongroom are clean too. Main has not moved.
- First whole run on the merged tree: types pass; 2,691 tests pass, 4 failed: the two expected link tests, and two release checks that wanted the new permissions
  and the song credit address listed in AGENTS.md and `network.test.ts` (done; tools/release 140/140). `pnpm test` stops at the first failure: use
  `pnpm -r --no-bail run test`. Apps that depend on `app-link-contract` were skipped because it failed, so the final run must show them.
- Docs pass merged (6bd32f890 AGENTS.md, d1de5a043 app-store.md), read by the lead. Nexus and Inflow changed a little after it: check their date rules once more.
- Android gate on the merged tree: `up-run/android-merged.sh` builds and tests each app in turn; results in `up-run/logs/android-merged.txt`.
  First eight apps at 151281495: all exit 0, 2,870 JVM tests passed, 5 skipped.
- All lanes are merged. The final run (`up-run/final.sh`) uses a clean detached worktree `apps-hub-wt/up-final`.

## Lanes

| Lane | Agent model | Started | State |
|---|---|---|---|
| aihub | opus | 2026-12-27 | A1 to A5 done fb15f1ba4..b0be0f2cc; ai-hub 34/34, client 20/20, hub JVM 241, client JVM 18, Android EXIT 0. Security review: fix first, 1 Important in code (a cancelled request is shown as a failure), 1 Important solved by release order, 2 older Minor. Round 2 done 96837d83e 11510bfa8 84c20c480 fe11182f5 (HTTP 413 as `too_large`), hub JVM 256. DONE, accepted by the re-review, on condition that Nexus maps `too-large` before AI hub is released |
| deputy | opus | 2026-12-27 | calendar 9db189c37, screens d86bfef71 4dfdbf525, P1 65bbb7fcd, P2 14cfe4b12 19d8bc6d6, designs 8 and 9; deputy 58/58, JVM 640, Android EXIT 0. Security review: gate sound, fix first, 2 Important (the notification can approve an event it cuts; one Back shows the old app), 4 Minor. Round 2 done 21e85760f..2a4544ba0, one more money app look-only 6e12beb9b; JVM 655. Round 3 done f90774c8f: read-only in money apps refuses Cancel, Modify, OK, Login and the like; JVM 664. Re-review: all six ADDRESSED; last gaps in read-only closed in round 4 (464c77da0..f7e05635a, SPEC 67ba5f8d0): switches, sliders and pickers, labels without letters, more words, the exact history pages; JVM 677. DONE, accepted. New permissions: READ_CALENDAR, WRITE_CALENDAR |
| design | opus | 2026-12-27 | D1 to D12 done dcc03ec26..d1c002bff, design page 6d07efc77; media-core 293, engine 90, mobile 198, desktop unit 29, JVM 438, Android EXIT 0. Review: fix first, 1 Important (a tapped point does not stay in view), 3 Minor; all fixed 7cbe7ceda f7beb1647 ed054b6af 7c1ece1ab. Songs 225509ccd, long reels repeat the song e16e4ba80. media-core 297, engine 90, mobile 205, desktop unit 29, JVM 441, Android EXIT 0. DONE, accepted. Parked: more templates (owner picks), the wait for a Freesound download. 667k tokens |
| inflow | opus | 2026-12-27 | all done 1cf6e90bf c244c307e c975e03c3 f8466d027 de52e77e2 1f4dc3bb0 4a0b4cc58, designs 1 to 3 f8338d42a 3e1c5f3eb; inflow 235/235, JVM 1250, Android EXIT 0. Review: totals sound, fix first, 4 Important (dates shown as sure, security alerts leave Important, amounts not computed can pass, names), 4 Minor. Round 2 done d9ebdf76e 07f9380fe fc2cf5b46 6431569c0 f434c15f5 49062cb00; inflow 236, JVM 1260, Android EXIT 0. Re-review: 7 of 8 ADDRESSED, 3 new Important (dates read as money, message questions refused, old alerts hide bills). Round 3 done 7d77a9fe1 3c4fc2a2f 38cec3f63 500c46c23 14b8d1857; inflow 236, JVM 1264. DONE, accepted, merged |
| nexus | opus | 2026-12-27 | all done 18bd2da20..4f3a96af6, designs 4 to 7 3667af5a3; mobile 424, knowledge 231, library 156, engine 93, Android EXIT 0. Review: fix first, 4 Important (dates shown as sure, old notes read as written today, a deleted scan page stays searchable, timeouts sent up to 15 times), 8 Minor. Round 2 done, 13 points, 1c0378987..f6de88d63, `too-large` mapped to "too long" (a77dc7a48); mobile 436, knowledge 240, library 156, engine 93, Android EXIT 0. Re-review: all 12 ADDRESSED, 3 new Important (asks too often, a retry can lose finished parts, an old due date stays). Round 3 done 9755d2968 5e88c3a5f 52e6afb92; mobile 437, knowledge 244, library 157; 17 sentences of the lead right. DONE, accepted, merged |
| homenet | sonnet | 2026-12-27 | DONE, accepted: 6fdfd62b1..50032ef5b. Review found 1 Important (removal by age) and it is fixed; core 477/477, netlens 25/25, Android EXIT 0; fixes read by the lead |
| strongroom | opus | 2026-12-27 | R1, R2 done, design 0cdeaadf9. Security review: fix first, 3 Important ways to lose a new password (autofill suggests another one; the kept record tied to the site; Chrome puts the old one back), id must be keyed before release, 2 Minor. Round 2 done 1388cc9bf b4b487425 585aef2d7 ca81b26d1 69147dbcb 8d9050982 823c3095b 873034597 23092ec4d, also in strongroom-extension and strongroom-core; app 167, core 240, extension 201, JVM 867. Re-review: all six ADDRESSED, 1 Important left (no safety copy after Accept), 3 Minor; closed in round 3 b9adf3363 53a14a3fa 7d4f287c6 f8f715cf3, app 169, JVM 880. DONE, accepted, merged. The extension needs its own release |
| jarvis | opus | 2026-12-27 | done: 3f1dbbc52 on `up/jarvis`, read by the lead, six owner questions. 457k tokens |
| halo | opus | 2026-12-27 | L1 4c45e3033 50f3c28f6 91be6ae78 1d83f5df7, L3 78ff5080b, docs 0db94286e; halo 166/166, engine JVM 339, notch JVM 144, Android EXIT 0. Review: fix first, 3 Important (returns after "Active apps" Stop; tiles say On while stopped; Back does not free the screen engine), 2 Minor. Round 2 done 6cb5801d6 b4758775c b405f0b29 b490057d5; engine JVM 349. DONE, accepted |
| battery | opus | 2026-12-27 | design done e4d823cd1, read by the lead: Halo recommended, four phases, seven owner questions. Checked on the phone since: apps can read a cycle count there |
| clipboard | opus | 2026-12-27 | C1, pause gap, review findings and C2 done: e0cd35971 56ccb3a4e e12d05bf6 12c6c2162 29a551277 502294c4f, design 05c4f5f42; clipboard 67/67, JVM 181 (3 skipped as before), Android EXIT 0. Re-review: all earlier findings and C2 ADDRESSED, 1 new Important (a delete can lose a copy not read yet). Round 3 done 9fcea0914; JVM 185. DONE, accepted |
| store | sonnet | 2026-12-27 | DONE, accepted: 85fac9e73..f78ed4b88. Review found 3 Important and 3 Minor; all fixed but one (below); store 102/102, Android EXIT 0; the sharing sentences read by the lead |
| tunnelwall | sonnet | 2026-12-27 | DONE, accepted: 628f8b0c7..6409486ff. Review found 1 Important, 2 Minor, all fixed; core 110/110, app 279/279, Android EXIT 0 (before the TS-only round); its AGENTS.md text updated on up/base |

## Needs the phone (collected from lanes)

- homenet: run Checks twice, no loss verdict from 1 or 2 lost, note the time. Reopen the app: saved list with its time, one row for old devices, "Your
  router". Scan with Wi-Fi off and a VPN on: an error and nothing saved. Wi-Fi on with TunnelWall connected: the scan works.
- clipboard (no `uiautomator dump`): 1. copy with Nexus's own Copy button, focus a field in Chrome, tap the bubble: the copy is first after the pins, the
  keyboard stays up, a tap pastes; note the delay. 2. The same in WhatsApp and one more app: text and cursor stay. 3. Copy in a never-save app, open the
  bubble elsewhere: nothing new. 4. Pause 10 minutes, copy with Nexus's button, resume, open: nothing new; copy again: it appears. 5. A code copied with
  an app's button: not in the bubble, a hidden row in the app. 6. Delete the newest clip in the bubble and reopen: it stays gone; Undo works. 7. Normal
  selection-menu Copy still saves in the background.
- homenet, more: with mobile data and Wi-Fi off and the hotspot on, a scan lists the connected clients (the interface name on HyperOS is unverified).
- store: a tap on "What's new" opens the whole note; "Check Autostart" shows until the steps were opened; real icons on the rows; no warning for Halo with the Notch off; the steps button opens the steps; each "Open" button opens its app.
- aihub: 1. long transcription from Nexus, leave Nexus: `dumpsys activity services com.haroon.aihub` shows `isForeground=true`, false after the answer (that
  Android allows this for a bound service is an assumption). 2. A request started while the caller is already behind still finishes. 3. Force-stop AI hub
  during a request: the app shows an error at once. 4. Wi-Fi off during a request: "connection lost". 5. After a restart, installed apps keep their
  names and show no Remove; remove the leftover test app. 6. The new screen in light, dark and large text.
- tunnelwall: tap connect with no server chosen: the count climbs and Cancel works in the middle. Connected: the reply time shows, and the picked server is
  near and answers fast.
- strongroom, with a throwaway login: 1. add a fingerprint, try to unlock: both unlock screens say it, still after reopening; turn it on again with the master
  password; cancel the prompt once. 2. Open site, make a password, close the app half way, reopen: "Not finished yet" lists it and both Copy buttons are
  right. 3. Accept one, go back on another; autofill never offers "(old password)" by itself. 4. While a new password waits, sign in with the old one and
  tap Update: the new one stays. 5. Skip one, look at the list the next day.

- deputy: scenarios 6, 7, 8, 10; first calendar event: Android's prompt, then one approval, delete the event, repeat with the permission refused; the answer
  card over another app, gone on the lock screen, back after unlock, Close works; "What's on this screen" still works; split screen: the other half is
  not mentioned; after a normal app opens, `look` still gives a picture.
- tunnelwall, more: tap while measuring, between tries and on the last try: each stops with no VPN left running.

- halo: 1. with Autostart on, then off, crash it (`am crash com.haroon.halo`) or wait for a low-memory close: it returns, or the notice shows within about 15
  minutes; the Diagnostics log says `comeback path=`. 2. Stop, restart the phone: stays off. 3. Swipe it away and reopen: the screen works. 4. Play, pause,
  screen off and on, rotate: the lights return. 5. `dumpsys meminfo` against version 14, idle and playing. 6. "Clear all" in Recents. 7. 24 style pictures.
  8. The Notch still works.

- clipboard round 2 (all 8 checks are in `clipboard-never-save.md` on its branch): copy two words, delete both one by one, reopen twice: neither returns; the same in
  the bubble. Chrome's Copy image twice, delete the row, reopen the app and the bubble: not back. Ordinary Copy still saves in the background.
- design: 1. Calm, Upbeat, Cinematic reels: no white or black frame between photos, no "making it again with plain cuts" line in the log. 2. Two upright
  clips save as 1080x1920; each Shape; an old draft opens. 3. "Last weekend": portraits picked, receipts not. 4. A group photo, Rotate, tap to keep in
  view, a photo with black bars: preview and saved reel. 5. Add clips: several at once, the draft opens after a restart. 6. Clean up, Blurry: old family
  prints are gone. 7. Design with AI; a photo in "For sale".

- inflow: 1. "How much did I send to people this month?" and a food question equal the Money tab. 2. A timed to-do rings, also after a restart and a time zone
  change, no title on the lock screen. 3. An all-day one rings about 08:00. 4. "Add all" from Nexus: one fingerprint, untick one, Add. 5. Old failed reports
  show numbers. 6. Search while typing with the keyboard open.
- nexus: 1. a 40 minute recording gives minutes, tasks and ideas; stop half way, tap again, it goes on. 2. "Add all" with today's Inflow says it needs an update.
  3. Pick a date: date, time, "No time", Back, dark. 4. A PDF opens without tools; Edit does not reload; Share sends the original. 5. A new scan is found by a
  word with AI hub off; also an Urdu page. 6. Location off, two place reminders, delete one: no error; location on, restart: only the other rings. 7. Tick
  boxes in a Keep note. 8. CVs under Library, Add.

- design, songs: Snowfall and Beautiful Forest are OGG, which no test here can decode: sound in the preview, in the saved reel and in the beat line. A 60 s Calm
  reel with Snowfall: listen at the join. Nobody has listened to any of the six yet. The app grows by 15.3 MB.

- nexus, more: delete a scan page, then search for a word that was on it; leave and reopen the minutes after Added. Scenario 3: record the sample meeting inside
  Nexus. Shared in as a file its day is unknown, so even "9 January at 3 pm" asks, with that date as a button.

- inflow, more: Done on a security alert; two to-dos due together: finish one, the other reminder stays.

- deputy, more: in a money app set to read-only, with the owner signed in: a switch, the tabs, Order history and the like; Back after opening an app; Lockdown with the answer card up; a
  locked app; a shared calendar; "Run now" from the shade.

- strongroom, more: the change form of a login being fixed, locked and unlocked; "Other logins", then "(old password)": only Fill once; accept, let the old Chrome
  extension overwrite the login, sync, put the new password back.

## Release notes for the lead

- RELEASE ORDER CHANGED: Deputy, Nexus, Inflow and Design Editor (with the new AI hub client) BEFORE AI hub, not after. The copies installed today read
  the new `dropped` error as a general fault: Deputy would send one step up to 8 times, Nexus would queue the item again without counting it. A new
  client works with the old hub. The owner must also update those apps on the phone before AI hub.

## Minor and open

- deputy: in any app set to read-only, a mail or headline whose title holds "order", "next" or "update" can be read in the list but not opened, and tabs built as
  radio buttons are refused. Wheels that an app builds from a plain list can still be scrolled; Save, OK and Done are refused.
- design: `CleanupTest.tenThousandPhotosUnderTwoSeconds` is a timing test and failed once on a busy Mac; run it again before believing it.
- halo, owner's call: after Stop, edge flashes for notifications still show, because the listener draws them. On Android 13 an update looks like a close by the
  person and costs one tap.
- aihub: a billed answer that arrives after a cancel is no longer counted in usage.
- clipboard: in split screen, copying a clip again during its 5 s Undo deletes it too (written in DESIGN).
- Before battery phase 4: "Restrict" and "Force stop" are no words of Deputy's `VerbMatcher`, so it may tap them without asking (found by the battery design).
- nexus: minutes retry a timeout up to three times (older). Urdu dates ask. Its sample meeting shared in as a file will ask for "tomorrow" and "Friday".
- Songs for D2: the owner said yes to all six on 2026-12-27, which replaces the decision of 2026-12-03 (`reel-redesign.md`, question c). NOT downloaded yet: each page
  says CC0 1.0 and "AI generated? No", but Free Music Archive gives files only after signing in, and its player address is not used to get around that. The
  owner has to download them. All by HoliznaCC0, Free Music Archive,
  CC0 1.0, under `freemusicarchive.org/music/holiznacc0/`: `background-music/drifting-piano/` (calm, 1.8 MB), `winter-lofi/snow-drift/` (calm, 2.8 MB),
  `power-pop/happy-dance-2/` (upbeat, 2.5 MB), `power-pop/funky-pop/` (upbeat, 2.3 MB), `war-game-commission/track-3/` (cinematic, 3.1 MB),
  `lost/lost-in-thought/` (cinematic or calm, 2.6 MB). Sizes are estimates at 128 kbps; nobody has listened to them.
- store and halo: when the Notch was switched on and the system removed its service, nobody can tell. Exact change for Halo: save `notchWanted=true` in
  `NotchAccessibilityService.onServiceConnected`, add "Stop using the Notch" (sets it false, `disableSelf()`), `HaloHealth.row` takes `accessibility: Boolean?`, null
  when not wanted; then the Store warns on 0 and stays neutral on null. Parked: a new button, not asked for.
- Seen while checking the Store's sentences, older than this run, for the owner: Inflow has no switch for its suggestions and answers any of the owner's
  own apps; pinned clips that Nexus reads can hold a password copied as plain text, and Nexus sends clip text to Gemini or Groq. The Store now says both.
- strongroom: the Chrome extension could still replace the new password when its update prompt is accepted after signing in with the old one, and flags
  "(old password)" logins as weak (reasoned, not tested; the extension is in no lane). Older sync rule: when two devices edit one login before syncing, the
  later edit wins and can drop a new password.
- clipboard: the bubble's focus and keyboard
  behaviour on HyperOS is unproven until the phone.

- homenet: one very slow probe can still pass the 15 ms jitter limit. iOS behind a full-tunnel VPN is unchecked. Old VPN scans as the cause of the
  223 remembered devices is likely, not proven.
