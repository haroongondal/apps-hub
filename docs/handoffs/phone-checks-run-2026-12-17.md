# Phone-check run after the 2.0.0 release (started 2026-12-17)

## Resume prompt

Read this file completely first, then `docs/handoffs/phone-checks.md` (the checklist; this file only holds the run).
Trust "Verified facts" and do not redo them. Follow the owner's CLAUDE.md handoff contract. Continue from "Next step".
Work in the worktree `~/Documents/apps-hub-phonechecks` (branch `docs/phone-checks-2026-12-17`, cut from origin/main
`ccf20f7b`). Commit only as `-c user.name='Haroon Mukhtar' -c user.email='51625372+haroongondal@users.noreply.github.com'`
(never `git config` in the repo: it writes the shared config), no Co-Authored-By or "Generated with" lines. The owner pushes.

## Goal and fixed rules

- Run the phone checks in `phone-checks.md` against the 2.0.0 Store builds; record pass, fail or blocked with the build.
- Real phone only (serial `<phone-serial>`, Xiaomi phone, HyperOS). Never an emulator.
- Claim `device:<phone-serial>` with coord first; release it when done or when waiting off the phone.
- Install and update only through the Store app. Never `adb install`, never a rollback.
- Never enable an accessibility service over adb (it wipes the list on HyperOS); the owner enables them.
- No real payments, sends or deletions of the owner's data. No reboots, time-zone changes or airplane mode without the owner's go
  (other sessions and the owner use the phone).
- No Electron or Chrome e2e suites; Mac and Chrome checks are out of scope here.

## Triage (decided 2026-12-17)

- A (this session drives, adb only): wording, layout, navigation, Store rows and health screen, refusals from the shell,
  switches that save and read back. Newest waves first (29 to 24), then the older waves' A items.
- B (needs the owner's hands or setup): Strongroom (master password unlock), camera and printed text, TalkBack, other phones,
  router or Wi-Fi changes, reboots, time zone, waiting hours, real SMS or payments, accessibility enabling.
- C (not phone): Mac, Chrome, iPhone. Skipped.

## Verified facts

- Manifest after the release (checked 2026-12-17): all 11 apps at 2.0.0. store 29, deputy 21, clipboard 12, strongroom 23,
  design-editor 32, inflow 21, halo 14, ai-hub 10, pdf-editor 35 (from 66c7575f); netlens 19, open-tunnel 22 (from e29c3575).
- origin/main has since moved to `ccf20f7b` (#136 Strongroom, #137 Inflow); those may have been released by other sessions.

## Results

(filled in as checks run; format: wave.item, app build, PASS / FAIL / PARTLY / BLOCKED, one line of evidence)

Builds on the phone (dumpsys, 2026-12-17), all 2.0.0 and equal to the manifest: Store 29, HomeNet 19, TunnelWall 22,
Nexus 35, Deputy 21, Clipboard 12, Strongroom 24, Design Editor 32, Inflow 22, Halo 14, AI hub 10. No Store update was
needed (the owner had already updated). Accessibility on: Deputy, Halo (Notch), Clipboard. Notification access on: Halo, Inflow.

### Store 29

- W29.6 PASS: all 11 rows show the one-line description under the name, above "Installed 2.0.0 (N)" and "Build from
  commit"; Setup and health shows the same line under each app.
- W29.7 NOT TESTABLE now: every app was released with the new tool, so no manifest without descriptions exists.
- W26.18 (ST2) PASS: every installed app shows Open; Store's own row has none; Open on Clipboard opened Clipboard.
  (No update was pending, so "Update instead of Open" was not seen; no debug-signed sibling installed.)
- W26.17 (ST1) BLOCKED (owner): needs Deputy's accessibility turned off and on; agents must not toggle accessibility.
- Top line reads "Everything installed is up to date"; no "needs a setting" line, matching the phone.
- E4.4 PASS: Setup and health has one card per installed app (HomeNet and TunnelWall included, Store left out).
- E4.5 PASS: Accessibility on for Deputy, Clipboard, Halo and notification access on for Halo, Inflow, matching
  `enabled_accessibility_services` and `enabled_notification_listeners`.
- E4.6 PARTLY: each card shows its AI line (Nexus and Inflow "from AI hub", Deputy "own key", the rest "none") and
  "All set"; no "last seen" line is shown on the cards (looks removed for plain words, confirm). The off-in-Settings half
  needs an accessibility toggle (owner).
- E4.8 PASS: "Keep <app> running" cards with the Xiaomi steps; Halo's "Open app settings" opened Halo's App info.
- W1 Store 3 PASS: Autostart cards for HomeNet and TunnelWall, none for Strongroom (also none for Nexus, Design Editor, AI hub).
- W2 Store 1 PASS: "What your apps share" opens from Setup and health, lists all 11 as installed, every share with its
  switches, the actions and the health rows; Back returns to Setup and health. Large font and dark mode not checked
  (the phone is in dark mode already; layout fine there).
- Note for Deputy W26.7 / fixes B.7: Deputy's AI line says "own key", not hub.

### Deputy 21

- W29.1 to W29.5 BLOCKED (owner's go needed): saving "Pay my electricity bill" as a repeating task on the owner's phone
  was refused by the agent's safety check (it schedules a payment-like task). The form was closed unsaved; nothing was
  saved. The owner runs these, or approves them explicitly. The form itself shows "Deputy will ask you before it pays or
  sends anything" before Save.
- W26.8 (P3, P5) PASS: Settings order is Setup, Model, Limits, Advanced, Save settings, Your other apps, Back up your
  tasks, Turn off Deputy, then "For troubleshooting" last. Advanced shows "Gemini 3.5 Flash-Lite's published prices" as
  read-only values (Input $0.3, Cached $0.03, Output $2.5) with "Use my own prices"; the "Use <model>'s prices" half
  was not tried (it needs saving own prices).
- W26.9 (P4): no draft waiting, so the "1 draft waiting" row was not seen (needs a share into Deputy, B).
- Odd: the first tap on the Repeating tab did nothing while History's last row sat under the tab bar; the second tap
  worked. Possibly the row's "More actions" button overlaps the tab bar. Not a confirmed bug.
- Setup shows accessibility, notifications, battery, contacts and photos On; "Setup is complete."

### AI hub 10

- W26.14 (AI1) PASS: "Get a free Gemini key" opened Chrome on aistudio.google.com (redirected to /api-keys, signed in);
  "Get a free Groq key" opened the Groq console's "login to access this page" (not signed in). The free Gemini warning
  sits under the Gemini row. Odd: the first tap on the Groq row opened nothing; the second (on the button's centre) did.
- W26.16 (AI3) PARTLY: the Models line reads "Chat: Groq (Gemini when Groq is busy or has no key). Images: Gemini.
  Embeddings: Gemini. T…" as written; moving chat to Gemini and saving was not tried (it changes the owner's setting).
- W26.15 (AI2) PARTLY: the "Deputy wants to use AI" banner with Allow sits at the top; the Deputy row says "Asked to use
  AI. Allow?" with Off. Not driven from Nexus (Nexus is already allowed). Strongroom never appears in Apps: PASS.
- W3 AI hub 2 PARTLY, recheck tomorrow: Apps rows show totals plus "Today" and "Last 30 days". Inflow reads "554 calls ...
  Used 1 h ago. Today: No calls. Last 30 days: No calls." and Design Editor "Used 22 days ago ... Last 30 days: No calls",
  while Nexus counts its calls of the last minutes. Most likely the per-day counters are new in 2.0.0 and started empty
  at the hub update (Inflow's last call was before it). If Inflow's next call does not show under Today, it is a bug.
- W3 AI hub 1 PARTLY: the keys show "Working. Checked just now" (Groq aR24), "Not checked yet" (Groq 3dgL) and "Limited
  until 23:18" (Gemini ZCsQ, rate-limited); the bad-key, offline and remove-all cases were not run (they need a bad key,
  airplane mode or removing the owner's keys).
- E4.11 PASS: Recent requests rows name the app, job, service, outcome and error kind ("Embeddings with Gemini failed:
  rate limit (HTTP 429)", "... no connection", "... timed out") and the time; no prompt, reply or key text. Clear not tried.
- Owner use (see below): at 23:1x the owner used the phone by hand (WhatsApp) while this run was reading AI hub; the run paused and
  only resumed on the owner's word. Only scroll swipes had been sent in that window.

### Halo 14

Tooling warning for whoever drives Halo next: with the edge lights moving, `uiautomator dump` sometimes returns the
previous screen (the helper now deletes the old file and fails loudly). Check Halo steps with screenshots.

- Home: Setup all Done, "Halo has what it needs."; "Your other apps: All off." with every switch off (matches).
- W26.10 (A1) PASS in part: with "Pulse while something waits" on, the group shows "3 waiting from Inflow, read 23:34."
  and "Nothing waiting from Deputy, read 23:34. If you expect something, check that Share what is waiting with my other
  Haroon apps is on in Deputy." with "Open Deputy", which opened Deputy's main screen; Back returned to Halo.
  HomeNet-missing and debug-sibling cases not testable (all Store builds installed).
- W26.13 (A3) PASS: Home's row read "All off." with no switch on and "1 link on." with one on.
- Fixes 1 (links read while on): PASS for the on half: Diagnostics' probe log showed `links read shield=false
  devices=0 waiting=3 briefing=0` every minute (23:34:38, 23:35:38). The switch was turned off at 23:43:24; the off half
  (no `links read` after that) is checked after the Nexus loan.
- The switch was put back off; all link switches are off, as found.
- Fixes 1 off half PASS: the probe log (it keeps only its last 39 lines, 23:53:02 to 23:56:08 when read) holds only
  audio and frame lines and no `links read`, against one a minute while the switch was on.

### Deputy 21, Wave 29 (run 2026-12-17 23:50 to 23:56, on the owner's explicit go)

- W29.1 PASS: a repeating task "Pay my electricity bill" saved for 23:53 shows "Runs only when you tap Run now" and
  "This task reads like a payment, so Deputy won't start it by itself: at its time you get a notification, and it runs
  only when you tap Run now." Odd: Save did not close the sheet (it was saved once; three taps, one task); the sheet had
  to be closed by tapping outside.
- W29.2 PASS: at 23:53 with the phone unlocked and Deputy idle nothing started (only the accessibility service ran). The
  notification "Deputy skipped Pay my electricity bill" / "This task reads like a payment, so Deputy didn't start it by
  itself. Tap Run now to start it; Deputy still asks you before it pays." came with one action, Run now, on channel
  deputy-schedules, visibility SECRET. Past runs: "Thu 17 Dec, 23:53, Skipped" with the same reason.
  Odd: after the skip the row still read "Next: Thu 17 Dec, 23:53" until the switch was toggled (then "Fri 18 Dec").
- W29.3 NOT RUN on purpose: Run now starts a real payment attempt; the owner does this by hand if wanted.
- W29.4 NOT RUN: "Summarise my unread email" would run an agent over the owner's mail; not approved.
- W29.5 PASS for the switch half: off ("Switched off") then on shows the payment notice again. The History "Repeat
  this task" half needs a past payment-like run in History (none).
- Clean-up (done): the test task was deleted (Delete, confirm). Odd: the "Runs only when you tap Run now" notice stayed on the
  empty Repeating tab after the delete until OK. The skip notification is left in the owner's shade.

Tooling note: in the React Native apps the first tap right after a swipe often only stops the list's fling; a second
tap acts. Several "first tap did nothing" notes above (Deputy tab bar, AI hub Groq row, HomeNet Name it) are this, not bugs.

### Clipboard 12

- W25.20 (C1) PASS: the app opens on Search and the clips; Settings (header) opens a sheet with Keep clips for (7, 30,
  90 days, 1 year; 90 on), Pause saving (10 minutes, 1 hour, Until I turn it on), Never save from these apps ("No apps
  chosen", Choose) and Let Nexus read my pinned clips (on). Nothing was changed; closed with Done. "Each still saves" not
  re-tried.
- W25.21 (C2) PASS: a search with no match shows "No clips match", "Passwords and one-time codes are never searchable.
  Try fewer words." and "Clear search", which empties the box and shows every clip again.

### TunnelWall 22

- W27.14 (T1) PASS in part: Home has one connect control, the shield ("Not connected / Tap to connect to the best
  relay"). Not connected on purpose (it changes the owner's network), so the country-then-shield half is not run.
- W27.15 (T2) PASS: the pill reads "97 servers" (99 before a refresh); "Refresh the server list" has a neutral
  Refresh button; Settings is a header button.
- FINDING (W28.6 wording, wrong state): on opening, the error notice "Couldn't start the tunnel / TunnelWall has no
  servers yet. Tap Refresh to get the server list." showed while Choose a server said 99 servers and a refresh ran, and
  it stayed after the refresh finished with 97 servers. Either a connect was tried before the cached list loaded (a
  Shields or auto-connect start on a cold process?) or the notice is not cleared when the list arrives. Not
  reproduced on purpose; worth a look in `apps/open_tunnel_vpn` (the notice should clear once servers exist).

### HomeNet 19

- A scan of the home network finished and listed the devices.
- W25.17 (H1) PASS: devices with no name read "Unknown device" or "Probably an iPhone or iPad" with the address
  underneath and a "Name it" button; Name it opens the device sheet (Name, Whose phone is this?, MAC, Trusted, Details).
  Closed without saving, so "the button goes after naming" was not tried.
- W25.19 (H3) PASS: nobody is tagged; Home's "Tag a phone" opens Devices on the Phones filter (iPhones listed);
  a tab tap afterwards shows All again.
- W25.18 (H2) BLOCKED (owner): needs the router's internet cable pulled.
- W26.5: no counts on Home (nobody tagged), not testable now.
- HomeNet's background switches are all off (as found).

### Nexus 37 (the Nexus session then updated it to 38 mid-run)

- W28.1 PASS: a thought typed in Capture and not saved; Library search "zzqx flumbergast" shows "Nothing found",
  "Library search matches words. Ask Nexus finds things by meaning, ..." and "Ask Nexus instead"; tapping it returns to
  the Stream with the thought still in the box, mode still Capture, the search words not put in.
- W27.8 (N3) PARTLY: "Ask Nexus instead" shows on an empty search (above); the empty-box half (W28.2) is not yet run.
- FINDING (layout): in Capture the note box sits beside six composer buttons (voice note, meeting, scan, photo, PDF,
  save) and is squeezed to about one word per line on this 1080-wide phone ("Test / thought / not / saved").
- On Nexus 38 (2026-12-18 00:40):
  - W28.2 PASS: with the Stream box empty, "Ask Nexus instead" opened the Stream in Ask mode with "zzqx flumbergast"
    in the Question box, not asked. (So W27.8 N3 PASS.)
  - W27.6 (N1) FAIL, recheck: in Ask mode with an empty box no example questions show (only "Ask your library ...").
    At the time the Stream showed "AI hub is not answering" (the Gemini key was rate-limited and 59 imported notes were
    being indexed); the chips may be hidden in that state or need ready items. Recheck when the hub answers.
  - W28.3 NOT RUN: needs the example chips (above).
  - W27.7 (N2) PASS: the composer's "Scan a document" and Library > Add > "Scan a document" open the same scan screen
    (Auto/Manual, Document/Card, "Looking for the page edges", 0 pages, Take photo, Done).
  - W27.9 (N4) NOT RUN: opening "A1 Bank statement" from Library search opens the PDF editor, not the ideas view; the
    editor asked "Leave editor? Unsaved changes will be lost." after scroll swipes only (no edit made; Leave chosen;
    the file still reads 2 pages, 4 KB, 17 Dec). Worth a look: the editor seems to count a scroll as a change.
  - Note: my tap on the bottom tab bar at y=2335 was taken as a Home gesture once; tap the tabs at y about 2310.
- Tooling (Nexus): clearing a multi-line field needs Ctrl+A (`input keycombination 113 29`) then Delete; End only reaches
  the end of the line.

### Inflow 24 (2026-12-18 00:45; no fingerprint was asked)

No names, amounts or message text from the owner's data are copied here.

- W26.2 PASS: a suggestion row reads "Check a payment from <account>, yesterday" ("yesterday" in lower case mid-sentence).
- W25.13 (I2) PASS for the rows present: suggestion rows name the kind and sender ("Large debit at <payee>", "Check a
  payment from <account>, <day>", "Meeting 23:59 on 31 Dec") with "Run will: open Inflow." or "Run
  will: open a calendar entry for you to save."; no message text in the rows. No reply or bill suggestion was waiting.
- W25.15 (I4) PASS: Health is one row at the end of Coming up and All apps one row at the end of Inbox; neither is a
  group. The Health row's second line is the generic "Steps, sleep, medicines and journal", not a next medicine or
  steps (none set?), so W27.17 (I5) is not testable on this phone.
- W27.18 (I7) PASS: Settings opens on four rows (Setup, AI and Autopilot, Your other apps, Saved data); AI and
  Autopilot has a Back button and the hardware Back returns to Settings; Use AI reads On.
- W25.12 (I1) PARTLY: with AI on, Ask AI shows "Try one of these" with four example questions. None was tapped (it
  sends the owner's data to AI); the AI-off and lock halves were not run.
- FINDING: Home's "Recent chats" shows two promotional chats dated "24 Feb 58916" and "15 Oct 58877": a timestamp
  about 1000 times too large (a microsecond value, or milliseconds multiplied again, shown as milliseconds)
  for those notifications. Look at how Recent chats formats `postTime` or the saved timestamp.

### Design Editor 32

- W27.20 (D4) PASS in part: New design, Instagram post, Templates lists For sale, Thank you, Invitation, Eid Mubarak
  and Birthday; Eid Mubarak fills the page with "عيد مبارك" shaped and right to left, then "Eid Mubarak" and "With
  love from Your name and family". "Text editable" not proven: an adb double tap did not open editing in the WebView.
- WITHDRAWN (see Second run): in the editor with unsaved changes, the header's Back arrow does nothing (tapped twice, no prompt, no
  navigation). The hardware Back leaves and keeps a "Continue: Untitled design, Not saved" draft. A JS `confirm()`
  without a WebView `onJsConfirm` handler would behave like this; worth a look.
- Clean-up: the test draft was discarded (More actions, Discard, DISCARD); Designs reads "No designs yet" as found.

## For the owner (what this run could not do)

Needs your hands or your go, in rough order of value:
1. Store W26.17 (ST1): turn Deputy's accessibility off, see "Needs a look" and "1 app needs a setting", turn it back on.
2. Deputy W29.3 (Run now on a payment-like task, then Deny at the gate) and W29.4 ("Summarise my unread email" starts
   by itself), if wanted.
3. AI hub: allow Deputy in AI hub (Deputy shows "own key"), then Deputy fixes B.6 and B.7 (a multi-step run through the
   hub; the Store card says hub). Recheck AI hub's "Today" counts after Inflow's next call.
4. Nexus N1 and W28.3 once AI hub answers (example questions in Ask mode).
5. HomeNet H2 (router internet cable out), TunnelWall connect checks (kill switch, country then shield).
6. Everything with a camera, printed Arabic or Urdu, TalkBack, a second phone, reboots, time zones, Strongroom (master
   password) and the Mac or Chrome checks: still NOT RUN, as listed in phone-checks.md.

Findings to fix (none blocks use): TunnelWall stale "no servers yet" notice; Inflow Recent chats year 58916; Design
Editor header Back does nothing with unsaved changes; Nexus Capture box squeezed; Nexus PDF editor counts a scroll as an
unsaved change; Deputy small UI staleness (Save keeps the sheet open, "Next" not refreshed after a skip, notice left on
an empty Repeating tab).

## Second run (2026-12-25): the owner items, on the owner's go

This section replaces the lines above where they differ. Builds: TunnelWall 23, Inflow 25, Nexus 40, the rest as before.

- CORRECTION, Design Editor header Back: NOT a bug. The fix session tested it with logcat: Back opens "Leave the
  editor?" whenever the screen is awake; with the screen dimmed the first tap only wakes the phone.
- Store W26.17 (ST1) PASS: with accessibility off for Deputy, Clipboard and Halo (found off, cause unknown) the Store
  said "3 apps need a setting" and named them. After Deputy and Clipboard were turned on by hand it named only Halo.
- AI hub W3.2 PASS: Inflow's "Today" and "Last 30 days" now count. The empty counters on 2026-12-17 were not a bug.
- Deputy through the hub (fixes B.6, B.7) PASS: "Open the clock app and tell me my next alarm" finished with the right
  answer, "Under 1 cent"; the hub counted 1 chat and 1 image call today; the Store card reads "AI: from AI hub".
- Deputy W29.2 PASS again (skipped at its time). W29.3 NOT RUN: Run now is only on the expanded notification, which adb
  could not expand. W29.4 PASS for starting by itself at its time (16:48:01, no payment notice); the run then failed
  with "The accessibility service went off" because this session ran `uiautomator dump` during it.
- Nexus W27.6 (N1) PASS: an example question names one of the owner's items. W28.3 PASS: an example keeps a typed
  question, and fills an empty box.
- Nexus Capture box fix (#147) PASS: full-width box, buttons below.
- FINDING, IMPORTANT (Nexus 40, from the same change): after switching from Capture to Ask Nexus, the Ask button is
  off the right edge (centre x=1074 of 1080, box centred on the full width), with and without text, so a question
  cannot be sent. Look at the `flexBasis: wideBox ? '100%' : 'auto'` line in `app/(tabs)/index.tsx`; cause not proven.
- TunnelWall notice fix (#147) PASS: Home opened with 100 servers and no "no servers yet" error.
- TunnelWall W27.14 (T1) PASS: Japan, then the shield: connected to a JP relay after one automatic reconnect, traffic
  and meter running; Disconnect gave direct internet back. The relay stalled for some seconds once.
- TunnelWall, to look at: presses on Country were ignored while the list refreshed (about a minute; the phone was
  heavily loaded); the "Connected" time is cut off at the right ("1 mi"); the VPN was found connected to Korea from
  about 16:43, after this run had disconnected at 16:39, cause unknown (owner, auto-connect or Always-on).
- Both Deputy test tasks were deleted.

Driving tips: wake the screen before each press, use 120 ms presses (instant taps are lost under load), and never run
`uiautomator dump` while Deputy runs a task: it suspends other accessibility services.

Update, same evening, Nexus 41 (46b02d07, installed through the Store): the Ask button finding is FIXED (#150). After
Capture to Ask Nexus the button is on screen (centre x=996 of 1080), empty and with text, and again after switching
back and forth; Capture keeps its full-width box. Cause: React Native keeps a live view's old `flexBasis`. No question
was sent, so the answer path was not re-checked.

Still open for the owner: W29.3, HomeNet H2, the kill switch checks, and item 6 of the list above.

## Third run (2026-12-27)

Builds: TunnelWall 24, Nexus 42, Clipboard 12, Store 29.

- TunnelWall 24 (#157) PASS: with the VPN on, both speeds fit and "Connected for 14 s" has its own line. Not seen past one
  minute (the screen reader failed while the meter moved).
- TunnelWall, Country ignoring presses: NOT the list refresh. A press was also lost with no refresh running; with the
  screen awake Country opened and closed at once. The first touch after an idle spell is swallowed by the phone.
- TunnelWall, VPN coming on by itself: explained by settings, not proven from a log. "Connect on other networks" is on and
  the Wi-Fi in use is not trusted; another one is. When the Wi-Fi drops and returns, `autoConnectDecision` sees a
  new network and connects. Trusting it is the owner's choice.
- Clipboard W3.1 PASS in part: "Until I turn it on" shows "Saving is paused" and a copied word is not saved, also after
  opening Clipboard; Resume saves again. The 10-minute timer and a restart were not run.
- Clipboard W18.6 PASS for a plain clip: deleted, it stays gone after leaving and reopening. Not run with a code or password.
- Store W15.4 PASS in part: some minutes after the install the row shows the new version and no "Downloading".
  W3.2 PASS in part: rows with an update show "Download size"; the mobile-data question was not run.
- Nexus W20.3 NOT RUN: adb cannot type accented letters. Type "Ecole" with an accent by hand.
- Nexus still showed "Could not delete it: Allow precise location for Nexus in Settings" from an earlier delete (known,
  left unfixed by the owner's choice).

Later the same day, Clipboard 12:

- W3.2, W3.3, W7.1 PASS with Android's Copy button: a word copied in an app on the never-save list is not saved, also after
  opening Clipboard. FINDING: a copy the service does not see (Ctrl+C) is saved on the next open, because
  `CapturePolicy.appOpenAllows` cannot know its app. Not run: killing Clipboard first.
- FINDING: Settings, Never save, Choose: while searching, the keyboard covers every result. Back hides the keyboard.
- W4.1 PASS for a picture from Chrome (preview and app name). Not run: a screenshot, pasting it, a file over 25 MB.
- W4.2 PASS: delete and Undo work on an image clip.
- W14.1 FAIL: the same Chrome picture copied twice makes two rows. `ClipStore` compares the image's URI, and Chrome gives
  each copy a new one.

Same day, Clipboard 13 (commit 7f9b21a5d, the fixes for the three findings above), updated through the Store from 12:

- Store update PASS: "Update ready", Android's prompt, then 13 installed. Both accessibility services were bound again without
  a visit to Settings.
- W7.1 PASS with Ctrl+C: Nexus on the never-save list, a word copied in its Library search is not saved when Clipboard opens,
  also after another app was in front in between. A paste showed the word really was on the clipboard.
- PASS: a word copied with Ctrl+C in an app that is not on the list (system Settings) is saved on the next open.
- W14.1 PASS: the same Chrome picture copied twice makes one row.
- App picker PASS: its own sheet, one result or many show above the keyboard and scroll. The floating bubble covers one switch
  at a time until the list is scrolled.
- FINDING (fixed on `up/clipboard` on 2026-12-27 after the owner approved it, not yet checked on the phone; the checks are in
  `clipboard-never-save.md`): a deleted clip can come back on the next open. Two ways, both seen:
  1. Copy the same Chrome picture twice, delete its row, reopen Clipboard. The row keeps the first copy's address and the
     delete remembers that one, but the clipboard holds the second (`ClipStore.captureImage`, `isNewestImage`). New in 13.
  2. Delete the two newest clips one after the other, reopen Clipboard: the first one is back. `ClipStore.forget` keeps only
     the last deleted clip (`DISMISSED`). By the code this is older than 13.
- Not run: killing Clipboard first, a restart, a listed app in front while the service is off.

Cannot run now: Store Update all and interrupted downloads (no update is waiting), Nexus W10.4 (its update is long past).

## Session log

- 2026-12-17: list read (1,072 lines, Waves 1 to 29). Phone queued behind the Nexus and Inflow sessions.
- 2026-12-17 22:5x to 2026-12-18 00:55: Store, Deputy (Wave 29 on the owner's go), AI hub, Halo, Clipboard, TunnelWall,
  HomeNet, Nexus (37 then 38), Inflow 24, Design Editor run; phone lent to the Nexus and Inflow sessions between apps.

## Current state and next step

(2026-12-25) The owner items were run, see \"Second run\". The Nexus Ask button is fixed in Nexus 41.

(2026-12-18 00:56) This run is finished. The A items this session could drive are done and recorded above; the owner's
list is under "For the owner". Next step for a later session: the owner's items, then the Wave 1 to 23 A items not
touched here (Store W3, W7, W14, W15; Clipboard W3, W7, W14, W18; Nexus W10.4, W20.3), with the phone claimed first.
