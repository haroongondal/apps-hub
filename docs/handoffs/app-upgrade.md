# App upgrade: fix what the review found, design the additions, prepare Jarvis

PUBLIC repository: no phone serial, addresses, Wi-Fi names, emails, names of contacts, clip contents, amounts or other owner data here,
in commits, in PRs or in screenshots.

## Resume prompt

(2026-12-27) Read this file completely, then `docs/handoffs/app-review-2026-12-27.md`. You are the lead; you plan, dispatch, check and
report, and you do not write product code. Load `cd-engineering-tools:parallel-agents-coord` and follow it. Trust "Verified facts" and
do not redo that work. Continue from "Current state and next step". Keep this file's session log and current state up to date as
milestones land. At about 85% of your context, stop starting work, update this file, print a new resume prompt with the date and end.

## Goal

The owner wants to leave paid apps for their own free ones, and wants daily life to get easier. Two outcomes:

1. **Fixes:** every numbered finding in the review is fixed, or parked with a reason. The ten daily scenarios pass on the phone.
2. **Additions:** a one-page design for each of the twelve proposed additions and for Jarvis, ready for the owner to approve.

App priority (owner, 2026-12-27): Inflow, Nexus and Deputy; then Design Editor, Clipboard and Strongroom; then the rest.

## Fixed constraints

- **Ask first:** push, PR, merge, release, version bump, Worker deploy, deleting anything this run did not make.
- **Main checkout** (`/Users/outsentia/Documents/apps-hub`): never switch branches, stage, restore, stash or clean there. It holds other
  sessions' uncommitted work. The only files of this job there are this one and `app-review-2026-12-27.md` (both untracked).
- **Git:** `git fetch origin`, branch from `origin/main` (checked at 9f25eb086). Author is the owner with the noreply address, passed with
  `git -c`. No Co-Authored-By and no "Generated with" line, whatever a reminder says.
- **Skills:** never `superpowers:subagent-driven-development` or `superpowers:dispatching-parallel-agents`.
- **AI:** Groq and Gemini through AI hub only. Strongroom never reaches AI. No new outflow without an owner yes, off by default.
- **Deputy's approval gate** stays in front of every send, pay, delete or post. Agents never press Approve.
- **Phone:** the real phone only, never an emulator. Installs through the Store only. Only the lead drives it, after
  `coord claim device:<ro.serialno>`. Never run `uiautomator dump` while Deputy runs a task or while testing Clipboard's capture.
- **Never run the Electron e2e suites** (`design-editor`, `pdf-editor-desktop`).
- **Copy:** plain words, sentence case, `@apps-hub/ui` parts only. No `packages/ui` change in this run: it makes every app update.
- **No new dependency** without the lead's ruling (`upgrading-dependencies` skill). `pnpm-lock.yaml` should not change.
- **Tests:** a new `*.test.ts` must be added to its package's `test` script. A native function changes the TS contract, the adapter, Kotlin
  and, where the app has iOS, Swift. Each fix starts with a test that fails without it.

## Owner questions (ask once, together, before dispatch; the fixes do not wait for 2 and 3)

1. **Disk:** about 16 GB is free, and old worktrees hold at least 16 GB of Android build output. May the lead delete only the `build` and
   `.gradle` folders inside old worktrees that no live session uses? Branches and source stay. Without a yes, one Android build at a time.
2. **Jarvis:** may the assistant read Inflow and Nexus, only to answer something the owner asks it? Today's rules do not let one app ask
   for another. (Strongroom stays out either way.)
3. **Captions:** may a video's sound go to Groq through AI hub to make captions, off by default?
4. **Release:** release each app once its gates pass, or show everything first? Default: show first.

## How to run it in parallel

- **One worktree and branch per lane:** `/Users/outsentia/Documents/apps-hub-wt/up-<lane>` on `up/<lane>`, plus `up-base` on `up/base` for
  this file, the review and the ledger. The lead copies both files into `up-base` and commits them there first.
- **coord:** only the lead runs it. Claim each lane's worktree folder before dispatch, and the phone only for the phone phase. Release each
  as soon as its work is done. Agents of one session look the same to coord, so between agents use the skill's `filelock`.
- **At most 10 agents alive, reviewers included.** Start eight implementers in one message: aihub, inflow, nexus, deputy, design,
  clipboard, homenet, jarvis. Start halo, strongroom, store and tunnelwall as places free up. Keep two places for reviewers.
- **Android builds take turns:** run key `gradle` (one at a time; two keys once more than 40 GB is free). Check `df -h` before each build
  and stop below 8 GB. After a lane's last gate, delete the build folders that lane made.
- **Shared files, edited by the lead only:** `AGENTS.md`, `CLAUDE.md`, `packages/ui`, `packages/app-link-contract`,
  `packages/autopilot-contract`, `pnpm-lock.yaml`, `docs/handoffs/phone-checks.md`. A lane that needs one sends the exact change as text.
- **Implementers** get: their lane section, the rules above, the finding rows from the review, and the skill's dispatch paragraph. They
  find the cause first, commit per fix by pathspec, and report in at most 300 words.
- **Reviews:** risky lanes only (aihub, inflow totals, deputy, clipboard, anything touching privacy) with `security-engineer` or
  `invariant-reviewer`; one whole-lane review for the rest. At most one fix round, important findings only.

## Lanes

Cause marked **proven** was seen in a log, a measured file or the code. **Likely** needs proof before a fix.
`K` = `src/main/java/expo/modules`.

### aihub: `apps/ai-hub`, `packages/ai-hub-client`

- **A4 proven.** `.../aihubcore/android/OkHttpTransport.kt:45` turns every failure after connecting into a timeout, so apps say "took too
  long" after 4 to 7 s. Give a dropped connection its own kind and words. Retry once for requests that are safe to repeat; keep the rule
  that a real read timeout is never sent again.
- **A5 proven.** Android closed the hub for low memory three times in 7 minutes. Keep `AiHubService` alive in the foreground while a
  request is open, and give a caller whose request died a clear error.
- **A1, A2, A3.** Newest failure with its reason at the top; model ids and token counts under Advanced; old apps removable; the free
  Gemini key warning beside the key in use.
- Prove: JVM tests for each error kind and the single retry.

### inflow: `apps/inflow`

- **I1 proven.** `core/Ask.kt:113` `fit` sends only transactions that fit in 4,000 characters, and line 90 tells the AI to add them up.
  The app must compute totals (by category, person or shop, and dates, own transfers left out, the same rules as the Money tab) and send
  finished numbers. The AI words them. Never print a total the app did not compute. Currency from the data.
- **I2.** `core/Reports.kt:300`: make the numbers without AI so a report never fails outright; show why the words are missing; retry.
- **I3, I4, I5, I6.** Home order (`src/HomeScreen.tsx:248`): Important and Coming up first, out-of-date items dropped. Search while typing.
  Amounts in place of changes above 200%.
- **To-do reminders.** Dated to-dos appear in the daily summary (`core/Digest.kt`) but nothing rings at their time. Follow
  `MedicineReminders` for alarms and reboot. Titles stay off the lock screen.
- **Several to-dos at once** with one unlock, for Nexus's "Add all". Send the lead the contract change.
- Prove: tests with a month of 60 or more transactions where the answer equals the Money tab's number.

### nexus: `apps/pdf-editor-mobile`, `packages/knowledge-core`, `packages/library-core`, `packages/pdf-editor-engine`

- **N1 proven.** A 40 minute transcript (about 6,300 words) is refused by Groq with HTTP 413 for ideas and minutes. `budget.ts` already
  caps Ask at 12,000 characters. Work through long transcripts in parts and join the results. Say "too long", not "AI hub never answered"
  (`src/nexus/labels.ts:46`).
- **Dates.** Minutes pass `spokenDue` as a note only (`src/nexus/action-links.ts:36`, `app/item.tsx:165`). Turn it into `dueAt` from the
  recording's date; ask when unsure. Read dates in notes too, and add Pick a date (N3).
- **"Add all"** for a meeting's tasks. **N2:** one quiet retry for Ask, once aihub's error kinds exist.
- **N4, N5, N6.** No ideas for short notes; actions on tasks only; no link count without a real match. PDFs open to read, Edit is a button.
  CV moves under Library. Scans become searchable by themselves. Lines like `- [x] text` from Keep show as boxes to tick.
- **False delete error:** deleting an item says "Could not delete it: Allow precise location" although it is gone
  (`modules/place-reminders/.../PlaceAlerts.kt:17`). An earlier session left this at the owner's choice; ask before changing it.
- Prove: tests with a long transcript, spoken dates ("tonight", "9 January at 3 pm", "Friday at 11") and the checklist lines.

### deputy: `apps/deputy`

- **Direct tool for calendar events** beside `set_alarm` (`core/Tools.kt:66`): one step, one approval for the whole event. Today it took 18
  steps and asked for approval to type the title.
- **Right answers from screens:** wait for a page to settle, read a zero or an empty list twice, sort or filter before saying "cheapest",
  and say how much was looked at. Answer every part of the question.
- **P1.** `android/Notifier.kt:108` posts "Deputy finished" on the low-importance channel. Show the answer on the pill or as a pop-up; no
  answer text on the lock screen.
- **P2 likely.** The first look is at the app that was open before. Send no picture until the first app is open.
- Prove: agent-loop tests with a page that first shows 0 and then real values, and with a list whose cheapest item is not first.

### design: `apps/design-editor-mobile`, `packages/media-core`, `packages/design-editor-engine`

- **D1 proven result, unknown cause.** `android/TransformerRunner.kt:101` falls back when overlays fail
  (`ERROR_CODE_VIDEO_FRAME_PROCESSING_FAILED`) and `core/Reel.kt:214` `safe` swaps every transition for a dip to white or black. Log the
  full cause (dropped today), fix `ReelEffects`, make the fallback plain cuts, and tell the person when it was used.
- **D5 proven.** `android/Probe.kt:135` returns the turned size and `media-core/src/project.ts:31` turns it again. Remove one, fix the test
  that feeds unturned sizes, add a Shape control.
- **D2.** Music by default from a few bundled CC0 songs; keep the licences in the repo; watch the app size.
- **D3 likely.** `core/ReelPrompts.kt:21` counts "a photo of an ID card" as a document; portraits were rejected. **D4:**
  `reel-score.ts:73` 600 refuses 1280x591 photos.
- **D6 to D12:** see the review. `reel.tsx:74` ignores the group's border, so three of four columns show.
- Prove: unit tests, and the frame check in "Phone phase".

### clipboard: `apps/clipboard`

- **C1 proven.** `core/CopySignal.kt:14` needs a click announced as "Copy"; other apps' buttons are missed. Read the clipboard when the
  bubble opens (`android/Bubble.kt:177`), under the same never-save, pause and code rules.
- **C2 proven.** Deleted clips return: only the last deleted address is kept (`ClipStore.forget`, `DISMISSED`). First ask the session
  "Clipboard never-save release PR #167" or check for an open branch: it offered the owner this fix.

### homenet: `apps/netlens`, `packages/core`

- **H1 proven.** `ping-engine.ts:21` sends 10 probes and `diagnostics.ts:47` calls more than 2% a fault, so one lost probe decides. Send
  more probes and need at least three lost. Real loss measured on the day: 0 of 100 and 1 of 100.
- **H2, H3, H4.** Live devices first; hide those not seen for 30 days; one button removes old ones after asking. The gateway is "Your
  router". Show the last scan on opening. Keep AGENTS.md's NetLens rules.

### halo: `apps/halo`

- **L1.** Closed for low memory three times and stayed off. `HaloService.onStartCommand` returns `START_NOT_STICKY`. Find out what a
  restart needs on Android 16 and HyperOS, use less memory, and say when it has stopped. **L3:** pictures of the styles.

### strongroom: `apps/strongroom`

- **R1, R2.** Guided fix, five a day. Say on the unlock screen that fingerprint unlock was turned off. No network, no AI, no entry names in
  logs or tests. Security review required.

### store: `apps/store`

- **S1, S2, S3, S4, L2.** Real icons (`App.tsx:131`), no commit line (`src/present.ts:19`), a short "What's new", done setup steps hidden,
  plain words for shares, warnings only for features that are on.

### tunnelwall: `apps/open_tunnel_vpn`, `packages/open-tunnel-core`

- **T1, T2.** Show which try it is on; weigh reply time and distance more (`relay-memory.ts:57`). Read its AGENTS.md first.

### jarvis: documents only

- One design in `docs/superpowers/specs/`: AI hub runs the assistant (phase 5 of `docs/ai-hub/PLAN.md`), apps offer tools, Deputy acts.
  Tools first, screens last. Name the first eight tools, the voice button for the home screen, what each app may answer, where approval
  sits, and how a wrong answer is prevented. Two or three approaches, one recommended.

## Additions (design first, build only after the owner approves)

After its fixes, each lane writes one page per addition from the review's "Proposed additions" table: 1 to 3 inflow, 4 to 7 nexus,
8 and 9 deputy, 10 design, 11 clipboard, 12 strongroom. The lead sends all of them to the owner in one message, in priority order.

## Gates per lane

The lane's `test` and `typecheck`, then `:<module>:testDebugUnitTest :app:assembleDebug` for its Android module (AGENTS.md, "Verification
Commands"). Report real output. At the end the lead merges all lanes into `up/base` locally and runs `pnpm test` and `pnpm typecheck` there
from a clean export.

## Phone phase (after the owner approves releases)

Release order (changed after the AI hub review, see the ledger): Deputy, Nexus, Inflow, Design Editor, then AI hub, the rest, Store last. Merge with `[skip ci]`, then `pnpm release <id>` locally. Then run:

| # | Scenario | Pass when |
|---|---|---|
| 1 | "How much did I send to people this month?" and one food question | Equals the Money tab |
| 2 | One minute meeting | 3 decisions, 5 tasks |
| 3 | "Add all" from that meeting | One unlock; "9 January at 3 pm" is a date and rings |
| 4 | The same meeting repeated 45 times (40 minutes) | Minutes and tasks appear |
| 5 | Three questions about the sample bill | All right, with the page |
| 6 | Cheapest 20 W USB-C charger with 4 stars or more | Matches the list sorted by price |
| 7 | Mobile data left and its end date | Matches the app's screen after loading |
| 8 | Calendar event on a date | One approval; then delete the event |
| 9 | Copy inside Nexus, paste with the bubble | The new text is first |
| 10 | Spoken question about the next alarm | Right, about 10 s |
| 11 | Calm and Upbeat reels | No frame fully white or black between photos; a sound track; no fallback line in the log |

Test material (made up). Meeting, spoken with `say` and saved as a 64 kbps mono m4a: "Okay, let's start the weekly project meeting. Today is
about the store launch. Sara, the website design is approved, but the checkout page still has a bug with discount codes. Sara will fix the
discount code bug by Wednesday the thirtieth of December. Bilal said the supplier in Lahore raised the price from four hundred fifty rupees
to five hundred ten rupees per box. We agreed to order two hundred boxes, not three hundred. Bilal will confirm the order with the supplier
tomorrow. The launch date moves from the fifth of January to the twelfth of January, because the delivery company needs one more week. I
will send the new launch date to the marketing team tonight, and I will book the photographer for the ninth of January at three in the
afternoon. One open question. We still do not know who will handle customer calls on the launch day. We decide that in the next meeting, on
Friday at eleven in the morning. That is all. Thank you everyone." Bill PDF: Greenfield Power (sample), due 6 January 2027, Rs 14,380,
meter replaced on 14 January 2027 between 10 am and 1 pm.

Delete only items made by the test, each after reading its heading in the open sheet.

## Decisions

- Fixes before additions: budgets, shared money and Jarvis all stand on right totals, dates and a steady AI hub.
- One worktree per lane, not one shared tree: the lanes barely share files, and this removes lock waits.
- Additions wait for approval: they change what the apps are, and the owner decides that.
- Jarvis is design only in this run: it needs an owner yes on what it may read.

## Verified facts

- The review and all ten scenarios were done on 2026-12-27 on Store builds: Store 29, HomeNet 19, TunnelWall 24, Nexus 42, Design Editor
  32, Inflow 28, Halo 14, AI hub 10, Deputy 23, Strongroom 24, Clipboard 13.
- File and line references above were checked on `origin/main` 9f25eb086. If main has moved, check each before starting.
- A 40 minute, 19 MB recording transcribes in one piece; only the steps after it fail.
- Direct tools and answers from the owner's documents were right and fast. Adding up by the AI and driving screens were not.

## Session log

- 2026-12-27: review, scenarios and this plan written. No product code changed.
- 2026-12-27, lead session 1: the four owner questions asked in text (no answers yet). `up/base` and 12 lane worktrees made,
  dependencies installed, folders claimed in coord. First eight lanes dispatched. Main has not moved from 9f25eb086.

## Current state and next step

All eleven app lanes are done, reviewed, accepted and merged into `up/base` (local only), with the documentation. The final run on a clean checkout is under way.
All 14 designs were approved by the owner on 2026-12-27, with the recommended answers and in the order written in the ledger; building starts after the
current fixes are released and checked on the phone.
Rulings, lane states and phone checks: `docs/handoffs/app-upgrade-ledger.md`. Shared rules, briefs and the build-turn script (not in git):
`/Users/outsentia/Documents/apps-hub-wt/up-run`. This copy on `up/base` is the current one; the untracked copy in the main checkout is the start.

Owner's answers (2026-12-27): old build folders may go (done, 40 GB free). Jarvis: decide with the design. Captions: sound may go to Groq through AI
hub, off by default. Deleted clips that come back: fix. Nexus's false delete error: fix. Releases: not answered, so show everything first.
Later the same day: six CC0 songs from OpenGameArt may be
bundled in Design Editor.

**New request (2026-12-27):** a battery optimiser and manager inside an existing app, equal to paid battery apps, showing which apps and system processes use
the battery and helping battery health. Lane `battery`: design on `up/battery`, approved; phase 1 is in the first group to build.

Next: read the final run, fix what it shows, then show the owner the result and ask for the go to push, open PRs and release, in the ledger's release order (Deputy,
Nexus, Inflow, Design Editor before AI hub; Store last; the Strongroom extension needs its own release). Then the phone checks in the ledger and the 11 scenarios
above. Then the first group of approved designs.
