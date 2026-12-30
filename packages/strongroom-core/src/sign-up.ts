import type { Login } from './entry.ts';
import { usernameKey } from './username.ts';

// The phone keeps a suggested password as a login of its own the moment it is taken, and starts the login's note with this sentence until it
// has a username (SignUps.kt; sign-up.test.ts reads it there). A device that adds the username takes the sentence away.
export const SIGN_UP_NOTE = "Not finished yet. Strongroom made this password for a new account. If you have the account now, add your username here. If you don't, delete this login.";

/** The login as it is stored: with a username it is finished, so the mark goes and the owner's own note stays. */
export const settledSignUp = (login: Login): Login =>
  (login.note.startsWith(SIGN_UP_NOTE) && usernameKey(login.username) !== '' ? { ...login, note: login.note.slice(SIGN_UP_NOTE.length).replace(/^\n+/, '') } : login);
