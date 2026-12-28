# Clipboard: named saved texts in the bubble

Status: approved by the owner on 2026-12-27 and built on 2026-12-28 (branch `up2/clipboard`); not yet checked on the phone. The owner's answers:
never given to Nexus or any other app; the full text is shown in the bubble; made for about ten.

What the build added to this page:
- "Save with a name" turns the clip into the saved text, so a pinned clip leaves what Nexus reads. A pinned clip that says the
  same as a saved text, whatever its spaces and line breaks, is not given to Nexus either.
- A saved text has no Open link, Call, Open map, Track parcel, Copy IBAN or Add to Inflow: each hands it to another app or makes a clip of it.
- The bubble shows the whole text, not only its first line. A text over 2,000 characters is refused, not cut.
- A copied or pasted saved text is marked sensitive on the clipboard, and its bubble row is hidden from apps that read the screen through
  accessibility, except real screen readers. While the bubble's list holds one, it is left out of screenshots, recordings and casts.

## Intent

Paste the things you type again and again (address, account number, usual replies) by their name, in two taps, in any app. Stands in for a
paid text expander.

## What the person sees and does

- **In the bubble (the main action):** tap the bubble while typing. "Saved texts" comes first: one row each, the name in normal text and the
  first line of the text under it. Tap a row and it is pasted into the field, as clips are today. The recent clips follow.
- **In Clipboard:** a clip's menu gets "Save with a name". It opens a sheet with two fields, Name and Text, the text already filled in. The
  same sheet opens from a "New saved text" button, empty, and from "Edit" on a saved text.
- A saved text stays until it is deleted. In the app it is listed first, with its name as the title. Search finds it by name and by text.
- With no saved texts, the bubble looks as it does today.

## What it builds on

- Pins: a saved text is a pinned text clip that has a name. `core/ClipSchema.kt` gets one column, `label` (table version 4).
- The bubble's list and paste: `android/Bubble.kt` (`showPanel`, `row`, `paste`), `core/BubblePlace.kt` (`panelRows`), `ClipStore.recentText`.
- The app: `App.tsx` (the clip's `RecordMenu`), `Sheet`, `Field` and `Button` from `@apps-hub/ui`, `src/rows.ts` for the title.
- Search: `core/ClipSearch.kt`. Text rules (2,000 characters, one-time codes): `core/SharedText.kt`.
- Typing the name happens in the app only: the bubble's windows never take the keyboard from the field.

## Data and what leaves the phone

- The name and text are kept in Clipboard's own database on this phone, like every clip. The app has no internet permission and no backup.
- Nothing new leaves the app. Pinned clips can already be read by Nexus when that switch is on, and a saved text is pinned (question 1).

## What could go wrong

- "Clear all" deletes pinned clips too. It must keep saved texts, and its question must say so.
- Pasting moves a clip to the top today (`ClipStore.reuse`). Saved texts need a fixed order, or a row moves from where the thumb expects it.
- A saved text in the wrong field shares an address or account number. The name on the row is the protection; there is no undo after a paste.
- A PIN or any number of 4 to 8 digits counts as a one-time code and is never kept. The sheet must say so and not save an empty row.
- Clipboard has no backup, so a lost phone or an uninstall loses the saved texts.

## How it is tested

- JVM: the table upgrade from version 3 keeps every row; saved texts come first in a fixed order; "Clear all" keeps them; a code is refused.
- `node --test`: the row title is the name; the sheet's errors for an empty name or text.
- On the phone: save one with a name, paste it from the bubble in two apps, edit it, delete it, "Clear all".

## Size

Small: one column, one sheet, one group in the bubble. No new dependency or permission.

## Left out

Folders, shortcuts that expand while typing, blanks to fill in ("Dear ..."), pictures, sync, passwords (they belong in Strongroom).

## Questions for the owner

1. Nexus can read pinned clips when its switch is on. Should saved texts be kept from Nexus? Suggested: yes, always.
2. Should the bubble hide most of an account number under its name (only the last four digits)? Suggested: no, so a wrong one is noticed.
3. About how many saved texts do you expect? Up to about ten fit above the recent clips; more would need their own tab in the bubble.
