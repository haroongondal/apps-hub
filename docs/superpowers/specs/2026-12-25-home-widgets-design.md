# Home-screen widgets for Deputy, Inflow and Nexus

Approved by the owner on 2026-12-25 from a resizable mockup, with one choice: Inflow shows amounts and names from the start and a switch in Settings hides them.

## Intent

See what matters and start the common actions from the home screen, at whatever width and height the owner gives the widget.

## What each widget shows

| App | Title | Lines | Buttons, most useful first |
|---|---|---|---|
| Deputy | Ready, Working on a task, Needs your OK, or Deputy is off | Next repeating tasks, drafts, saved tasks | New task (Stop while a task runs), Saved, History, Repeating |
| Inflow | Today | Spent today, open to-dos, bills and meetings in the next 3 days, suggestions waiting | Add to-do, Money, Search, Medicines |
| Nexus | Due soon | Items due in the next 7 days | Note, Voice, Meeting, Scan, Ask |

## How size changes it

The launcher reports the widget's sizes in dp and `WidgetLayout.plan` picks the shape. No maximum size; the smallest is one cell.

- Narrower than 120 dp: a column of icon buttons, as many as fit the height, at least one.
- Shorter than a title, one line and a button (130 dp): a row. From 202 dp wide it has the first line and buttons, below that buttons only.
- Anything larger: a card with title, lines and a button row. Height adds lines, width adds buttons. Labels appear under the icons once each button has 60 dp and the card is 160 dp tall. Below 200 dp wide a line drops its detail, except the spending.
- Text heights grow with the phone's font size, so larger text means fewer lines, never cut ones.

## Constraints

- The widgets only open screens. Deputy's never starts a task or answers an approval (Stop is the one direct action, as on its notification). Inflow's screens still ask for the fingerprint first. Nexus's go through `ShortcutActivity`'s fixed links.
- Inflow with the switch off: no amount, no to-do title. Health data is never on the widget, whatever the switches say.
- Deputy reads the home screen while it works. It must not read Inflow's or Nexus's widget there, or their lines would go to its AI provider.
- Home screen only: `home_screen|not_keyguard`.
- Colours come from `packages/ui` tokens, light and dark. Buttons are at least 48 dp. Sentence case, plain words.
- No new third-party dependency.

## Approaches

1. **Shared package with plain RemoteViews (picked).** One layout engine in `packages/home-widget`, each app supplies lines, buttons and taps.
2. Jetpack Glance: same result, but adds Compose runtime and compiler to three apps.
3. Separate code per app: every layout fix made three times.

## Left out

Configuration screens, more than one widget per app, custom fonts (RemoteViews uses the system font), iOS widgets, marking a to-do done from the widget.
