# UX audit: making today's features meaningful

Status: research only, written 2026-12-03 against branch `wave-22` (1bb80d45). No code changed.

Scope:
- Every app's screens: React Native `App.tsx`, `src/` and `app/`, plus the Electron and Chrome extension pages.
- Read in code. Nothing was run on a phone or in Electron, so every finding needs a phone look before it is built.
- Existing features only. Each fix uses `@apps-hub/ui` components, sentence-case plain copy, and keeps every privacy
  rule in AGENTS.md (nothing new leaves a phone, switches stay off by default, the lock screen shows titles only,
  nothing starts without the owner's tap).

Ranking: **impact** is how often the owner meets the problem and how much it spoils the feature (H, M, L).
**Effort** is S (under half a day), M (1 to 2 days) or L (3 days or more).

## 1. Top 10 findings (owner impact first)

| # | App | Problem | Fix | Impact | Effort |
|---|---|---|---|---|---|
| 1 | Design Editor | Make a reel picks receipts, screenshots and memes, letterboxes photos, and has no motion, transitions, beat or preview | `reel-spec.md` Phases 1 to 3 | H | L |
| 2 | HomeNet | Unnamed devices show as a bare IP address in the device list, although `deviceGuess` already makes "iPhone or iPad" for notifications | Use the guess as the row title for unnamed devices | H | S |
| 3 | Clipboard | The settings (pause, never-save apps, Nexus switch) sit above the clip list on the one screen, so the clips start below the fold | Clips first; settings move to a Settings sheet behind a header button | H | S |
| 4 | Inflow | Ask AI is a dead end when AI is off ("Turn on AI in Settings…" with no button), keeps one answer only, and offers no example questions | A "Turn on AI" button, 4 example questions, and this session's questions kept on the screen | H | S |
| 5 | Inflow | A suggestion row shows only a title, a kind and Run or Skip. The owner cannot see what Run will do or which message it came from | An expandable row with "From <sender>, <time>" and the planned action in one line before Run | H | M |
| 6 | Deputy | A failed or capped task ends with a notice but no next step. The step list is full of developer timings ("model 1.2 s, action 0.3 s") and dollars to four decimals | "Try again" and "Change the task" buttons on the ending; timings behind "Details"; cost to 2 decimals | H | S |
| 7 | Halo | The Briefing and Waiting switches stay silent when the other app's switch is off. The owner sees nothing and cannot tell why | A status line per switch ("No briefing from Inflow yet. In Inflow, turn on Show my morning briefing in Halo.") with an Open Inflow button | H | M |
| 8 | Strongroom | Password check (weak, reused, well-known) is buried in Settings, and the vault never says it found anything | A one-line vault notice with counts only ("3 reused passwords") linking to Password check | M | S |
| 9 | Design Editor | The four templates are a shop sale, a Steve Jobs quote, a studio open night and a bag launch. None fits a personal phone | Replace with Eid Mubarak (Urdu and English), birthday, invitation, "for sale" status and a thank-you card | M | M |
| 10 | AI hub | A first run shows "Add a Gemini or Groq key to start." with no way to get one, and apps waiting for permission sit at the bottom | "Get a free key" rows that open the provider's key page in the browser; waiting apps shown first with Allow | M | S |

## 2. Findings by app

Format: **file**, then the problem, then the improvement, then impact and effort.

### 2.1 Design Editor mobile (`apps/design-editor-mobile`)
- **D1. Reel.** `app/reel.tsx`, `packages/media-core/src/reel.ts`, `android/ComposeBuilder.kt`.
  - Problem: see `reel-spec.md` section 2.
  - Fix: build `reel-spec.md`.
  - H, L.
- **D2. Free songs: no listening before Add.** `src/media/FreeSongs.tsx`.
  - Problem: songs are chosen by name and length only. Add downloads the preview straight into the reel.
  - Fix: a Play button per row that streams the same `preview-hq-mp3` the Add button already fetches. It uses the
    same host check (`FREESOUND_HOST`), only on the owner's tap, so there is no new kind of network flow.
  - M, S.
- **D3. Free songs: key setup friction.** `src/media/FreeSongs.tsx`.
  - Problem: the panel is useless until the owner makes a Freesound account and pastes a key, which takes four
    steps in prose.
  - Fix: an "Open Freesound's key page" button, and a "Paste" button that reads the clipboard only on that tap.
    Longer term, the bundled CC0 songs question in the reel spec (section 10c).
  - M, S.
- **D4. Templates are not for this owner.** `packages/design-editor-engine/app.js` `TEMPLATES` (Sale, Quote with a
  Steve Jobs line, Event, Launch).
  - Fix: personal templates with placeholder text the owner edits:
    - Eid Mubarak (Noto Naskh Arabic is already vendored);
    - birthday;
    - wedding or dinner invitation;
    - "For sale" WhatsApp status;
    - thank-you note.
  - Keep `templateThumb` and `applyTemplate` as they are.
  - M, M.
- **D5. Reel entry hidden on Photos until the index exists.** `app/(tabs)/photos.tsx`.
  - Problem: the button appears only in the "ready" view, although a date-only reel needs no search tool.
  - Fix: show the "Make a reel from my photos" row on the get-tool and preparing views too, with the subtitle "Works
    with dates now; words need the search tool".
  - L, S.
- **D6. Clean up and the reel disagree.** `core/ReelQuality.kt`.
  - Problem: Clean up's "Screenshots" group exists, but the reel ignores screenshots.
  - Fix: covered by `reel-spec.md` section 4.3. Also link "Left out" photos to Clean up ("12 screenshots. Clean them
    up").
  - M, S.
- **D7. Media tab has no "last result" shortcut.** `app/(tabs)/media.tsx`.
  - Problem: after a job, the result lives only in the Queue tab.
  - Fix: a "Last made" row at the top (name, Play, Share) from the queue's newest done job.
  - L, S.

### 2.2 Inflow (`apps/inflow`)
- **I1. Ask AI dead end and lost answers.** `src/AskScreen.tsx`, `src/aiHub.ts` (`AI_OFF_ASK`).
  - Problems:
    - the AI-off `Notice` has no action;
    - each Ask clears the previous answer, and switching tabs loses it;
    - the only example is the placeholder.
  - Fixes:
    - the notice gets "Turn on AI", which opens Settings at the Use AI row;
    - 4 example chips: "How much did I spend on food this month?", "What bills are due this week?", "When did I last
      pay the electricity bill?", "Who messaged me about the meeting?";
    - this session's questions and answers are kept in screen state only. Nothing new is stored, so there is no
      privacy change.
  - H, S.
- **I2. Suggestions say too little before Run.** `src/SuggestionsScreen.tsx` `SuggestionRowItem`.
  - Problem: Run on a reply, bill or event row runs with no preview of the action or its source.
  - Fix: a subtitle line from data Inflow already holds ("Reply to Sara, WhatsApp, 10:42" or "Bill from K-Electric,
    due Fri"), and a one-line "Run will: draft a reply in Deputy" note. The message text stays in the app and is
    shown only while unlocked, as today.
  - H, M.
- **I3. Error copy blames the app and gives a chore.** `src/SuggestionsScreen.tsx`:
  - RUN_ERROR, SKIP_ERROR, PAY_ERROR and DONE_ERROR all say "Close and reopen the app, then try again."
  - Fix: a "Try again" action on the notice that repeats the call; "close and reopen" stays only as the second
    sentence.
  - M, S.
- **I4. Groups holding one row of the same name.** `src/HomeScreen.tsx`: "Health" group with a "Health" row, "All
  apps" group with "See every app".
  - Fix: a single row each, inside the nearest group. Health shows today's steps or the next medicine time as its
    subtitle while unlocked, from data already on the phone.
  - M, S.
- **I5. Health is hard to find.** `App.tsx`: Health sits under Home at the bottom.
  - Problem: medicines and the Doctor summary sit two levels down.
  - Fix: when a medicine reminder is due today, show a "Next medicine 21:00" row in "Coming up" that opens Medicines.
    It stays in-app only, nothing on the lock screen.
  - M, S.
- **I6. Empty lists with no next step.**
  - Files: `src/TodosScreen.tsx` ("You can add your own with Add", while Add is a small header button away from the
    text), `src/SuggestionsScreen.tsx` ("No suggestions yet"), `src/PartyScreen.tsx`.
  - Fix: `Empty` with an action. To-dos gets "Add a to-do". Suggestions gets "Choose what Inflow suggests", which opens
    Autopilot settings.
  - M, S.
- **I7. Settings is one long page of switches.** `src/SettingsScreen.tsx`.
  - Problem: Setup, Autopilot, health, briefing, Nexus, kept-from-AI, renamed senders, apps and saved media are all on
    one page. Links to other apps are mixed with storage.
  - Fix: group under four headers that are each one row to a sub-screen: Setup, AI and Autopilot, Your other apps,
    Saved data. The switch texts stay word for word.
  - M, M.

### 2.3 Deputy (`apps/deputy`)
- **P1. No next step after a failed task.** `src/RunPanel.tsx` `ENDINGS`.
  - Fix: under the ending notice:
    - "Try again" (same text, through the same `startRun` and gate);
    - "Change the task" (puts the text back in the field);
    - for `capped`: "Raise the limit", which opens Settings > Limits.
  - H, S.
- **P2. Developer detail in the owner's view.** `src/RunPanel.tsx` `StepRow`, `src/History.tsx`.
  - Problem: "(model 1.2 s, action 0.3 s)" on every step, and `$0.0042` on every run and in History.
  - Fix: steps show the action and its result. Timings move behind a "Details" row. Cost shows "under 1 cent" or
    "$0.04".
  - M, S.
- **P3. Debug tool in the release build.** `src/SettingsScreen.tsx` `DumpPanel` ("Read another app", footer "Debug").
  - Problem: it is rendered for everyone.
  - Fix: show it only in `__DEV__`, or under a collapsed "For troubleshooting" row at the very bottom.
  - M, S.
- **P4. Tasks tab is one long scroll.** `App.tsx` stacks Task, Drafts, Saved tasks and History.
  - Problem: a draft from Inflow or Design Editor waits below the fold.
  - Fix: when drafts exist, a "1 draft waiting" `Notice` with Open sits above the task field.
  - M, S.
- **P5. Model prices as editable settings.** `src/SettingsScreen.tsx` "Prices in dollars per million tokens".
  - Fix: collapse under "Advanced", prefilled and read-only unless the owner uses a custom address.
  - L, S.

### 2.4 HomeNet (`apps/netlens`)
- **H1. Devices named by IP.** `src/screens/ScannerScreen.tsx` row title uses `displayNameFor`
  (`packages/core/src/device-names.ts`), which falls back to `lastIp`.
  - Problem: phones with private MAC addresses and no hostname show as "192.168.1.23".
  - Fix: fall back to `deviceGuess(openPort)` from `packages/core/src/new-devices.ts` ("Probably an iPhone or iPad"),
    with the IP in the subtitle as today. Then a "Name it" chip that opens the existing rename field.
  - H, S.
- **H2. Diagnostics verdict does not lead anywhere.** `src/screens/DiagnosticsScreen.tsx`.
  - Problem: when "Router to internet" fails, the row says "Restart it", but the existing "Restart the router with
    Deputy" lives on the Router tab.
  - Fix: on that verdict, a button that switches to the Router tab, scrolled to the Deputy card (Android only, hidden
    where `supported` is false).
  - M, S.
- **H3. Who's home with no people tagged.** `src/screens/HomeScreen.tsx`.
  - Problem: when nobody is tagged, a `Notice` explains in prose ("Open a device on the Devices tab and fill in Whose
    phone is this?") but offers no button.
  - Fix: "Tag a phone" opens the Devices tab filtered to likely phones (port 62078 or a Bonjour phone name) using the
    same suggestion rule as today.
  - M, S.

### 2.5 Clipboard (`apps/clipboard`)
- **C1. Settings push the clips down.** `App.tsx`: the header, Saving group, never-save picker and Other apps group come
  before the search field and the list.
  - Fix: the list header becomes the status notices, then Search, then the list. Saving, Never save and Other apps
    move into a `Sheet` opened by a "Settings" header button.
  - H, S.
- **C2. Empty search with no way out.** `App.tsx` "No clips match".
  - Fix: an `Empty` action "Clear search".
  - L, S.

### 2.6 Nexus (PDF Editor mobile, `apps/pdf-editor-mobile`)
- **N1. Ask Nexus empty state.** `app/(tabs)/index.tsx` `empty`.
  - Problem: "Ask your library" gives no examples.
  - Fix: 3 example chips built from the owner's own recent item titles ("What did we decide in <latest meeting>?",
    "Summarise <latest PDF>"). Text only; nothing is sent until the owner taps Ask.
  - M, S.
- **N2. No Scan in the Stream composer.** `app/(tabs)/index.tsx` composer buttons.
  - Problem: the buttons are mic, meeting, photo and PDF. Scanning a receipt or document needs Library > Add.
  - Fix: a "Scan a document" `IconButton` that pushes `/scan/capture`.
  - M, S.
- **N3. Two searches that do not know each other.** `app/(tabs)/library.tsx`.
  - Problem: Library search is keyword search; Ask is meaning-based.
  - Fix: "Nothing found" gets "Ask Nexus instead", which opens Stream in Ask mode with the words filled in.
  - M, S.
- **N4. "Ideas" are not actionable.** `app/item.tsx` "Ideas" group.
  - Fix: each idea row gets the same "Add to Inflow" and "Do with Deputy" actions that Minutes action items already
    have. Same intents and `trustedActivity` check, and only for the owner's own items, as today.
  - L, M.

### 2.7 TunnelWall (`apps/open_tunnel_vpn`)
- **T1. Two connect surfaces.** `src/ui/home-screen.tsx`.
  - Problem: the docked `TunnelShield` connects, and the Servers group repeats "Connect to the best relay" as a row.
  - Fix: keep the shield as the one primary action. The row becomes "Country", "Choose a server" and "Refresh".
  - M, S.
- **T2. Jargon and an odd tone.**
  - "N cached" pill: say "N servers".
  - "Refresh relay list" in warn tone: use neutral.
  - "Settings" group holding one "Settings" row: use a header button.
  - L, S.
- **T3. First run before a list exists.** `src/ui/server-sheet.tsx` "No servers cached yet".
  - Fix: an `Empty` action "Get the server list", which runs the same refresh.
  - M, S.

### 2.8 Halo (`apps/halo`)
- **A1. Silent links.** `src/LinksScreen.tsx`.
  - Problem: Waiting, briefing and red pulse depend on a switch in Inflow, Deputy or TunnelWall. Only the TunnelWall
    footer says so, and nothing says whether data arrives.
  - Fix:
    - under each on switch, a status line from Halo's own last read: "3 waiting from Inflow, read 10:42", or "Nothing
      from Inflow yet. In Inflow, turn on <switch name>";
    - an "Open Inflow" button through an explicit intent after `AppLinkTarget.trustedActivity`.
  - Counts only, never text on the lock screen. Same rules as today.
  - H, M.
- **A2. "Halo is not running. Turn the lights off and on again."** `src/HomeScreen.tsx` `statusLine`.
  - Fix: a "Restart Halo" button that does the off-and-on for the owner.
  - M, S.
- **A3. Five tabs plus eight sub-screens.** `App.tsx`.
  - Problem: Rules, Edges, Links, Backup and Diagnostics are reached only from Home rows.
  - Fix: keep the tabs, and add a one-line hint under each Home row's title showing its current state ("Hidden in 3
    apps", "2 links on").
  - L, S.

### 2.9 Strongroom (`apps/strongroom`)
- **S1. Password check is buried.** `src/SettingsScreen.tsx` "Your passwords" > Password check.
  - Fix: after unlock, `VaultScreen` shows a dismissible `Notice` when the Kotlin check finds problems ("3 reused, 2
    easy to guess") with "Review". Counts and ids only, as Password check already returns. Nothing leaves the vault.
  - M, S.
- **S2. Developer timing in Settings.** `src/SettingsScreen.tsx` "Last unlock: Took 1.2 seconds".
  - Fix: show it only when unlock is slow (over 2 s), with what to do ("Fingerprint unlock is faster").
  - L, S.
- **S3. Setup-only rows mixed with daily ones.** `src/SettingsScreen.tsx`.
  - Problem: Import from Google, Import from Authenticator, Imported files, Export, Backup and Delete all share one
    group.
  - Fix: "Move passwords in" and "Back up and export" groups. "Delete all passwords" goes last, alone.
  - L, S.

### 2.10 AI hub (`apps/ai-hub`)
- **AI1. No way to get a key.** `src/KeysGroup.tsx`.
  - Fix: under "Add a key", two rows: "Get a free Gemini key" and "Get a free Groq key". Each opens the provider's key
    page in the browser on tap; the hub itself makes no new request. Keep the free-tier warning the apps already show.
  - M, S.
- **AI2. Waiting apps at the bottom.** `App.tsx` order (Keys, Models, Apps, Recent).
  - Fix: when an app is pending, an "Nexus wants to use AI" `Notice` with Allow at the top.
  - Apps link here with "Allow <app> in AI hub", so the owner lands on it directly.
  - M, S.
- **AI3. Which service answers chat is not stated.** `src/ModelsGroup.tsx`.
  - Fix: a one-line summary at the top: "Chat: Groq (Gemini when Groq is busy). Embeddings: Gemini."
  - L, S.

### 2.11 Store (`apps/store`)
- **ST1. Health problems hidden behind a bottom row.** `App.tsx` "Setup and health".
  - Fix: show a "Needs a look" `Pill` on each app row whose health snapshot says so, and a top `Notice` "2 apps need a
    setting" with Open.
  - M, S.
- **ST2. No Open button for installed apps.** `App.tsx` row trailing shows an action only for install or update.
  - Fix: "Open" for up-to-date installed apps, using the launch intent.
  - L, S.
- **ST3. Rows say nothing about what an app does.** `App.tsx` row subtitle (version lines only).
  - Fix: the manifest's one-line description as the subtitle, when the release tool provides it. This needs a
    manifest field, so check `tools/release` first.
  - L, M.

### 2.12 Electron and extension pages
- **E1. Sieve popup: "Reload this page to see the change."** `apps/sieve/src/popup.ts`.
  - Fix: a "Reload" button that calls `chrome.tabs.reload` on the active tab.
  - M, S.
- **E2. Strongroom for Chrome says "Tap again to delete".** `apps/strongroom-extension/src/popup.ts`.
  - Problem: on a desktop the owner clicks.
  - Fix: "Click again to delete" and "Click again to remove".
  - L, S.
- **E3. Design Editor for the Mac clip times are typed.** `apps/design-editor/media.html` "Start (m:ss.s)",
  "End (m:ss.s)".
  - Fix: "Set start here" and "Set end here" buttons that read the player's current time.
  - L, S.
- **E4. Autonomous browsing "Nothing to show".** `apps/autonomous-browsing/src/renderer/src/App.tsx`.
  - Fix: the empty export pane gets the two actions it names (Export, Import).
  - L, S.

## 3. Patterns across apps
- **Single-row groups named like their row:** TunnelWall Settings, Inflow Health and All apps. Pattern fix: no `Group`
  title that repeats its only row.
- **Errors that end in "close and reopen":** Inflow Autopilot actions, Deputy dump. Pattern fix: every danger `Notice`
  gets a retry action when the action can be repeated safely.
- **Developer numbers on owner screens:** Deputy timings and costs, Strongroom unlock time. Pattern fix: owner screens
  show judgements ("fast", "slow", "under 1 cent"), and raw numbers go behind Details.
- **Cross-app switches with no status:** Halo links. Nexus already does it right with 'Off in <app>'; copy that pattern.
- **Empty states without an action:** Inflow To-dos and Suggestions, TunnelWall servers, Clipboard search.
  `plain-words` style tests could assert that every `Empty` with "You can…" has an action.

## 4. Build waves (Wave 24 onward)

Each wave uses the same rules as Waves 7 to 22: one builder per part in its own worktree, tests with every fix, no new
dependencies, phone checks listed in `docs/handoffs/phone-checks.md`.

### Wave 24: the reel (Design Editor)
- Parts:
  - **24a** reel selection, picks screen, smart crop and preview (`reel-spec.md` Phase 1);
  - **24b** reel motion, transitions spike, titles, looks, sizes (`reel-spec.md` Phase 2);
  - **24c** the rest of Design Editor: D2, D3, D5, D6, D7.
- 24b starts after 24a's plan format is merged.
- Gate: P1-1..P1-5 and P2-1..P2-3 in the cloud; Mac Gradle gate for design-media.
- Phone: P1-6..P1-8 and P2-4..P2-6.

### Wave 25: the beat and the daily apps
- Parts:
  - **25a** reel beat sync and polish (`reel-spec.md` Phases 3 and 4);
  - **25b** Inflow: I1, I2, I3, I4, I6;
  - **25c** HomeNet H1, H2, H3 and Clipboard C1, C2.
- Gate: P3-1..P3-3 in the cloud; jvmcheck for Inflow and HomeNet pure code.
- Phone: P3-4 and one check per finding.

### Wave 26: helpers that explain themselves
- Parts:
  - **26a** Deputy: P1, P2, P3, P4, P5;
  - **26b** Halo: A1, A2, A3, plus AI hub: AI1, AI2, AI3;
  - **26c** Store: ST1, ST2 (ST3 only if the manifest already carries a description).
- A1 touches the app-link reads, so it needs the security review that Waves 7 to 22 require for link changes.

### Wave 27: the rest
- Parts:
  - **27a** Nexus: N1, N2, N3, N4;
  - **27b** Strongroom: S1, S2, S3 (security review: vault screen) and TunnelWall: T1, T2, T3;
  - **27c** Inflow: I5, I7, Design Editor D4 templates, and Electron/extension E1..E4.
- Close with a cross-app pass on the patterns in section 3.

## 5. Not covered and why
- Screens behind real data that code alone does not show well: Inflow Money and Reports, Halo always-on themes, Nexus
  CV templates, Strongroom passes. They need a phone walk-through with the owner's data before findings can be ranked.
- The iOS builds of HomeNet and TunnelWall, and the PDF editor desktop. Their screens mirror Android or the shared
  engine.
- Performance on the phone (scroll jank, cold start). That needs profiling on the device.
