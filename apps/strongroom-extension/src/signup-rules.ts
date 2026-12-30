// Which password boxes of one form take a new password, so "Use a strong password" is offered there and fills them all. Pure: no DOM.
// newPasswordBoxes is the phone's SignupBoxes.find, rule for rule; both read signup-cases.json.

/** text: the box's name, id, placeholder and label. */
export type SignupBox = { autocomplete: string; text: string };
type Kind = 'current' | 'other' | 'repeat' | 'new' | 'plain';

// "newpassword" and "passwordConfirm" are one word to a page; every spelling of password is set apart first, so the words beside it stand alone.
const PASSWORD = /passwords?|passwd|pass|pwd|psw/g;
const word = (words: string) => new RegExp(`(?<![a-z])(${words})(?![a-z])`);
const CURRENT = word('current|old|existing|previous');
const OTHER = word('pin|mpin|tpin|otp|code|security|secret|answer|memorable|cvc|cvv|card');
const REPEAT = word('confirm|confirmation|repeat|re|retype|reenter|again|verify');
const NEW = word('new|create|choose');

function kindOf(box: SignupBox): Kind {
  const tokens = box.autocomplete.toLowerCase().split(/\s+/);
  if (tokens.includes('new-password')) return 'new';
  if (tokens.includes('current-password')) return 'current';
  const text = box.text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().replace(PASSWORD, ' password ');
  return CURRENT.test(text) ? 'current' : OTHER.test(text) ? 'other' : REPEAT.test(text) ? 'repeat' : NEW.test(text) ? 'new' : 'plain';
}

/** The boxes to fill, the new password first and then its repeat; empty for a sign-in or when it can't be told. signup: the form makes an account. */
export function newPasswordBoxes(boxes: readonly SignupBox[], signup: boolean): number[] {
  const kinds = boxes.map(kindOf);
  const open = [...kinds.keys()].filter((i) => kinds[i] !== 'current' && kinds[i] !== 'other');
  const first = kinds.indexOf('new');
  if (first >= 0) {
    const after = open.filter((i) => i > first);
    const said = after.filter((i) => kinds[i] !== 'plain');
    // The page names only the new one: the box after it is its repeat.
    return [first, ...(said.length > 0 ? said : after.slice(0, 1))];
  }
  const repeat = kinds.indexOf('repeat');
  if (repeat >= 0) {
    const before = open.filter((i) => i < repeat).at(-1);
    return before === undefined ? [] : [before, repeat];
  }
  const current = kinds.lastIndexOf('current');
  if (current >= 0) {
    const after = open.filter((i) => i > current);
    return after.length <= 2 ? after : [];
  }
  if (open.length === 1) return signup && kinds.length === 1 ? open : [];
  // Two are a new password and its repeat; before those, a third is the current one. An extra box of another kind (a PIN) makes two of them a guess.
  if (open.length === 2) return kinds.length === 2 ? open : [];
  return open.length === 3 ? open.slice(1) : [];
}

const MAKES = /(?<![a-z])(sign[ _-]?up|register|registration|join|get started|create( (a|an|my|your|new|free))* account)(?![a-z])/;
const SIGNS_IN = /(?<![a-z])(sign[ _-]?in|log[ _-]?in)(?![a-z])/;

const SENDS = /(?<![a-z])(continue|next|submit)(?![a-z])/;

/** Whether an element's text says a press on it sends the form. Long text is prose, not a button. */
export function saysSubmit(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t.length <= 30 && (MAKES.test(t) || SIGNS_IN.test(t) || SENDS.test(t));
}

const EYE = /^(show|hide|toggle|show ?(or|\/) ?hide)( ((the|my|your|new|current) )*password( visibility)?)?$/;

/** Whether a button's text says it shows or hides the password, and nothing else: "Show my account" can be the sign-in. */
export function saysEye(text: string): boolean {
  return EYE.test(text.trim().toLowerCase().replace(/\s+/g, ' '));
}

/** Whether a form makes an account, by its words from the nearest (its button) to the farthest (the page's address): the first that says either decides. */
export function pageMakesAccount(words: readonly string[]): boolean {
  for (const w of words) {
    const text = w.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    if (SIGNS_IN.test(text)) return false;
    if (MAKES.test(text)) return true;
  }
  return false;
}
