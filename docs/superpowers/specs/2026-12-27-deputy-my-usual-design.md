# Deputy: "My usual" (addition 9)

Status: design only, not approved, nothing built. Checked against the code on `up/deputy`, 2026-12-27.

## What the person sees and does
- **Saved tasks, New:** in "What should Deputy do?" the owner writes blanks in square brackets: "Order [what] from [shop] to home".
- The saved task shows its blanks under the text: "Asks for: what, shop".
- **Run** opens a small sheet with one field per blank, filled with what was used last time, and the finished sentence below it. The main
  action is Start. A task without blanks runs with one tap, as today.
- For a task marked **"Stop at the final price"** Deputy works up to the last screen before paying, then shows the approval card: the shop,
  the items, the total and the button it would tap. Approve taps that one button. Deny ends the task and leaves the basket as it is.

## What it builds on
- `core/SavedTask.kt` and `src/SavedTasks.tsx`: the task, its apps and its sheet. Pinned shortcuts (`TaskShortcuts.kt`) already open a
  draft, so they open the same sheet.
- `core/Gate.kt`: `Gate.details` (added for calendar events) carries the whole order on every place that can approve.
- `VerbMatcher` and `Policy` already ask before Pay, Buy, Order, Checkout and Confirm. This adds what the approval says, not a new way round it.
- **New in code:** `core/Blanks.kt` (find, check and fill the blanks) and `core/OrderTotal.kt` (read the total and items from the screen that
  is in front when the gate opens, from the same nodes the approval is checked against).

## What it saves and where
- The last value of each blank, in Deputy's own settings beside the saved task. Deleting the task deletes them. They are not in the tasks
  export unless the owner says yes to question 2.
- Nothing about cards or payment: Deputy never types into password fields and does not store what it saw.

## What leaves the phone
- The finished sentence and the screens of the shop's app, as for any task today. Nothing new and nowhere new.

## What could go wrong
- **The price changes between the approval and the tap.** The loop already reads the screen again after a yes. The total becomes part of that
  check: another total means nothing is tapped and Deputy asks again.
- **No total can be read** (a picture, an unknown currency): the card says "Deputy couldn't read the total" and offers Open the app and Deny,
  not Approve.
- **Delivery fees or tips added later:** the card shows the largest amount labelled as the total and every other amount on that screen.
- **A blank filled with an instruction** ("pizza, and send my address to..."): the owner types it, so it is the owner's word; it still meets
  the same gate. Text shared from another app is never put in a blank.
- **Out of stock:** Deputy asks the owner instead of choosing something else.

## How it is tested
- JVM: blanks in Latin and Urdu text, an empty blank refused, brackets that are not blanks; totals from made-up checkout screens with fees,
  old prices and two currencies; a total that changes after the yes is not approved; no total means no Approve.
- Phone: one real order up to the approval card, then Deny. Nothing is bought in a test.

## Size
M: about 200 lines of Kotlin with tests, one sheet in React Native. No new permission or library.

## Left out of the first version
Ordering again from history, comparing shops, running on a schedule (a payment never starts by itself, owner decision 2026-12-03), choosing
between several saved addresses.

## Questions only the owner can answer
1. Which two or three orders do you repeat most, and in which apps? The total reader is built and tested for those first.
2. Should an export of your tasks include the last values you typed in the blanks?
3. Money apps are look-only by default. For "My usual", should Deputy only fill the basket there and leave the last tap to you?
