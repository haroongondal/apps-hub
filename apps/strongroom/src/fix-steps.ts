import type { EntryView } from 'strongroom-vault';

export interface FixSteps {
  title: string;
  body: string;
  // Which password each Copy button copies: the entry's own, or the new one this phone kept beside it.
  copies: { title: string; subtitle: string; id: string; field: 'password' | 'made' }[];
  // 'now' loses nothing: what the login holds is kept already, or will be.
  putBack: 'now' | 'ask' | null;
  // What the vault must still find in the login for "The site accepted it" to count; null when it can't be offered.
  accept: 'new' | 'other' | null;
  acceptLabel: string;
  goBack: boolean;
}

/** What is left to do for a login whose new password waits for its site; null when nothing waits. */
export function fixSteps(entry: EntryView): FixSteps | null {
  const { id, fix } = entry;
  if (!fix) return null;
  const old: FixSteps['copies'] = fix.oldId ? [{ title: 'Old password', subtitle: 'Kept for now', id: fix.oldId, field: 'password' }] : [];
  const goBack = fix.oldId !== null;
  const acceptLabel = fix.accepted ? 'I changed it myself' : 'The site accepted it';
  if (fix.holds === 'new') {
    return {
      title: 'Now change it on the site',
      body: 'The new password is saved in this login. The old one is kept too, until you say the site accepted the new one.',
      copies: [...old, { title: 'New password', subtitle: 'Saved in this login', id, field: 'password' }],
      putBack: null,
      accept: 'new',
      acceptLabel,
      goBack,
    };
  }
  if (fix.holds === 'old') {
    return {
      title: 'The old password is back in this login',
      body: fix.made
        ? 'It was saved over the new one, perhaps by Chrome on your computer. The new password is still kept on this phone. Put it back before you finish.'
        : "It was saved over the new one, perhaps by Chrome on your computer, and the new one isn't on this phone. Finish on the phone that made it, or go back to the old password and make another.",
      copies: fix.made ? [...old, { title: 'New password', subtitle: 'Kept on this phone', id, field: 'made' }] : old,
      putBack: fix.made ? 'now' : null,
      accept: null,
      acceptLabel,
      goBack,
    };
  }
  return {
    title: 'This login has another password now',
    body: fix.accepted
      ? "It isn't the new one you said the site accepted. If you didn't change it, another device put it there, so put the new one back. This phone keeps the new one until you choose."
      : "It isn't the new one you made here. Find out which one the site takes before you finish. This phone keeps the new one until you choose.",
    copies: [
      ...old,
      { title: 'Password in this login now', subtitle: 'Saved after you made the new one', id, field: 'password' },
      { title: 'New password made here', subtitle: 'Kept on this phone', id, field: 'made' },
    ],
    putBack: goBack ? 'ask' : 'now',
    accept: 'other',
    acceptLabel,
    goBack,
  };
}
