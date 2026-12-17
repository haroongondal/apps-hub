# Wave 26: handoff (UI/UX series, part 3: Deputy, Halo, AI hub and Store)

The owner's brief for the series (2026-12-03): "improve UI/UX of existing apps, improve what exists today and make
current functionality meaningful". The owner was offline for this wave, so every open choice took the recommended
option and is recorded under Decisions.

Branch `wave-26` was cut from `wave-25` at 79c2d8be. Plan: `docs/handoffs/ux-audit.md` section 4 ("Wave 26"), plus the
Wave 25 review findings the coordinator sent during the wave.

## Start here (a fresh session)
Same as Wave 23 (`docs/handoffs/wave-23.md`, "Start here"). A new worktree needs `pnpm install --offline
--frozen-lockfile --ignore-scripts`.

## Rules (unchanged)
Usage check (`get_session`) before each part, merge and the gates; each part in `/home/user/apps-hub-wt/w26-<part>` on
`w26/<part>`, merged `--no-ff`; commits by Haroon Mukhtar only, no trailers; no push, PR, release, deploy, phone,
Electron run or Chrome e2e; no new dependency; `@apps-hub/ui` only; AGENTS.md privacy rules stay true.

## Parts and merges
| Part | Branch | Merge on `wave-26` |
| --- | --- | --- |
| 26a Deputy P1 to P5 | `w26/deputy` | b21ec0cf |
| Wave 25 review fixes | `w26/w25-review-fixes` | 245a7c08 |
| 26b Halo A1 to A3, AI hub AI1 to AI3 | `w26/halo-aihub` | 813b2c4d, then e0883436 (self-review fix) |
| 26c Store ST1, ST2 | `w26/store` | ce02b8e7 |
| Phone checks, release network list | on `wave-26` | e2f13625 and the two commits after it |

## Wave 25 review fixes (each with a test that fails without it)
- **Review 1 (Inflow Ask)**: answers that came back after a lock landed in the new session, and a failed ask kept the
  old answer and its basis. `src/ask.ts` now has Ask sessions (`createAskSessions`, `nextAskId`, `endAskSession`,
  `sessionSetter`): the lock ends the session and clears the list, and a reply applies only to the session it was asked
  in; `settleAsked` clears answer and basis on an error. Tests in `ask.test.ts`.
- **Review 2 (Design Editor title card)**: the card was baked on the UI thread and its cache key held the words even
  when they were not baked in. `core/TitleCards.kt` decides cached, bake later (one worker thread) or bake now (safe
  retry only); the key has the words only when they are baked; `CompositionView` rebuilds the preview when the card is
  ready. `TitleCardsTest.kt`.
- **Review 3 (reel beat line)**: `beatLine(b, onBeat)` now follows the plan, so a steady beat the plan could not use reads
  "N beats a minute, but the beat does not fit these photos and this length, so photos change at an even pace."
  Test with the reviewer's case in `reel-flow.test.ts`.
- **Nits**: Inflow "Yesterday" is lower case mid-sentence (`midSentence`); HomeNet's Devices filter follows every request
  from Home (`{filter, seq}`); the reel's safe retry falls back to a plain black card with the words when the hero photo
  cannot be read.

## 26a Deputy (P1 to P5)
- **P1** after a task: done shows nothing to do; stopped or declined offers "Change the task" (fills the Task field);
  failed offers "Try again" only for a task typed in the Task field, plus "Change the task"; a run that hit a limit adds
  "Raise the limit", which opens Settings scrolled to Limits. Try again is the same `startRun` path after a tap; the
  confirmation gate is unchanged.
- **P2** costs read "nothing", "under 1 cent" or "$0.04" (run readout and History); step timings show only after
  "Details".
- **P3** the dump tool sits under "For troubleshooting" at the very bottom of Settings, after Turn off Deputy.
- **P4** a notice above the task field: "1 draft waiting" with the draft's title and Open.
- **P5** Limits comes before Advanced; a known model's prices are read-only until "Use my own prices", and "Use <model>'s
  prices" puts the published ones back.
- Pure text in `src/runText.ts`, tests `runText.test.ts`.

## 26b Halo (A1 to A3)
- **A1** each Links group shows one line per source its switches read, from Halo's own last read
  (`core/LinkStatus.kt`): "3 waiting from Inflow, read 10:42", "<App> did not answer at 10:42. In <App>, check that
  <switch> is on.", "<App> is not installed from your Store." When nothing arrives it names the other app's switch in that
  app's own words (a test reads those apps' screens) and offers "Open <App>".
- **A2** Home: "Halo is not running." with a "Restart Halo" button (stop, then start) when the lights are on.
- **A3** each Home row says what its screen holds now ("Hidden in 3 apps", "2 links on").
- Tests: `LinkStatusTest.kt` (7), `link-status.test.ts`.

### A1 security self-review (AGENTS.md Halo and app-link rules)
1. **trustedProvider before each query.** Every share read goes through `LinkStatus.read(share, trusted, query)`
   (`Links.query` and `ShareOwners.read` both call it). It takes the owner from Halo's fixed `ShareOwners.OWNER` table,
   returns NOT_INSTALLED without querying for an unknown owner or when `AppLinkTarget.trustedProvider` says no, and
   only then queries. `LinkStatusTest.anUntrustedOrMissingOwnerIsNeverQueriedAndReadsAsNotInstalled` and
   `theAndroidGlueChecksTrustBeforeEveryReadAndEveryOpen` hold this. The read loop, deadlines and row checks are
   unchanged; the status only records which of three outcomes each read had.
2. **Lock screen: counts and Halo's own phrases only.** No always-on, Notch or lock-screen code changed (`LinkSurfaces`
   is untouched). The status reaches only the in-app Links screen through `linkStatus()`; `toBridge` carries ids, a
   reach id, a count, the TunnelWall alert flag and a time, never a title or line (`theBridgeCarriesIds...` and the TS
   `parseLinkStatus` test, which drops anything else).
3. **Private lines stay gated.** The briefing count leaves out Inflow's who-is-home line and, after this review, counts
   private lines (medicine, steps) only while "Show private briefing lines" is on, the same rule as Halo's preview (found
   in this review: the first version counted them always; fixed on `w26/halo-aihub`, merged as e0883436, with a
   test that failed before). HomeNet `who_is_home` gets no status line at all. A source whose switch is off is left out, and turning all
   switches off clears the log.
4. **Nothing leaves the phone.** No network call, file or log was added; the log is in memory. "Open <App>" maps only
   Inflow, Deputy, TunnelWall and HomeNet (`LinkStatus.SIBLINGS`) to packages, takes the launcher intent (explicit),
   checks `AppLinkTarget.trustedActivity(..., requireLinkPermission = false)` first (the waiting bubble's rule), starts it
   with no extras, on a tap only. A debug build on another key counts as not installed.

## 26b AI hub (AI1 to AI3)
- **AI1** under Add a key: "Get a free Gemini key" (aistudio.google.com/apikey) and "Get a free Groq key"
  (console.groq.com/keys) open in the browser on a tap; the hub makes no request for them. The free-tier warning ("With a
  free Gemini key, Google may use what your apps send to improve its products. Turning on billing for the key avoids
  that.") sits under the Gemini row. The release network test lists both hosts as browser links.
- **AI2** apps asking to use AI show at the top as "<App> wants to use AI. Allow it to send its AI requests through your
  keys." with Allow (at most 3, then "N more apps are asking. See Apps below."). Allow is the same `setAppEnabled` as the
  Apps group, which now shares one read with the notices. Strongroom and its test builds never show.
- **AI3** Models opens with "Chat: Groq (Gemini when Groq is busy or has no key). Images: Gemini. Embeddings: Gemini.
  Transcription: Groq.", built from the saved choices (it follows chat moved to Gemini).
- **Keys stay sealed**: no native call was added; `guide.test.ts` pins the hub's API to its twelve calls and `KeyInfo` to
  index, service, label and health, so a call that returns a key fails the test.

## 26c Store (ST1, ST2; ST3 skipped)
- **ST1** the list runs the same health read as Setup and health (`readHealth`, now exported): a row whose health needs a
  look shows a "Needs a look" pill, and a notice at the top ("2 apps need a setting", with the names) has Open to Setup
  and health. It reads again on coming back and after installs change.
- **ST2** an up-to-date app signed with the Store key shows "Open". `openablePackage` takes the package from Store's own
  id table (never the manifest), never Store itself; native `openApp` (`Opener.kt`) allows only a package in
  `SiblingPackages.ALL`, checks `AppLinkTarget.trustedActivity` and starts the launcher screen with no extras. A failure
  says "<App> did not open. Open it from your home screen." Tests: `store-ux.test.ts`, `LaunchTest.kt`.
- **ST3 skipped**: `packages/store-manifest` and `tools/release` have no description field, and the brief allowed ST3
  only if one existed.

## Decisions (owner offline; recommended options taken)
1. Deputy "Try again" only for a task typed in the Task field; a draft, saved task or schedule may carry an app limit or
   shared text, so those offer only "Change the task".
2. Deputy's dump tool is folded under "For troubleshooting" rather than limited to debug builds, so it still works on
   a Store build.
3. Deputy keeps "Use my own prices" for known models.
4. Halo gives HomeNet `who_is_home` no status line (private).
5. "Restart Halo" is stop then start of Halo's own service.
6. AI hub's chat summary says "busy or has no key": the hub moves to the other service when every key of the first is
   rate-limited, refused or missing; a pinned or picture request stays on its service (not in the one line).
7. Store "Open" only for up to date: an app with an update shows Update, a foreign-installed copy at the same version
   shows Reinstall.
8. Review nit: a title card whose bake fails entirely still loses the words in the safe retry (known limit).

## Gates on `wave-26` (actual output)
- `pnpm test` (pnpm -r, every workspace package): rc 0; 4,757 TS tests passed, 0 failed, plus autonomous-browsing vitest
  35 files, 663 tests passed. The first run was killed by memory (SIGKILL in strongroom-core, inflow and halo while
  three Gradle daemons held 7.5 GB) and found the release network test failing on AI hub's two new hosts; after listing
  them, a run two packages at a time and then a plain `pnpm test` both passed.
- `pnpm typecheck`: rc 0, no errors.
- Release tool tests (`node --test tools/release/src/__tests__/*.test.ts`): 129 passed, 0 failed.
- `git diff wave-25 wave-26 -- pnpm-lock.yaml`: empty.
- `git log --format='%an <%ae>' wave-25..wave-26`: all Haroon Mukhtar <51625372+haroongondal@users.noreply.github.com>;
  no Co-Authored-By, Claude-Session or "Generated with" lines.

### JVM gates
- `gate.sh --all`: 28 modules, all errors=0 (halo-engine gated again after the self-review fix: errors=0).
- `run.sh` on every touched module (tests/failures/errors): design-media 394/0/0, halo-engine 308/0/0, notch-island
  144/0/0, ai-hub-core 217/0/0, store-installer 64/0/0. Deputy and Inflow changed TS only.
- Per package (TS): Deputy 54, Inflow 214, media-core 279, netlens 25, Halo 156, AI hub 23, Store 87, app-link-contract
  197, ui 120; all 0 failed.

## Phone checks
`docs/handoffs/phone-checks.md`, "Wave 26 (NOT RUN)": 18 checks (the five review fixes, Deputy P1 to P5, Halo A1 to A3
including the lock screen, AI hub AI1 to AI3, Store ST1 and ST2).

## Left for Wave 27 and later
- Wave 27 as planned in `ux-audit.md`: Nexus N1 to N4; Strongroom S1 to S3 (vault screen security review) and TunnelWall
  T1 to T3; Inflow I5, I7, Design Editor D4 templates, Electron and extension E1 to E4; then the cross-app pass.
- Store ST3 needs a one-line `description` in the release manifest first (`packages/store-manifest`, `tools/release`).
- All Wave 24, 25 and 26 phone checks (none were run).
- The open items from Wave 25 ("Left for Wave 26 and later" there): real CC0 loops for P3-2, bundled songs, Playfair,
  Phase 4 timing on the phone, `ClipSchemaTest` without JDBC.
