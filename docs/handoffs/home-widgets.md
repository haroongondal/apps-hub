# Handoff: home-screen widgets (Deputy, Inflow, Nexus)

## Resume prompt

Dated 2026-12-27. Continue the home-screen widgets work (Deputy, Inflow, Nexus). Read `/Users/outsentia/Documents/apps-hub/.claude/worktrees/home-widgets/docs/handoffs/home-widgets.md` completely first; if it differs from the copy on main, the worktree's is newer. Trust the verified facts and don't redo that work. Follow the handoff contract in `~/.claude/CLAUDE.md`. Work only in that worktree. No Claude attribution lines. The release and the phone checks are done; the owner chose to leave the two known widget flaws; for the Deputy screenshot leak found on 2026-12-27 they chose the workaround, not a fix; change no code unless they ask; anything committed, merged or released needs their word. Then continue from "Current state + exact next step".

## Goal and fixed constraints

One home-screen widget per app, any width and height, with lines and buttons that follow the size. Design: `docs/superpowers/specs/2026-12-25-home-widgets-design.md`.

## Decisions made (with why)

- The owner chose that Inflow shows amounts and to-do titles from the start; Settings > Your other apps hides them.
- One shared package in plain RemoteViews, not Jetpack Glance: no new dependency.
- Deputy never reads Inflow's or Nexus's widget on another app's screen, nor takes a screenshot of one: their lines would go to its AI provider.
- No medicine times on Inflow's widget: its health rules keep health out of new places without a consent switch.
- An Inflow tap is kept in memory (`OpenPlaceInbox`), because Android replays MainActivity's old intent.
- Nexus writes 60 days of due items and shows 7, so the list stays right when Nexus is not opened.

- Releases go through GitHub (`gh workflow run ci.yml --ref main -f apps="deputy inflow pdf-editor"`): uploads from this Mac crawled at 2 to 60 KB/s and broke off. The workflow has no note field, so the Store says "Manual release". One run at a time on main; GitHub keeps only one pending run and cancels an older pending one.

## Evidence / facts already verified (2026-12-25)

- Released from main 46b02d072 (#151): Deputy 22, Inflow 26, Nexus 41. All installed on the phone from the Store.
- The four fixes are on main as e3f8b6d0b (#156). `pnpm test`, `pnpm typecheck` and the Kotlin tests of home-widget, Deputy, Inflow and nexus-links pass. Two Inflow upgrade tests always skip on this Mac: they need `tools/jvmcheck`'s SQLite driver.
- Each APK carries its own colours, light and dark, and a widget receiver that is not exported. An independent review's findings are all fixed.

## Phone results (Android 17, HyperOS 4)

Full list: `docs/handoffs/phone-checks.md`, "Home-screen widgets". HyperOS reports 4 by 2 cells as about 332 by 164 dp.
- Passed: Inflow at nine sizes, every button of all three widgets, Stop, the switch that hides amounts.
- Passed: Deputy, asked to read Inflow's amount off the home screen, answered "NOT VISIBLE". Every text of Inflow's widget carries the package `com.haroon.inflow`, which Deputy's rule needs.
- The checks not run then were done in the second and third phone checks, below. The third one contradicts the "NOT VISIBLE" result: that task swiped to the widget after Deputy's first look, which is probably why it passed.

## Using the phone

- `coord claim device:49kjmnuwonkffqzh "<what for>"` first, release after; coord is at `~/.claude/plugins/cache/claude-agent-workflow/coord/1.0.1/bin/coord`.
- Ask the owner whether it is a good time. They often touch the phone during tests: in logcat `deviceId=6` is a finger, `-1` is adb. The owner arranged the widgets on the first home page, so leave the layout as it is and put any test resize back.
- Pressing Home twice jumps to the main page. Before every tap check that the widget is there (`dumpsys window | grep mCurrentFocus`, and a pixel of its main button: Inflow 5eead4, Deputy fb923c, Nexus ff6b6b in dark mode).
- Wake the screen first and press for 120 ms (`input swipe x y x y 120`). The widget picker's tiles need a plain `input tap`.
- `uiautomator dump` interrupts Deputy: never while it runs a task.
- Inflow asks for the owner's fingerprint on every open. Screenshots hold private data: delete them after.
- An update from the Store shows "Update this app?", Google Play Protect's "App scan recommended" (choose Scan app within about 17 seconds), then a Xiaomi "Passed security tests" page with ads: leave it with Back.

## File map

- `packages/home-widget`: layout rules (`WidgetLayout`), renderer (`HomeWidgetProvider`), colours from the tokens.
- Deputy: `DeputyWidget`, `DeputyWidgetContent`, `QuickOpen`, `ObservationBuilder` (what Deputy may read), `App.tsx`.
- Inflow: `InflowWidget`, `InflowWidgetContent`, `WidgetOpenActivity`, `App.tsx`, `src/HomeScreen.tsx`, `src/SettingsScreen.tsx`.
- Nexus (`apps/pdf-editor-mobile`): `modules/nexus-links` `NexusWidget` and `NexusWidgetContent`, `src/nexus/today-share.ts`, `ShortcutLinks` in `modules/audio-chunks`.
- Plan: `docs/superpowers/plans/2026-12-25-home-widgets.md`.

## Session log

- 2026-12-27 S2, continued: notes merged to main (#158), then the last two checks: Inflow's to-do passes, Deputy's first look sends a screenshot of private widgets.
- 2026-12-25 S2 (19:10 to 19:52): run 51796158292 published; Deputy 23 and Nexus 42 updated from the Store, the owner put on Inflow 28; all checks run, two flaws left.
- 2026-12-25 S1: design approved from a mockup, built, reviewed, fixed, merged (#151), released, checked on the phone. Four flaws found, fixed and merged (#156). Release run 51796158292 started for all three apps. Handed off while it was running.

## Results of the second phone check (2026-12-25, 19:30 to 19:46: Deputy 23, Inflow 28, Nexus 42)

- (a) Button names at 4 by 2: Deputy and Inflow pass. **Nexus fails**: five buttons are about 56 dp wide here, `LABEL_WIDTH` asks 60.
- (b) Narrow lines pass: "Spent" with the amount, to-dos without "Overdue".
- (c) Inflow Search: the box is above the keyboard with one suggestion waiting, but **the scroll falls short by the height of the Waiting card**, twice at the same place: `searchY` is still the value from before the card was laid out. With three suggestions (the most shown) it probably still ends under the keyboard; not seen.
- (d) Deputy's Saved and History headings pass.
- Nexus's due line, Deputy's saved line (opens a draft, starts nothing) and "Needs your OK" pass. The test run was denied at step 7; nothing was sent.
- Light mode at font 1.3 and 2.0 (the largest) passes. Settings put back: font 1.0, dark mode on.
- Deputy's draft sheet: adb taps on the middle of Start (y 2285 of 2400) did nothing twice; its top edge (y 2232) worked. Not tried with a finger.

- Restart passes: about 20 seconds after the phone started, the test widgets had their lines again; the owner's page followed, and Deputy's Saved button worked.
- Clearing the due date took the line off Nexus's widget.
- Every test entry and test widget is removed; the owner's layout is unchanged.

## Third phone check (2026-12-27: Deputy 23, Inflow 28, Nexus 42)

- Inflow: a to-do due today appears with "Today" and goes once it is done. Pass.
- **Deputy sends a picture of private widgets to its AI provider. Fail, 2 of 2 runs started from a home page with Inflow's or Nexus's widget.** Every run asks for a screenshot with its first look (`look = true` in `AgentLoop`). `screenshotSafe` (`ObservationBuilder`) blocks it only when a private widget's node is in the list just read. Probable cause, not proven: right after Back from Deputy to the launcher, that list does not hold the widgets' nodes yet, while the screenshot already shows them. The phone was under heavy load (about 17).
- The first of the two runs had Inflow's 4 by 4 test widget on the page, with five of the owner's to-do titles and no amounts. The second showed test data only.
- Test entries, test widgets and both runs are removed; the owner's page is unchanged.

## Current state + exact next step

On 2026-12-27: Deputy 23, Inflow 28 and Nexus 42 are on the phone from the Store and every check has run. The phone is released.

The Deputy screenshot above stays unfixed: the owner chose the workaround on 2026-12-27, so change no code unless they ask. If they do: look at the nodes again after the capture and drop the picture if a private widget is there by then, and never take the first look's picture of the launcher. Test it from a page with test data only. The workaround: don't start a Deputy task from a page with Inflow's widget, or turn off Inflow's Settings > Your other apps > Show amounts and names on the widget.

Two flaws are known. The owner decided on 2026-12-25 to leave both as they are: no code changes, and no next step unless the owner asks for one. If they do:

1. Nexus's button names at 4 by 2: `WidgetLayout` (`packages/home-widget`) drops names below `LABEL_WIDTH` 60 dp, and five buttons get about 56 on this phone. "Repeating", the label that needs 60, is Deputy's; Nexus's longest is "Meeting".
2. Inflow's Search scroll (`apps/inflow/src/HomeScreen.tsx`): the 300 ms timer reads `searchY` before the Waiting card is laid out. Scroll again when the box's position changes just after a widget search. Check it with two or three suggestions waiting.

Widget layout the owner set at 19:16 and later: page 1 has IELTS 4 by 2, Inflow 4 by 2, Nexus 1 by 3, Deputy 1 by 3, Calendar 2 by 3. Test new sizes on an empty last page (long-press, swipe to the blank page, Widgets), which disappears once it is empty.

Two test tasks of this session are still in Deputy's history ("Go to the home screen and swipe right once...", "Wait for 60 seconds..."); the owner knows.
