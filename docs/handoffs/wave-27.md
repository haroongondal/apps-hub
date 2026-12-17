# Wave 27: handoff (UI/UX series, part 4 and last: Nexus, Strongroom, TunnelWall, Inflow, Design Editor, desktop)

The owner's brief for the series (2026-12-03): "improve UI/UX of existing apps, improve what exists today and make
current functionality meaningful". The owner was offline for this wave, so every open choice took the recommended
option and is recorded under Decisions.

Branch `wave-27` was cut from `wave-26` at 43c46b4e. Plan: `docs/handoffs/ux-audit.md` section 4 ("Wave 27") and
section 3 (patterns across apps), plus the Wave 26 review findings the coordinator sent during the wave.
Plain-language summary of the whole series for the owner: `docs/handoffs/waves-24-27-summary.md`.

## Start here (a fresh session)
Same as Wave 23 (`docs/handoffs/wave-23.md`, "Start here"). A new worktree needs `pnpm install --offline
--frozen-lockfile --ignore-scripts`.

## Rules (unchanged)
Usage check (`get_session`) before each part, merge and the gates; each part in `/home/user/apps-hub-wt/w27-<part>` on
`w27/<part>`, merged `--no-ff`; commits by Haroon Mukhtar only, no trailers; no push, PR, release, deploy, phone,
Electron run or Chrome e2e; no new dependency; `@apps-hub/ui` only; AGENTS.md privacy rules stay true. Every usage check
this wave read "allowed" (five_hour, not overage), so no stop was needed.

## Parts and merges
| Part | Branch | Commit(s) | Merge on `wave-27` |
| --- | --- | --- | --- |
| 27a Nexus N1 to N4 | `w27/nexus` | 075e7114 | 33a90b81 |
| 27b Strongroom S1 to S3, TunnelWall T1 to T3 | `w27/strongroom-tunnelwall` | 61000d48, 28b5e50a | 9dbc9490 |
| Wave 26 review fixes | `w27/w26-review-fixes` | 87fedbdc | 780995a2 |
| 27c Inflow I5, I7, Design Editor D4, E1 to E4 | `w27/inflow-design-desktop` | 84e309b1, 1b2a8d83, c6fabc01, f2f152a9, 1761d176, d7ac877d | c4024937 |
| Cross-app pass (section 3) | `w27/cross-app` | a3b4bc06 | ba6e853c |
| Phone checks | on `wave-27` | 26ab8cee | |

## Wave 26 review fixes (each with a test that fails without it)
- **Deputy, newest draft**: the native list is oldest first, so `drafts[0]` was the oldest. `newestDraft` in
  `src/runText.ts` picks the highest `createdAt` (a tie goes to the later row); `draftsWaiting` names it and Open opens
  it. Tests use the native order.
- **Halo, Restart**: restart now only calls `HaloEngine.start()` (start is idempotent), so quick taps can no longer
  race a stop against a start. This supersedes Wave 26 decision 5 ("stop then start").
- **Halo, private-only briefing**: `LinkStatus.kt` sets `hiddenPrivate` when every briefing line that arrived is
  personal and "Show private briefing lines" is off; the Links line then says "Only private lines arrived, read HH:MM.
  Turn on Show private briefing lines in the preview to see them." with no Open button. Still counts and a time only.
- **AI hub, sealed key API**: `sealed-native-api.test.ts` pins the Kotlin module's 12 function names (and rejects any
  name that reads like a key export), the AIDL methods of `IAiHub` and `IAiHubCallback`, and the fields of `keys()`
  (index, service, label, health). A planted `exportKey` passed the old test and fails the new one.
- **Nits**: AI hub's pending list sorts newest first (`pendingAt` from Kotlin); `ShareOwners.read` was deleted (tests
  use `LinkStatus.read(...).rows`); Design Editor's title card is written to a unique temp file and renamed
  (`TitleCards.publish`), so two bakes can no longer interleave into one shared `.tmp`.

## 27a Nexus
- **N1** Ask mode's empty state shows up to three example questions from the owner's own newest ready items, one per
  kind ("What did we decide in “Team call, 3 Nov”?", "Summarise “Lease agreement”"); kept-out and unfinished items are
  never named. A chip only fills the box. `askExamples` in `src/nexus/stream-ux.ts`.
- **N2** the Stream composer has "Scan a document", which runs the same scan action as Library > Add.
- **N3** Library's "Nothing found" offers "Ask Nexus instead": the words are handed to the Stream in memory
  (`handAskWords`, `takeAskWords`, cut to 500, taken once) and fill the box in Ask mode without asking.
- **N4** each idea on the owner's own item has Add to Inflow and Do with Deputy (`ideaLinks`, the same
  `addTodoExtras`/`proposeTaskExtras` and `SendButtons` as Minutes, so the same `trustedActivity` check and
  `startActivityForResult`); items read from other apps show neither. AGENTS.md (Nexus "Action items") updated.
- Tests: `src/__tests__/stream-ux.test.ts` (9).

## 27b Strongroom
- **S1** after unlock, the vault screen runs the existing Password check and shows "Passwords to change: 3 reused, 2
  easy to guess" with Review (opens Password check) and Dismiss; hidden while searching. `src/vault-hints.ts`.
- **S2** the "Last unlock" millisecond row is gone; over 2 s, Settings shows "Unlock is slow" with what to do (use or
  turn on fingerprint).
- **S3** Settings groups: Your passwords; Move passwords in; Back up and export; Autofill in browsers (only when a
  browser is installed); Delete all passwords alone at the bottom with a footer that says sync deletes them on the other
  devices too.
- AGENTS.md (Strongroom Password check) updated. Tests: `src/__tests__/vault-hints.test.ts`.

### Strongroom security self-review (vault-screen changes)
Note: the 27b branch was merged (9dbc9490) before this review was written down here; the review was done on the code
before the merge and nothing in it needed a change.
- No new native call: the vault screen calls the existing `Vault.passwordCheck()`, which runs in Kotlin on the unlocked
  vault, as Settings already did.
- JS keeps only four numbers: `countsOf` copies `checked`, `reused`, `weak` and `common` and drops `items` (entry ids,
  flags, groups) at once; nothing else from the report is held in state. A test asserts the screen never reads
  `.items` and that the notice holds no id.
- No logging: the screen has no `console` call (a test asserts it); a failed check is ignored silently, and a locked
  vault error only refreshes the lock state.
- Nothing is written or sent: Dismiss is a module variable keyed by the counts string (gone on restart); no storage,
  file, network or notification was added. The notice shows only inside the unlocked vault, never on the lock screen.
- The slow-unlock hint is a judgement from the time the native side already reported; no number is shown.
- The expiry and health shares, the autofill service and the vault format are untouched.

## 27b TunnelWall
- **T1** the shield is the one connect control; the "Connect to the best relay" row is gone. `shieldTarget` keeps the
  shield on the active relay while connected or moving, and when disconnected after a country change it lets the
  shield pick the best relay in the new country.
- **T2** "N servers" (was "N cached"), "Refresh the server list" in neutral tone, Settings as a header button (the
  one-row Settings group is gone).
- **T3** an empty server list says "No servers yet" with "Get the server list", which runs the same refresh.
- The kill switch, Trusted Wi-Fi and Shields code is untouched (the diff is `App.tsx` and `src/ui/*` only), so the
  AGENTS.md rules stay exactly true. Tests: `src/ui/__tests__/home-ux.test.ts`.

## 27c Inflow
- **I5** Home's Coming up starts with "Next medicine 21:00" (or "Medicine due now (09:00)") when a dose is due today,
  which opens Medicines; the Health row then shows steps. Times and counts only, never a medicine name.
- **I7** Settings opens on four rows (Setup, AI and Autopilot, Your other apps, Saved data); each is a page with Back
  and the hardware back. Every title, label, subtitle and footer is the same text as before; "open the AI settings"
  opens the AI page. `src/settingsPages.ts`.
- Tests: `src/__tests__/settings-pages.test.ts`, `ux.test.ts`.

## 27c Design Editor (D4)
- Templates are For sale, Thank you, Invitation, Eid Mubarak (عید مبارک in the Arabic font, right to left) and
  Birthday, each with the owner's text to replace. The first three keep the old object counts and fonts the Mac e2e
  checks; its expected headings were updated but not run. Rendered in plain headless Chromium (screenshot looked
  right). Test: `packages/design-editor-engine/test/templates.test.mjs`.

## 27c Desktop and extensions (E1 to E4)
- **E1 Sieve**: the popup's reload hint has "Reload this page" (reloads the tab, closes the popup; a failure says to
  reload from the address bar). No new permission. `src/__tests__/popup-reload.test.ts`.
- **E2 Strongroom for Chrome**: "Click again to delete" and "Click again to remove". The e2e's expected name was
  updated, not run. `src/__tests__/desktop-words.test.ts`.
- **E3 Design Editor for the Mac**: Clip > Preview in player shows "Set start here" and "Set end here", which write the
  player's time in m:ss.s and replan; hidden with the player. Test added to `test/media-page.test.mjs`.
- **E4 Autonomous browsing**: the empty Import and export pane says "Export or import an automation", points to each
  automation's Export button and has "Import from a file" (also after a save and after a failed file).
  `tests/files-blank.test.ts` (vitest).

## Cross-app pass (ux-audit section 3), small
- **Single-row groups named like their row**: a scan of every app screen found none left (TunnelWall's went in T2).
- **"Close and reopen"**: Inflow's Home and Suggestions load errors and the Steps, sleep and heart rate read error now
  have Try again; a failed Doctor summary preview or send offers "Review again" (back to the preview, nothing sent until
  Send). Every Inflow message now says "Try again, and if it keeps happening, close and reopen the app." (the lock
  screen: "Tap Unlock to try again, ..."). Deputy's dump went under "For troubleshooting" in Wave 26.
- **Developer numbers**: Strongroom's unlock time went in S2, Deputy's in Wave 26. HomeNet and Halo diagnostics keep
  their milliseconds on purpose (they are diagnostics screens).
- **Cross-app switch status**: Halo got it in Wave 26. Status for the share switches in other apps is left as a later
  idea (it needs a package check per app).
- **Empty states without an action**: Strongroom's "Nothing found" now offers "Clear search" (as Clipboard does);
  Store's "No apps installed yet" offers "Show the apps". Inflow, TunnelWall and Clipboard were done in Waves 25 to 27.
- Tests: Inflow `ux.test.ts`, Strongroom `vault-hints.test.ts`, Store `store-ux.test.ts`.

## Decisions (owner offline; recommended options taken)
1. N3 hands the words to Ask in memory, not as a link parameter, so no other app can fill the question box.
2. N1 chips only fill the box; nothing is asked until Ask.
3. S1's Dismiss is kept in memory only (until the counts change or Strongroom restarts); nothing is stored.
4. S2 calls an unlock slow over 2 s.
5. T1 keeps "best relay in the chosen country" through `shieldTarget` rather than a second button.
6. D4 order is For sale, Thank you, Invitation, Eid Mubarak, Birthday, so the Mac e2e's three template checks stay
   valid.
7. I7 is four pages inside the one Settings file, with every string unchanged.
8. I5: when the medicine row shows, the Health row shows steps (no medicine time twice).
9. E1 keeps the existing hint text and adds the button beside it (the e2e checks the text).
10. E4: Export needs an automation, so the pane points to each automation's Export button and offers Import itself.
11. The Doctor summary's "Review again" is offered after a failed send too: it returns to the preview, and the owner
    taps Send again.
12. Halo Restart is start only (review fix), replacing Wave 26 decision 5.
13. The Mac and extension e2e expectations were edited to the new words but not run (no Electron or Chrome here).

## Gates on `wave-27` (actual output)
- `pnpm test` (pnpm -r, 36 packages): rc 0; 4,800 TS tests passed, 0 failed, plus autonomous-browsing vitest 36 files,
  666 tests passed.
- `pnpm typecheck`: rc 0, no errors.
- Release tool tests (`node --test tools/release/src/__tests__/*.test.ts`): 129 passed, 0 failed.
- `git diff wave-26 wave-27 -- pnpm-lock.yaml`: empty.
- `git log --format='%an <%ae>' wave-26..wave-27`: 17 commits before this handoff (18 with it), all Haroon Mukhtar
  <51625372+haroongondal@users.noreply.github.com>; no Co-Authored-By or "Generated with" lines.
- Memory held (about 8 GB free), so no Gradle daemon was stopped.

### JVM gates
- `gate.sh --all`: 28 modules and apps, all errors=0.
- `run.sh` on every touched module (tests/failures/errors): halo-engine 308/0/0, design-media 398/0/0, ai-hub-core
  217/0/0. Nexus, Strongroom, TunnelWall, Inflow, Deputy and Store changed TS only.
- Per package (TS): Nexus 363, Strongroom 149, TunnelWall 265, Deputy 54, Halo 157, AI hub 27, Inflow 220, Store 88,
  design-editor-engine 82, Design Editor (Mac) 29, Sieve 228, Strongroom for Chrome 193; all 0 failed.

## Phone checks
`docs/handoffs/phone-checks.md`, "Wave 27 (NOT RUN)": 25 checks (the five review fixes, Nexus, Strongroom, TunnelWall,
Inflow, Design Editor, Store, and the Mac and Chrome items with the two e2e suites to run on the Mac).

## Left after the series
- Every phone check from Waves 24 to 27 (none were run), and the Design Editor and Strongroom for Chrome e2e suites on
  the Mac.
- Store ST3 needs a one-line `description` in the release manifest first.
- From Wave 25: real CC0 loops, bundled songs, Playfair, Phase 4 timing on the phone, `ClipSchemaTest` without JDBC.
- Later idea: a status line under the share switches in HomeNet, Deputy, Clipboard, Inflow and TunnelWall ("Halo read
  this at 10:42" or "Nexus is not installed"), like Halo's Links lines.
