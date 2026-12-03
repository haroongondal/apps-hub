# Wave 28: handoff (the Wave 27 review fixes; the last wave of the UI/UX series)

A small, fix-only wave, done solo, for the findings of the independent review of Wave 27. The owner was offline, so
every open choice took the recommended option and is recorded under Decisions.

Branch `wave-28` was cut from `wave-27` at db275a9f. The fixes are on `w28/w27-review-fixes`
(`/home/user/apps-hub-wt/w28-w27-review-fixes`), merged `--no-ff` into `wave-28`.

## Start here (a fresh session)
Same as Wave 23 (`docs/handoffs/wave-23.md`, "Start here"). A new worktree needs `pnpm install --offline
--frozen-lockfile --ignore-scripts`.

## Rules (unchanged)
Usage check (`get_session`) before each part, merge and the gates; commits by Haroon Mukhtar only, no trailers; no push,
PR, release, deploy, phone, Electron run or Chrome e2e; no new dependency; `@apps-hub/ui` only; AGENTS.md privacy rules
stay true. Every usage check this wave read "allowed" (five_hour, not overage), so no stop was needed.

## Commits
| Fix | Commit on `w28/w27-review-fixes` |
| --- | --- |
| 1 and 4, Nexus | a75e3a87 |
| 2, TunnelWall | 55a4406b |
| 3, Halo | 0391351e |
| 5, Strongroom (and AGENTS.md) | 032a1145 |
| Merge on `wave-28` | 18170f5c |

## Fixes (each with a test that failed before the fix)
1. **Nexus, typed text kept (should fix).** Capture and Ask share one `text` state and the Stream stays mounted, so
   "Ask Nexus instead" and the example chips overwrote an unsaved thought or a typed question. `fillIfBlank` in
   `src/nexus/stream-ux.ts` returns the words only while the box is blank. The focus effect reads the box through a ref
   (it is created once, so it must not see the first render's text) and switches to Ask only when it fills; otherwise
   the text and the mode stay as they are and the handed words are dropped. A chip only fills a blank box and then
   focuses it. Tests: `stream-ux.test.ts` (blank-only rule, and the screen wiring).
2. **TunnelWall, empty country (should fix).** "No servers yet" and "Get the server list" now depend on the whole list
   being empty (`emptyServers(totalCount, countryName)` in `src/ui/format.ts`). When the list has relays but the chosen
   country has none, the shield's notice says "No servers in Japan right now. Pick another country." and the server
   sheet shows the same with "Pick another country", which closes the sheet and opens the home screen's Country list
   (App now owns `countryOpen`). App keeps the picked country's label so the empty country can still be named after
   a refresh drops all its relays; picking a country clears the old notice. Only `App.tsx` and `src/ui/*` changed: the
   kill switch, Trusted Wi-Fi, `src/tunnel`, the modules and open-tunnel-core are untouched. Tests: `home-ux.test.ts`.
3. **Halo, home line (should fix).** `hiddenPrivate` in `LinkStatus.kt` no longer counts Inflow's `home` line, which
   Halo never shows (the same `HOME_KIND` rule as `shown` and `LinkSurfaces`). A home-only briefing is a plain zero
   with the switch off or on. `LinkStatusTest` has a home-only briefing and a home line beside a medicine line.
4. **Nexus, Scan a document (nit).** The composer's Scan button runs through `runCaught` (`Promise.resolve().then(run)`),
   so a synchronous throw from the scan action (storage full in `openSession`/`saveSession`) reaches the "Could not
   start the scan" alert. The test shows the old shape lets a synchronous throw escape and pins the new wiring.
5. **Strongroom, Password check once per unlock (nit).** The vault screen kept running `Vault.passwordCheck()` on
   every mount. The four counts are now kept in memory for the unlocked session in `src/vault-hints.ts`
   (`sessionCheckCounts`, `keepSessionCheck`, `forgetSessionCheck`, with a generation so a check that was running when
   they were forgotten is not kept). They are forgotten on lock (App's lock effect) and after a saved entry, a delete
   (vault list and entry screen), a Google or authenticator import, deleting an import, Delete all, a restore and a
   finished sync. Still only counts reach this state: never ids, flags, names or passwords, and nothing is stored or
   logged. AGENTS.md (Strongroom, Password check) now says "once per unlock" and what forgets the counts. Tests:
   `vault-hints.test.ts` (session rule, the screen reads kept counts before checking, and every forget call site).

## Decisions (owner offline; recommended options taken)
1. Nexus: typed text always wins. When the box is not blank, "Ask Nexus instead" leaves the box and the mode alone
   and drops the handed words (they are taken once, as before); no dialog asks first.
2. TunnelWall: the empty country is named and the owner picks another; the app does not reset the country by itself,
   because a silent switch to "Any country" could connect through a country the owner did not choose. The sheet's
   button opens the existing Country list rather than adding a second picker.
3. Strongroom: an edit forgets the counts and the next vault screen runs the check again (cheap: one native call),
   rather than patching the counts in JS, which would need the report's ids. Any saved entry forgets them, not only a
   login, because the edit screen does not know whether the password changed. A notice already on screen stays until
   the screen is next shown.
4. Halo: only the `hiddenPrivate` rule changed; the Links line copy is unchanged.

## Gates on `wave-28` (actual output)
- `pnpm test` (pnpm -r, 51 of 52 workspace projects in scope): rc 0; 4,809 TS tests passed, 0 failed (4,800 in Wave 27
  plus 9 new), plus the autonomous-browsing vitest suite: 36 files, 666 tests passed.
- `pnpm typecheck`: rc 0, no errors.
- Release tool tests (`node --test tools/release/src/__tests__/*.test.ts`): 129 passed, 0 failed.
- `/home/user/jvmcheck/gate.sh --all`: 28 modules and apps, all errors=0.
- `run.sh` on halo-engine: tests=308 failures=0 errors=0 stubcalls=0. No other Kotlin module was touched.
- `git diff wave-27 wave-28 -- pnpm-lock.yaml`: empty.
- Authors `wave-27..wave-28`: all Haroon Mukhtar <51625372+haroongondal@users.noreply.github.com>; no Co-Authored-By or
  "Generated with" lines.
- Per package (TS): Nexus 367, TunnelWall 267, Strongroom 152; all 0 failed.

## Phone checks
`docs/handoffs/phone-checks.md`, "Wave 28 (NOT RUN)": 9 checks (Nexus 4, TunnelWall 2, Halo 1, Strongroom 2).

## Left after the series
Unchanged from `wave-27.md` ("Left after the series"), plus the Wave 28 phone checks.
