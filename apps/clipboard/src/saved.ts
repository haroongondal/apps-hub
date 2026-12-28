import type { SaveTextOutcome } from 'clipboard-core';

/** What the sheet shows beside its two fields after a tap on Save; empty when the text was saved. */
export interface SaveErrors {
  name?: string;
  text?: string;
}

export function saveErrors(outcome: SaveTextOutcome): SaveErrors {
  switch (outcome) {
    case 'saved':
      return {};
    case 'no_name':
      return { name: 'Give it a name, so you can tell it apart in the bubble.' };
    case 'no_text':
      return { text: 'Type or paste the text you want to keep.' };
    case 'too_long':
      return { text: 'This is longer than 2,000 characters. Shorten it, then save.' };
    case 'code':
      return { text: 'A number of 4 to 8 digits counts as a one-time code or a PIN, and Clipboard never keeps those. Add some words to it, or keep it in Strongroom.' };
    default:
      return { text: 'It could not be saved. Check that the phone has free space, then try again.' };
  }
}
