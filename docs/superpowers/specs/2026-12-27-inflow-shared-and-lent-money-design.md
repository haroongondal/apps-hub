# Inflow: shared and lent money

Not approved, not built. Addition 2 of the 2026-12-27 review. Stands in for Splitwise. Size: M. Best after "What was this for?".

## What it is for

Knowing who owes what without typing amounts: Inflow already has the payment, and sees the money when it comes back.

## What the person sees and does

- **Main action:** on a payment's sheet, "Shared or lent". Lent: the whole amount, one name. Shared: pick or type names, equal parts by default,
  each part can be changed, and "my part" is always shown.
- **First screen:** Money, Overview, a group "Owed to you": one row for each person and currency, the sum, and since when. A row opens each
  payment, what came back, "Mark as paid back" and "Draft a reminder".
- When money comes in from that person, the row says "Example Person sent PKR 1,500. Is this for the dinner?" with Yes and No. Inflow never
  settles anything by itself.
- "Draft a reminder" hands a sentence to Deputy. Deputy shows it and asks before it sends.

## What it builds on

- The payment: `src/TxnSheet.tsx`, `SqlLedgerStore`, and `MoneyTotals.partyKey` for the person.
- Money coming back: `Ledger.onNewTxn`, next to `MoneySuggestions`, which already looks at money in from a name.
- The reminder: `PROPOSE_TASK` (`core/ProposeToDeputy.kt`, `android/ProposeBill.kt`). Deputy's approval stays in front of the send.
- A due day: a to-do with a date, which now rings (`core/TodoReminders.kt`).

## Data kept, and where

Two new tables in the encrypted ledger: a share (payment, person, part, currency, day) and a settlement (share, incoming payment or "by hand",
amount). They go with the payment when it is deleted, after a question. Contacts are not read: names come from past payments or are typed.

## What leaves the phone

Nothing by itself. On the tap "Draft a reminder", Deputy gets the name, the amount and the reason as quoted text, and its AI provider sees them
while it writes the message. That is new: see question 1. Ask AI and the reports never get these tables.

## What could go wrong

- **The totals.** The Money tab counts the full payment out and the full return in. Changing that would make it differ from the bank, so the
  totals stay and "Owed to you" stands beside them. Budgets (addition 3) could use "my part".
- A part comes back, or one payment settles two shares: a settlement holds an amount, and the oldest share is offered first.
- The bank writes the name in another way: matching needs the same Money tab person, and always the owner's Yes.
- Rounding three ways: the odd paisa goes to "my part", so the parts always add up to the payment.

## How it is tested

Pure Kotlin: parts add up to the payment; partial and too-large returns; two currencies never mixed; a deleted payment; a name in two spellings;
the Money tab's totals are the same before and after. The Deputy extras run against the fixture in `packages/app-link-contract`.

## Left out

Groups, money the owner owes others, interest, reading contacts, sending without Deputy, syncing with another person's phone.

## Questions for the owner

1. May the name, amount and reason go to Deputy, and so to its AI provider, when you tap "Draft a reminder"? Without a yes, the button copies a
   sentence for you to paste.
2. Do you also need "I owe", for money someone paid for you? It would double the screen, so it is left out for now.
3. Should "Owed to you" be on Home too, or only in Money (suggested)?
