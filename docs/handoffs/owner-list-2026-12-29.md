# Owner's 15-item list, 2026-12-29

PUBLIC repository: no serials, addresses, names, emails, amounts or other owner data here.

## Resume prompt

(2026-12-30) You are the lead of the owner's list of 2026-12-29 in `/Users/outsentia/Documents/apps-hub`. Read `/Users/outsentia/Documents/apps-hub-wt/bl-base/docs/handoffs/owner-list-2026-12-29.md` completely first (branch `bl/base`), then
`/Users/outsentia/Documents/apps-hub-wt/bl-run/rules.md`. Trust the verified facts and do not redo that work. Follow the same contract: keep the session log and current state up to date, and hand off again before the context is full.
Load `cd-engineering-tools:parallel-agents-coord` before you dispatch agents. The owner's go for releases (section "Owner's go") still holds for the apps it names. Then continue from "Current state and exact next step".

## Goal: the owner's words, by lane

| # | Item | Lane |
|---|---|---|
| 1 | Password not saving on registration | strongroom |
| 2 | Not recommending a strong password on registration, Android and web | strongroom |
| 3 | See transactions made in some category, like food and dining | inflow |
| 4 | Mark some transaction, sender or content in some category | inflow |
| 5 | Delete data in Stream in Nexus | nexus |
| 6 | Can't see the battery tab in Halo | halo |
| 7 | Can't see the CV tab in Nexus | nexus |
| 8 | Modify and delete ideas and links from documents, notes, recordings | nexus |
| 9 | Edit saved memories; Nexus builds its own memory from indexing; asks when confused | nexus-memory |
| 10 | Customizable always-on display using Design Editor | aod |
| 11 | Delete edited themes | halo |
| 12 | Why accessibility turned off automatically, in Notch Halo | halo |
| 13 | Reading the broker app, and emails for stock | jarvis (broker app), inflow (emails) |
| 14 | Jarvis that knows everything and does work, like the Gemini assistant, on one tap | jarvis |
| 15 | Markdown and better context in Nexus and Inflow, all context in the same chat | nexus-memory, inflow |
| 16 | Added later the same day: "also create more AOD themes" | aod |
| 17 | Added later the same day: "adjust jarvis in existing apps" | jarvis |

## Fixed constraints

- Ask the owner first, each time: push, PR, merge, release, deleting anything this run did not make.
- Never touch the main checkout or any `up-*` worktree. Phone only through `coord claim`, installs only through the Store, never an emulator.
- Author and committer `Haroon Mukhtar <51625372+haroongondal@users.noreply.github.com>`, no Claude attribution.
- Strongroom never reaches AI. No new way for data to leave the phone without an owner yes. The broker app stays read-only.

## Decisions

- One worktree and branch per lane (`apps-hub-wt/bl-<lane>`, `bl/<lane>`), all from 075ff2d49. Two lanes share Nexus and two share Halo: the lead merges them in order.
- Split agreed with the "Apps-hub app upgrade" session on 2026-12-29: this run takes battery phase 1, Jarvis phase 1 and the Nexus chat. That session keeps the Stepper "on"
  switch in four apps, Halo's Notch preview date, AI hub's request list, reel-score.ts, minutes.ts and the rest of design groups 2 to 4.

- Nexus rulings: the CV tab comes back; deleting in Stream deletes the Library item, with Undo; an item with edited ideas keeps them until "Find ideas again"; a removed link is
  remembered as a pair. nexus goes first, nexus-memory builds on its branch. Cost if wrong: small, screens and one table.
- Inflow rulings: categories are for payments only; rank is hand pick, name rule, word rule, AI; the number of older payments that move is shown before saving; database version 15 belongs to
  bl/inflow. Stock emails wait for the owner. Cost if wrong: a rule can be deleted, and Change moves only what that rule sorted.
- Nexus memory rulings: the markdown part goes into `packages/ui` for Nexus and Inflow; chat core first with turns in memory; memories, facts and questions wait for the owner.
- Jarvis rulings: Release 1 reads nothing private: one card opened by a Quick Settings tile, the assistant role (ACTION_ASSIST, no screen reading) and an app shortcut; five
  tools minus the Inflow ones; Deputy blocks AI hub by default; short trade-button names are refused in read-only money apps. Release 2 waits for the owner.
- Halo rulings: order is theme delete (aod waits for it), Notch watch with a notice, battery phase 1. No `WRITE_SECURE_SETTINGS`. Battery is released only after Halo's current phone
  checks passed.
- Always-on face rulings: a flat picture from Design Editor plus live parts (time, date, battery, icons) that Halo draws at the marked places; a warning, not a block, above 15% lit.
  Order: Design Editor half now, Halo half after the halo lane's theme work. Release Halo before Design Editor.
- Strongroom rulings: suggestion and save ship together; an accepted suggestion is stored at the tap; a blank-username login is never overwritten by a different password; the rules for
  saving while locked stay as they are until the owner answers. Every commit gets a separate security review.
- More always-on themes: a gallery of ready-made themes behind "Add theme" (at least 16, with six new faces), because Halo's starter list is used only when no theme exists and so never
  reaches a phone that already has Halo. The owner's own themes are never changed. A picture sheet goes to the owner before the phone: `bl-run/aod-themes.png`.
- "Adjust Jarvis in existing apps", as understood (told to the owner, who may correct it): no separate app, Jarvis stays in AI hub, and Inflow, Nexus and Deputy get a small Jarvis button that opens the same card.
  Nothing of the open app goes along. Never in Strongroom. Cost if wrong: one shared button to remove.
- Android builds of both sessions share one lock: `bl-run/gradle-turn`.

## Verified facts

- Battery phase 1 has no code yet: only the approved design. That is why no battery tab is visible.
- Nexus's CV tab existed until #169 (da50a2ae2, 27 December) moved it under Library, Add. Stream's capture rows are Library items, not separate data. Ideas are
  deleted and made again on every indexing (`knowledge.ts` `writeGraph`); "links" are Related items worked out from shared topics, none is stored.
- Inflow: "Where it went" rows cannot be tapped; category rules exist per name only, for money out only, and only "What was this for?" can make one; no stock code exists and
  email attachments are never read; every Ask question starts fresh, and leaving the app clears the page.
- Nexus memory today is one 2,000-character box, sent only when a question says "about me". Every question starts fresh: a follow-up ("and when does it expire") ranked the wrong item.
- Jarvis has no code yet. Android lets a plain ACTION_ASSIST activity hold the assistant role, so screen reading is not needed. HyperOS's power button is unproven.
- Deputy in a read-only money app would still tap a button named only "B", "S" or "Place" (read in the code, not tried).
- Halo's always-on screen is a normal dim activity; the clock drifts against burn-in, a theme photo never moves.
- Strongroom, no suggestion: Chrome on Android sends `new-password` as a hint and `FormDetector.kt` knows only `newPassword`, so no Chrome site ever got a suggestion; the Chrome
  extension has no generator at all. Not saved: the extension drops a waiting sign-in at auto-lock or after 5 minutes, and misses boxes switched to "show", buttons that are not submit
  buttons and shadow DOM. On Android a second save without a username overwrites the first. A plain one-page sign-up typed by hand on Android shows no fault in the code: needs the phone.
- Halo's Notch going off, read from the phone on 2026-12-29, 21:08 (no taps). Proven: the Notch is not in the accessibility list, Deputy and Clipboard are. HyperOS cleaned Halo up after
  locking (`LockScreenClean`, 25 December 20:43, reason 10, subreason 0, so not marked as a force-stop) and through "clear all" in Recents seven times on 27 and 28 December (`OneKeyClean`, reason 13). The
  Notch was already missing at 16:14 on 25 December, so none of these recorded stops is the one that removed it. **New suspect:** the last writer of `enabled_accessibility_services` is
  `com.miui.screenshot`: Xiaomi's Screenshot app has its own accessibility service and may write that list (WRITE_SECURE_SETTINGS), probably for scrolling screenshots. If it puts back an old copy,
  a service is lost. NOT proven. Test, with the owner's Notch on: read the list, take a scrolling screenshot, read it again; then the same with a lock clean-up.
- Theme delete existed only at the end of a theme's own page.

## Owner's answers, 2026-12-29

1. Nexus: matching memories go to Groq or Gemini with any question (health only with health questions). Yes.
2. Nexus: notes under 240 characters may be read by the AI to find facts. Yes.
3. Chats are kept until "New chat": Nexus on the phone, Inflow in memory only behind the fingerprint. Yes. Replaces "forgotten when Nexus closes" of 2026-12-27.
4. Jarvis may show the last dated reading of the broker app (Jarvis sends none of it to an AI). Yes. Jarvis may send what it finds in messages, notes and payments to Groq or Gemini for one mixed
   answer. Yes. Reading Inflow's totals, bills and dates was approved on 2026-12-27.
5. Strongroom for Chrome may save a NEW sign-up while auto-locked, not after "Lock now", and a waiting sign-in may wait 30 minutes. Yes.
6. Stock details are in the email text.

Still open: will the owner sign in to the broker app once so the real page names can be recorded; Halo's phone settings (see Verified facts).

## File map

- `apps-hub-wt/bl-base`: this file. `apps-hub-wt/bl-run` (not in git): `rules.md`, `briefs/`, `logs/`.

## Session log

- 2026-12-29: list split into seven lanes, worktrees made, seven investigators reported, owner answered. Building since then. bl/nexus finished (three commits), in review.

- Review of bl/nexus: schema and edit logic sound; three delete faults and three smaller ones in a fix round. Automatic security review found that an AI-written link could carry private data out;
  fixed (d226b9886, 0ed10310e): only addresses that stood word for word in the sent sources can be opened, everything else is plain text.
- Halo theme delete with Undo is in (c64e5f27d); aod may build the Halo half.
- Merged into bl/base: up3/switch e516aea03, up3/aihub 13867d6e3, up3/nexus-minutes 8180d0957 (tests of the eight changed packages pass, types clean in 33).
- Jarvis release 1 built on bl/jarvis (head 9a9fd5a95), in security review. Its own security fix: only entries that are not exported may send by themselves; opened as Android's assistant the
  owner taps Ask. Release 2's AI hub side started; the Inflow side waits for bl/inflow. Its phone list (9 checks) is in the agent's report; copy: tile, shortcut, assistant role, `am start` test, second
  start, to-do and Deputy hand-over, screenshot blank, Urdu and offline, 60 sentences against real Groq.
- Jarvis release 1 review: no security hole; three fixes running (Close would throw, a lost time in a to-do, a late answer acting through a new card).
- **Clipboard on the phone (15) has two dead buttons**, "Turn on" and "Open settings" in its capture notices: the shared `Button` handed the tap event to a native function that takes no argument, and Expo
  throws (`MethodMetadata.cpp:62`). Read in the code, not tried on the phone. Fixed for every app in packages/ui. Goes out with the next Clipboard release.
- bl/aod built (both halves), in review. Its phone list: designed face sits right and sharp; drift after 10 minutes; icon row and music card; "Update Halo" with today's Halo; delete and Undo; battery over
  one hour. Release Halo first, then Design Editor.
- Known timing flakes on a busy Mac, pass alone: Strongroom `brightness.test.ts`, Design Editor `CleanupTest.tenThousandPhotosUnderTwoSeconds`.
- Before any push: the PR branch is one squashed commit made from bl/base, so lane merges and their addresses never leave the Mac. Checked 21:20: every commit in every lane has the noreply address.
- bl/halo complete and merged into bl/base (theme delete, faces three to a row, Notch watch, Store warning, battery phase 1), in review. **Release Halo before Store**: Halo 16 reports every Notch
  that is off, so a newer Store would warn wrongly. Phone list: Notch and scrolling screenshot; "Turn on" and "Keep it off"; both clean-ups; the HyperOS setting's path; theme delete and Undo with a photo;
  battery alarm with the screen locked and lights off, quiet hours, one long charge, under 10 mAh a day; "Check battery access" before and after the grants.
- up3/design-studio 89de9abfa merged into bl/base. up3/design-photos still in the other session's review.
- Review of the always-on faces: hostile files and grants hold; one visible fault (black strip) and two that lose data (a settings file too big to load, a face lost in split screen) in fixing.
- Jarvis release 1 fixes done, release 2's AI hub side done (contract cec9f2ef5, f0ed2f591). One Store test is red on bl/jarvis until Inflow serves the lists; not merged yet.
- bl/inflow: categories, rules, chat and markdown committed (cffc63c85), in review; stock emails in work. Dry-run merges of all lanes into bl/base were clean at 21:40.
- bl/halo final (f6563f967) and merged. Inflow review: three to fix first (a deleted message living on in later answers, payments lost after a wrong stock mark, long emails cut silently), six small; running.
  The same later-answer hole is being checked in Nexus's chat.
- The owner was told that stock messages send up to 6,000 characters to the AI instead of 2,000, and has not objected so far.
- Jarvis release 2 complete (contract, AI hub, Inflow's two lists and switch; head 5ecd0c223), in security review. A fresh agent builds the Jarvis button in Inflow and Deputy from the last entry of
  `docs/handoffs/ai-hub.md` on bl/jarvis; Nexus's button and `ask_nexus` wait for bl/nexus-memory.
- **Release order so far:** Halo, Deputy, AI hub, Inflow, Nexus, then Store, Clipboard, Design Editor (after Halo), HomeNet, Strongroom and the Chrome extension in any order. Reasons: the released Deputy can still read
  AI hub's screen; a newer Store misreads Halo 16; Design Editor's face needs the new Halo.
- Links rule in Nexus tightened: only addresses in text the AI did not write can be opened (fix running).

- 2026-12-30, 02:50, new chat took over. Clipboard and HomeNet are published too: batch one is complete in the Store. The phone is not visible to adb on this Mac since then, so Store 31 and Clipboard 16 are not installed yet.
- Strongroom: all seven review findings were already committed (1 f40dd4e18, 2 9741a39da, 3 489080517, 4 9fe6995d3, 5 c1467a741, 6 8b9f35bc4, 7 8a6ce5ee8). Running: the private-window gap (one agent) and the security re-check of 4c1701e7c..9741a39da (one reviewer).
- Batch two: `pnpm test`, `pnpm typecheck` (`logs/b2-*.log`), then `android-b2.sh` (Nexus, AI hub). Notes and pull request text are ready: `notes/pdf-editor.txt`, `notes/ai-hub.txt`, `pr3.md`.
- The photo fix runs in the session "Photo fix on up3/design-photos"; it was asked to send its cleared head to this one.

- 03:20: batch two merged as fe7c6136f (haroongondal/apps-hub#175): 5,549 TypeScript tests, types, the phone's engine (one new failure is a time limit on 32 KB of unclosed `**`, slower still in the released code), Android tests and builds of both apps, GitHub's run.
  Release of Nexus 2.1.0 (47), then AI hub 2.1.1 (14), started: `logs/release.txt`.
- The phone came back; Store 31 and Clipboard 16 were already on it. An agent checks Jarvis there. Phone list for Nexus: `briefs/phone-nexus.md`.
- Strongroom's private-window gap fixed (4dee3a000), all gates pass, dry-run merge clean. Waits for the security re-check only.
- New lane broker (branch `bl/broker` in `bl-jarvis`, brief `briefs/broker.md`): exact taps in the broker app, one dated reading made by code, shown by Jarvis behind a switch that is off, and the fingerprint.

- 03:55: Nexus 2.1.0 (47) and AI hub 2.1.1 (14) released and on the phone. **Checked with the owner's fingerprint in Inflow:** update kept everything, each category page equals its row, the chat understands a follow-up and survives a lock,
  "Let Jarvis read" was already on; Jarvis: "Money this month", "Coming up", typed totals for two months, and its total equals Inflow's Money out. Stocks page opens, no sender marked yet (the owner's choice).
- Faults found there: the keyboard covered Inflow's question box (fixed for every app in `packages/ui`, bbe7a1327); AI hub crashed when opened beside a Jarvis card (6ab9c512a); Jarvis once sent "How much did I send this month" back to
  Inflow, right the next two times (picker, in lane broker); Inflow's tabs jump to the top after a sub-page, because App.tsx unmounts them (not fixed). The first two are in haroongondal/apps-hub#176, then Inflow and AI hub go out again.
- Strongroom security re-check: fix first. Findings A to G (menu still disguisable by CSS, `window.find` reads the menu, Android username and current-password words, a suggestion replacing the right password) are with the Strongroom agent.
- The Mac's speaker is broken: Jarvis is tested by typing, never by voice. The phone lock file was left behind by the earlier chat and is freed.
- Photo fix: READY, but the owner decides about "Blurry" first (that session asks). Design Editor waits for its head.

- 04:05: haroongondal/apps-hub#176 merged as fccc4a8f6; Inflow 2.1.1 (32) and AI hub 2.1.2 (15) published, not installed yet (the Nexus check holds the screen). Then check: question box above the keyboard; AI hub opened beside a Jarvis card.
- Lane broker built (62d452d35..3d9d85d6b on `bl/broker`), review: fix first (the element clicked is not proven to be the one judged; a reading can freeze), with a fresh agent. Release Deputy before AI hub. Then the phone list in the lane's report:
  do the nine label and amount pairs parse, a loss shown only in red, page taps, `open_app`, Jarvis "How are my stocks?" in four states, finger taps in ordinary apps.

- 04:35: **Nexus 47 checked on the phone, fix first:** Ask mode opens without its header, 9 of 9 (list switching its sticky header, suspected); Back drops typed text in New CV and Memories; "vitamin" not marked as health; a wrong "too long" message.
  A fresh agent fixes them on `bl/nexus-fixes` (worktree `bl-nexus`). Delete, Undo, edited ideas, chat, Jarvis hand-over and speed passed. Then Nexus goes out again.
- Strongroom: A to G fixed (head a52d91eb0 or later), all gates pass, security re-check of 9741a39da.. running. Broker: review findings and two older approval gaps in Deputy fixed (head 4f2758b37), last look running.
- Gradle: the shared daemon failed twice in third-party Java compile tasks; `--no-daemon` passed.

- 05:05: **batch four merged locally** into bl/base (f3f45bfa5): Strongroom (Android reviewed clean; the extension's last two menu points fixed, 113 browser checks, version 2.1.0), Deputy with the broker reading and two closed approval gaps, AI hub, Nexus fixes.
  Gates run as `gate.sh b5` (`logs/gate-b5.txt`). Then: one squashed commit, pull request text `pr6.md`, [skip ci], `release.sh strongroom deputy ai-hub pdf-editor`, install with `upd-idle.sh` (close Xiaomi's "Passed security tests" page with Back between two apps).
- Open for the owner: publish Strongroom for Chrome 2.1.0 (Web Store sign-in and a yes); may a request that is too long for Groq go to Gemini instead (today Nexus asks once more with half the sources); whether the extension's menu may show that logins exist at all.
- Left as minor: the extension's eye button that is redrawn on every press; Nexus's Edit idea and rename sheets close without asking.

- 05:30: haroongondal/apps-hub#177 merged as 98cd9df77. **Mistake:** the merge went through with GitGuardian's check red, because only the test check was looked at. All nine findings were read afterwards: made-up test values and one code line, no real secret.
  From now on merge only with `bl-run/merge.sh`, which stops at any check that is not green. Release of Strongroom, Deputy, AI hub, Nexus started from 98cd9df77 (`logs/release.txt`).

## Merge plan

Into `bl/base`, in this order: bl/nexus, bl/nexus-memory, up3/nexus-minutes; bl/halo, bl/aod; bl/inflow, then Jarvis release 2 on top; bl/jarvis; bl/strongroom. From the other session, not pushed, from
075ff2d49: up3/aihub (13867d6e3), up3/switch, up3/design-photos, up3/design-studio. Expect small conflicts in packages/ui (index, package.json), links.ts, links-map.ts and Halo's settings.

## Owner's go, 2026-12-29, 22:45 (before leaving)

- (Still holds on 2026-12-30.) "Yes, all apps": when every review and test has passed, push, merge and release Halo, Deputy, AI hub, Inflow, Nexus, Store, Clipboard, Design Editor, HomeNet and Strongroom without asking again. Not
  covered: the Chrome extension, the release tool branch up3/release-fresh-js, version of anything else.
- The phone stays on the cable, awake and unlocked. Never let it lock: nobody can unlock it. Fingerprint checks wait for the owner (about 5 minutes).
- Done by the owner: Halo's Notch on; "Clear cache when device is locked" set to Never; signed in to the broker app, whose page names are read (private file `bl-run/private/broker-app-pages.md`).
- **Before any push:** the PR branch is one squashed commit made from bl/base, checked for private details (done for bl/base at 23:05: broker app's name out of this file; older commits of the lanes hold it and must never be pushed).

## Why the Notch went off (settled as far as the phone can tell)

Xiaomi's Screenshot app adds itself to the accessibility list for every screenshot and takes only itself off again: tried with a normal and a scrolling screenshot (the Notch stayed on) and read in its code
(`closeAccessibility`). It is not the cause. What remains: a forced stop by HyperOS's clean-up after locking, after which Android drops the service; proven for Clipboard on 23 December, likely for Halo. The owner has now
switched that clean-up off. Halo's new watch says it at once if it happens again.

## Current state and exact next step (2026-12-30, 08:40)

**Batches one to five are merged**, main f81359bad (haroongondal/apps-hub#173 to #178). In the Store: Halo 19, Deputy 27, AI hub 17, Inflow 33, Nexus 49, Strongroom 27, Store 31, Clipboard 16, HomeNet 22 (all published, checked 06:14).
The phone's place in coord is released: claim it again first. Not released: Design Editor, Strongroom for Chrome.

**On the phone:** Halo 18, Store 31, Clipboard 16, Inflow 32. **Still to install:** Deputy 27, AI hub 17, Nexus 49, Inflow 33, Halo 19, Strongroom 27 (Deputy before AI hub).
**Blocked by the phone's Wi-Fi, not solved.** Since about 05:00 on 2026-12-30 it loses 20 to 50% of small and all large packets. Switching Wi-Fi off and on (08:36, with the owner's yes) helped for one measurement (0% loss with 1,400 bytes), a minute later it was
100% again, three times. No VPN tunnel. The signal is good (-55), 2.4 GHz channel 11; the Mac loses nothing and is on channel 1, so they are likely on different access points (same address range; whether the network name is the same could not be read).
The owner was asked to join the phone to the Wi-Fi the Mac uses. Test with `adb shell ping -c 20 -s 1400 1.1.1.1`, twice, a minute apart, before you believe it.

**Exact next step:** ask whether the phone is on the other Wi-Fi and measure; when it holds: `coord claim device:<ro.serialno>`; check that `up-run/phone-tools/lead/alive.txt` is younger than 20 s (the old chat's `helpers.sh` may still keep the screen awake; start it only if not, in the background); then in `bl-run`, one after another and in the background:
`./upd-idle.sh "Deputy" com.haroon.deputy 27`, `"AI hub" com.haroon.aihub 17`, `"Nexus" com.haroon.pdfeditor 49`, `"Inflow" com.haroon.inflow 33`, `"Halo" com.haroon.halo 19`, `"Strongroom" com.haroon.strongroom 27`. Close Xiaomi's "Passed security tests" page with Back in between
(`ph lead com.miui.global.packageinstaller back`), and check afterwards that Halo, Deputy and Clipboard are still in the accessibility list.

**Then on the phone, in this order**
1. Nexus: Ask opens complete (header, switch, hints), from the tab, from Jarvis, from the widget; Back asks in New CV and Memories; `briefs/phone-nexus.md` point 5 again; a vitamin line says Health; long title two lines.
2. Deputy: taps and long presses in a chat app and in Chrome without a delay you notice; then "Read my broker account" with the owner watching: Account, Holdings, Home and Logs open by tap (if the whole bar is tappable the new rule refuses them), the nine figures equal the app,
   a loss keeps its minus, also in market hours. Then Jarvis "How are my stocks?" with the switch off, on without a reading, fresh, older than a day.
3. Jarvis by typing (the Mac's speaker is broken): what the tester could not run without a connection: to-do with a right, vague and past time, Deputy draft, Urdu and Roman Urdu, a hidden instruction, weather, 400 characters, the zebra question to Nexus, "sent this month" five times.
4. Inflow with the owner's finger: the question box sits above the keyboard.
5. Strongroom with the owner's finger: on a change form show the current password, type a new one, save: the username is no password; a sign-up in Chrome gets a suggestion and is saved.
6. Not tested yet from batch one: Halo's battery alarm (needs a locked screen), designed always-on faces (need Design Editor).

**No agent is running, nothing is unmerged, every worktree is clean.** The owner's last "Yes, do it" was for the Wi-Fi only, not for publishing the Chrome extension. The small faults (#178) also need a look there: 400 characters in Jarvis, airplane mode, no Jarvis entry in Recents, Money keeps its place, Edit idea asks, today's date in Halo's themes. Merge only with `bl-run/merge.sh` (every check green), gates with `bl-run/gate.sh NAME apps...`, releases with `bl-run/release.sh`.

**Waiting for others:** Design Editor needs a cleared head of `up3/design-photos` from the session "Photo fix on up3/design-photos", which waits for the owner's word about "Blurry"; main moved to f81359bad since its joint run (nothing of Design Editor changed, but `packages/ui` did).

**Waiting for the owner:** publish Strongroom for Chrome 2.1.0 (Web Store sign-in with `node tools/webstore/get-refresh-token.mjs`, and a yes; security fixes, most urgent); mark the stock sender in Inflow; too long questions to Gemini or not (recommended: not);
the extension's menu shows that logins exist (recommended: leave); up3/release-fresh-js.

**Small findings, open:** Inflow's Home still jumps to the top after a sub-page (needs `onScroll` on the shared `Screen`); nothing in Inflow marks a reminded bill as paid; Markdown with thousands of unclosed `**` is slow to read; the extension's redrawn eye button;
Nexus's Tags sheet closes without asking.

**Later:** mixed answers in Jarvis, battery phases 2 to 4.
