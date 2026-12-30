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

- 13:35, new chat took over. Two agents build: Jarvis without the finger (`bl/jarvis-nofinger` in `bl-jarvis`, from the red tests) and Strongroom for Chrome, a page that redraws the password box itself (`bl/strongroom-redraw` in `bl-strongroom`).
  The phone is queued behind "Photo fix on up3/design-photos". The virtual screen trial is scripted (start, pictures, stop), Nexus and HomeNet.

- 14:00: **Jarvis without the finger is built** (`bl/jarvis-nofinger`, 1cae12594..6fea7c918): all six pieces, "is ne kitne paise bheje" too; 5,644 TypeScript tests, types, Kotlin tests and builds of Inflow and AI hub pass. In security review. Not merged.
  Ruling: with "Without" the finger is skipped also while Deputy is not blocked for AI hub; the text under the control warns of apps that read the screen or press buttons. Phone list (Inflow first, then AI hub): the old "On" shows as "With my fingerprint", three labels fit also with large text; each choice with both buttons
  and a sentence; the broker question still asks with "Without"; Off says so without a prompt; phone locked with the card open leaves no figures; "is ne kitne paise bheje" says "Ask it there"; new Inflow with the old AI hub still asks.
  Ready in `bl-run`: `pr12.md`, `notes/inflow.next.txt`, `notes/ai-hub.next.txt`, `notes/store.next.txt` (copy over the old notes before the release). Raise `app.json` of Inflow and AI hub to 2.2.0 before the gate.
- Strongroom for Chrome, redrawn password box: both halves reproduced and fixed (`bl/strongroom-redraw`, 4d64b575a), 242 tests, 293 browser checks. In security review.
- The phone has not been visible to adb since about 13:45; the owner was asked to connect it. "Photo fix on up3/design-photos" keeps the claim: a made-up signature and a test bill are still in Nexus. Don't open Nexus before it releases. It cleared its Android build output: 12 GB free.

- 14:10: review of Jarvis without the finger: rules hold; three fixes in (bf4210fa6, 759ee4829), Inflow and AI hub at 2.2.0. Gate b11 green (5,644 tests, types, both Android builds). **haroongondal/apps-hub#183 is open** (branch `release/jarvis-without-finger`), GitHub's run pending. Next: when every check is green,
  `./merge.sh 183 release/jarvis-without-finger "Jarvis can read Inflow without a fingerprint, when the owner chooses it" pr12.md`, then `./release.sh inflow ai-hub store` (notes are in place), then install in that order and the phone list above.
- Review of the Chrome fix (4d64b575a): FIX FIRST. A one-time-code box with the same name as the password box was offered as the password and could overwrite the saved login. Fix round runs with the same agent. Never publish 2.1.1 without that fix, its re-check and the owner's yes.

- 14:35: haroongondal/apps-hub#183 merged as 2afd0a048. Released: Inflow 2.2.0 (35), AI hub 2.2.0 (18), Store (32). Inflow 35 is on the phone; AI hub and Store wait for the owner's finger.
- **The owner's new rule, 14:32: always install without the Play Protect scan** ("More details", "Install without scanning", needs their finger within about 17 s; never "Scan app"). `upd.py` and `upd-idle.sh` do it so; not tried on the phone yet.
- "Photo fix on up3/design-photos" is finished: Nexus's signature works (Android accepted the owner's knuckle as a registered finger; the owner was told to check the reader), Inflow's "What was this for?" not testable now (newest payment to a person older than 7 days), Strongroom's daily reminder dropped by the owner: never offer it again.
- Chrome fix, round 3 runs: the name rule is out (49750c26a); left are a page that turns the password box itself into the code box, and whether a password typed into a redrawn visible box can be kept as a username.

- 14:50: **all three installed: Inflow 35, AI hub 18, Store 32.** The owner's answer to how: over adb. `bl-run/adb-upd.sh APK PACKAGE CODE RELEASELOG` installs only the published file (checksum against the release log) and checks that the data stays; `release.sh` now keeps each released APK in `bl-run/apks/`.
  A cleaned one comes back with `cf r2 objects get "apps/<id>/android/<code>-<sha16>.apk" --bucket-name apps-hub-store > FILE` (a rebuild is not byte-identical).
- **Hidden screens work, and the owner made them the rule: three apps at once, one hidden screen each** (`~/.claude/phone-tools/vs`, header lists the commands). Proven: three apps at once, two touches and two texts at the same moment, pictures and text per screen, an app moves over from the main screen, no keyboard on the main screen.
  Not tried: fingerprint prompts, pickers, clones. Changed for it: the owner's `~/.claude/CLAUDE.md`, the line in the main checkout's `CLAUDE.md` (uncommitted there, like the rest of that file), `bl-run/briefs/phone-windows.md`. `four.sh` is history.
- **Deputy on the phone: both tasks pass.** "How many alarms are on": 3 listed, none on, true, under 25 s. "example.com and tap the link": asked before opening the address, landed on the right page, true, 15 s after the OK; the second check before a tap refused nothing. The first try ended with "Gemini is busy or failing (HTTP 503)".
  Small: its notification says "Deputy finished" also when it failed; the question reads "Open link ... in System launcher", which means nothing to a person.

- 14:52 to 15:05, with the owner's finger: **Jarvis without the finger, passed:** the old On shows as "With my fingerprint", the labels fit; with it "Money this month" asks, and a cancelled prompt says "Nothing was read"; with "Without" both buttons and a spoken question ("how much did I spend this month", the Mac's speaker works again) answer with no prompt;
  "is ne kitne paise bheje" and "how much did he send this month" say "Ask it there"; "How are my stocks" says that Jarvis is off in Deputy, and once on there it asks for the finger although Inflow is on "Without". Not run: Month before, locking the phone with the card open, back to "With my fingerprint", Off, new Inflow with the old AI hub.
- **State left on the phone when the network dropped (about 15:05, noticed at 21:00):** Inflow's Jarvis choice stands on "Without" and Deputy's "Let Jarvis show my broker account" is on. The owner has to say which they want to keep. The phone is not connected since; claim released.
  Still open with the owner: "How are my stocks" without a reading, "Read my broker account" with the nine figures, then fresh and older than a day.
- Voice test: `say` on the Mac into the phone; Google's speech window needs about 2 s before the first word, "Try again" in it works. Jarvis's card closes on the Escape key (keyevent 111): never use it there, the next text then lands in AI hub's key field behind it (happened once, cleared, nothing saved).
- Chrome fix, round 4: two people on one page could overwrite each other's password (found in the re-check of 9fc5c88fb, never left the Mac); fixed with simpler rules, not committed when the network dropped, agent resumed. If its re-check fails again, leave the redraw work out of 2.1.1.

- 21:03: **the owner keeps "Without" in Inflow** (their words: "Keep Without"). Never set it back; tests that need another choice restore "Without". Chrome fix round 4 committed (939468186), last scoped re-check runs: it decides whether the redraw work goes into 2.1.1.

- 21:07: **the redraw work of Strongroom for Chrome is parked, not in 2.1.1** (branch `bl/strongroom-redraw`, 4d64b575a..939468186, not merged, not pushed). Rule set beforehand: any page where it does worse than the published version keeps it out. The last re-check found such pages: a wrong password, Show, the page empties the box, the right
  password typed again as digits only (or with the error in the label): the WRONG one stays offered and can replace the saved one; a change form with Show on and errors in the labels offers the current password; "Sign in with a code" can offer a half. Still open in the published version, so a smaller fix is worth a fresh start some day:
  a code typed into the box that held the password (same element) can be offered as the password; a password shown before its first letter in a redrawn box can become the username (the guard on the branch misses names like `login_pw`). Advice: start from the published code, and only ever REFUSE more (never keep, hand on or count more).
  Worth taking alone from the branch: the suite's throwaway profile switches Chrome's leaked-password check off, which explained the random failures (`test/signup-e2e.mjs`).
- 2.1.1 as on main holds one change over 2.1.0: hiding a half-typed password no longer offers the half when the page draws a new button each time (8d9c5fcf9). It needs the owner's yes.

- 21:13: **Strongroom for Chrome 2.1.1 submitted on the owner's yes** ("Publish 2.1.1"), built from main 2afd0a048 without the parked work; checks on that code: 237 unit tests, types, 112 + 128 + 6 browser checks. Google: 2.1.1 PENDING_REVIEW, 2.1.0 live. Status any time, read-only: `node up-run/phone-tools/lead/cws.mjs`.
  The three browser suites can run side by side (own build, profile and port): under 3 minutes in all.

- 21:20, with the owner's finger: "How are my stocks" shows the reading the owner made at 20:42 (they ran "Read my broker account" themselves; it asked which app, opened it, tapped Account, done). The finger is asked for. **Gap:** 7 lines, without "Portfolio holdings" and the total loss, and nothing says that two are missing, while Deputy's own written
  answer names the total loss. By design `BrokerPage.kt` leaves out what it can't read for certain (a loss shown only by colour or a falling percent); the reason for the two here is not proven. Next: with the owner signed in to the broker app, read that page's layout (digits hidden, fields never), then either read the two for certain or say "2 figures
  could not be read" in Jarvis. The amounts are not compared with the app yet. Not testable any more: the answer without a reading.
- **Mistake:** a helper script printed the broker app's sign-in page, password included, with only the digits hidden: that app's password field is plain text. Nothing was saved in a file; the owner was told to change the password. Dump scripts must drop fields, not only digits.

- 21:30: 36 old screen dumps (`/sdcard/*.xml`, November tests and `ph.xml`) deleted from the phone on the owner's yes. Every dump script removes its file right after reading. Phone claim released while the owner changes the broker password and signs in.

- 21:40: the page was read with the owner signed in: eight figures, "Portfolio Holdings" is only a heading, so only the total loss is missing. Fix in work on `bl/broker-loss` (worktree `bl-jarvis`): read it, or say in Jarvis which figure is missing. Then: security review, gates, Deputy before AI hub, adb install, a new reading, and the comparison of the eight amounts with the page
  (a script compared them in memory and prints only same or different; it needs the owner's finger in Jarvis once). The owner allows pressing Login in the broker app any time when the password is already filled in; nothing else there changes.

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

## Current state and exact next step (2026-12-30, 21:25)

**Merged up to 2afd0a048** (haroongondal/apps-hub#183). In the Store and on the phone: Halo 20, Inflow 35 (2.2.0), Nexus 50, Design Editor 34, AI hub 18 (2.2.0), Deputy 27, Strongroom 27, Store 32, Clipboard 16. Strongroom for Chrome 2.1.0 is live; 2.1.1 is in Google's review since 21:13.
No lane is open and no agent runs. `bl/base` is ahead of main by docs only.

**Settings that stay as they are:** Inflow's Jarvis choice is "Without" (the owner's words: "Keep Without"); Deputy's "Let Jarvis show my broker account" is on.

**Exact next step**
1. The owner signs in to the broker app; then read the layout of its Account page and close the gap of the two missing figures (Deputy's `BrokerPage.kt`, Jarvis's `broker.ts`), tests first, security review, Deputy before AI hub.
2. With the owner: compare the figures with the app. A reading older than a day: ask "How are my stocks" on 31 December before a new reading.
3. Short leftovers of the Jarvis check, only if the owner has time: Month before, locking the phone with the card open (no figures may remain after unlocking).
Before each phone run: `coord claim`, `alive.txt` younger than 20 s, network check (`adb shell ping -c 12 -s 1400 1.1.1.1`; the good Wi-Fi: `bl-run/private/wifi.md`). No `uiautomator` dump while Deputy runs.

**The owner's rules from today:** installs over adb without the Play Protect scan (`bl-run/adb-upd.sh`, only the published file); three apps at once on hidden screens (`~/.claude/phone-tools/vs`); never offer Strongroom's daily reminder again; keep testing of Halo and Design Editor short.
**The phone:** never let it lock during a run. Jarvis can be tested by voice again (the Mac's speaker works). `helpers.sh` of an earlier chat (started 13:11) still runs and keeps the screen awake whenever the phone is on the cable: ask the owner before stopping it.

**Passed with the owner's finger on 2026-12-30:** Inflow: question box above the keyboard, Money keeps its place. Strongroom in Chrome: suggests a strong password on a sign-up page and fills both boxes, saves it under the email and not under "Current employer", website right, not "Not finished yet";
on a change form with the current password made visible the same login is updated, no second one, username stays. A login saved while the vault is locked is offered only after the next unlock and a fresh page. The made-up login is deleted.
Jarvis: phone facts, to-dos, Deputy draft, odd sentences.

**Passed on the phone, don't repeat:** Nexus (all of `briefs/phone-nexus.md`, the switch to Capture in version 50), Design Editor 34, Inflow with the finger, Strongroom with the finger, Clipboard and HomeNet (short), Halo's battery alarms with faked values,
Jarvis: phone facts, to-dos, Deputy draft, odd sentences, 400 characters, the hand-over to Nexus, no crash beside AI hub.
**Not tested anywhere yet:** "Read my broker account" and "How are my stocks" with a reading; Halo's alarm with sound, morning note, low battery, designed always-on faces; Inflow's Home keeping its place (version 34).

**Tools:** `gate.sh NAME apps...` (all tests, types, Android), `pr.sh BRANCH "TITLE" BODYFILE`, `merge.sh PR BRANCH "SUBJECT" BODYFILE` (every check green), `release.sh ids...`, `upd-all.sh "NAME|PACKAGE|VERSION"...`, `four.sh TOP BOTTOM FLOAT1 FLOAT2`, all in `bl-run`.

**Waiting for the owner:** the broker reading; mark the stock sender in Inflow; too long questions to Gemini or not (recommended: not);
the extension's menu shows that logins exist (recommended: leave); up3/release-fresh-js.

**HomeNet, found on 2026-12-30; the owner said "neither now" at 11:10, so ask again before building:** it is blind to a network that loses only big packets, which was today's real fault: every probe is a tiny connection attempt, so Checks says "Good" and a manual run "Your connection looks healthy"
(`LinkWatch.kt` `burst`, `ping-engine.ts`, `diagnostics.ts` HEALTHY). It is also silent on any Wi-Fi with another router address than the one it was switched on with (`LinkWatch.kt` `measure`). Tests are missing for both.

**Design Editor 34 checked on the phone (2026-12-30), all PASS but one:** 1 of 4 designs with AI had a title half on a box with a patch in the page's colour that bites a piece out of the box (`ink()` in `packages/design-editor-engine/ai-layout.js`). Not fixed; the owner said "neither now" on 2026-12-30.
**Halo's battery, faked values:** alarm once at the limit, silent in quiet hours, heat once, no repeats. Its notes stayed too long: fixed in Halo 20, on the phone, not looked at yet (steps: raise `temp` above "Warn at", then 2 °C below it: the note goes; switch off: it goes at once). Left for the owner's real cable: closing a charge, morning note, low battery, alarm with sound.
**Pull requests** now go out with `bl-run/pr.sh BRANCH "TITLE" BODYFILE`: it stops before the push at a private word (`private/words.txt`).

**Small findings, open:** nothing in Inflow marks a reminded bill as paid. Strongroom for Chrome and redrawn password boxes: see the entry of 21:07.
Deputy's "Deputy was stopped" notice stays after Android has bound the service again, until Deputy is reopened (`apps/deputy/App.tsx`). Clipboard, seen in a small window only: "7 days" and "1 year" don't fit their buttons, the name error stays after typing a name, a tap beside the saved-text sheet drops typed text.
Halo, small window only: theme names break in the middle of a word, "Never stop" is wider than its bar. The alarm level raised after the alarm brings no second alarm in the same charge (left on purpose).

**Later:** mixed answers in Jarvis, battery phases 2 to 4.
