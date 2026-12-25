# Home widgets implementation plan

**Goal:** one resizable home-screen widget each for Deputy, Inflow and Nexus.

**Spec:** `docs/superpowers/specs/2026-12-25-home-widgets-design.md`

**Architecture:** `packages/home-widget` (Expo-autolinked Android library, no JS module) holds the pure `WidgetLayout.plan`, the content types and `HomeWidgetProvider`, which renders content off the main thread for every size the launcher reports. Each app has a pure content builder in its module's `core/` and a thin provider in `android/`.

**Execution:** inline in one session, then one fresh reviewer (owner's rule: never `superpowers:subagent-driven-development`).

## Global constraints

- minSdk 33 (Deputy, Inflow) and the Expo default (Nexus): `RemoteViews(Map)` only from API 31, with a portrait/landscape fallback.
- New `*.test.ts` files must be added to that package's `test` script by name.
- No commit, push or release without the owner's word. No Claude attribution lines.

## Review focus

1. The process died during a Deputy run: Stop must set the widget back to Ready, not leave "Working on a task".
2. Inflow's database can't be opened: the widget says to open Inflow and still has its buttons.
3. The launcher reports no sizes, or zeros: the widget falls back to a usable layout.
4. Large font size: fewer lines, no cut text, at least one button.
5. A burst of notifications: at most one redraw a second.

## Tasks

- [x] **1. `packages/home-widget`.** `core/WidgetLayout.kt`: `plan(width: Float, height: Float, lines: Int, buttons: Int, fontScale: Float): WidgetPlan(shape, lines, buttons, labels)`. `core/WidgetContent.kt`: `WidgetLine(text, detail, target)`, `WidgetButton(icon, label, target)`, `WidgetContent(title, lines, buttons, empty)`. `core/WhenText.kt`: `day`, `dayTime`. `HomeWidgetProvider`: `content(context)`, `tap(context, target)`. `HomeWidgets.refresh(context, provider)`, once a second at most. Tests: `WidgetLayoutTest`, `WhenTextTest`, `colors.test.ts` (each app's XML equals its palette).
- [x] **2. Deputy.** `core/DeputyWidgetContent.kt`, `android/DeputyWidget.kt`; `QuickOpen` gains the three open-a-section actions; `App.tsx` scrolls to Saved tasks or History; refresh on runs, gates, tasks, drafts and schedules. `ObservationBuilder` never reads an Inflow or Nexus view embedded in another app. Tests: `DeputyWidgetContentTest`, `ObservationLiftTest`, `QuickDraftTest`, `quickDraft.test.ts`.
- [x] **3. Inflow.** `core/InflowWidgetContent.kt`, `android/InflowWidget.kt`; meta `widgetPrivate` ("0" hides); `WidgetOpenActivity` and `OpenPlaceInbox` carry a tap to `takeOpenPlace`; `StoreHolder.captured` replaces the direct `onCaptured` calls. Tests: `InflowWidgetContentTest` (no amount or title when hidden; health never read), a settings test, the open-screen allow list.
- [x] **4. Nexus.** `core/NexusWidgetContent.kt`, `android/NexusWidget.kt` in `nexus-links`; `files/widget.json` (60 days written, 7 shown) beside `today.json`; `ShortcutLinks` gains Scan and Ask. Tests: `NexusWidgetContentTest`, `today-snapshot.test.ts`, `launcher-shortcuts.test.ts`.
- [x] **5. Gates.** `pnpm test`, `pnpm typecheck`, Gradle unit tests and `assembleDebug` for the three apps; check merged manifest and colours in each APK.
- [x] **6. Review and docs.** Fresh reviewer on the diff; AGENTS.md; `docs/handoffs/phone-checks.md`.
- [ ] **7. Phone.** Add, resize and tap each widget on the owner's phone, when the coord queue is free and the owner has said how to install.
