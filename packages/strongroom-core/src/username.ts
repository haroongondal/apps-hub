// The phone's Usernames.same, rule for rule: a saved sign-in updates a login only when the two ends agree it is the same username, so a
// synced login never splits into two. Only these edge characters are removed (not every JavaScript \s), and the lowercasing is
// Unicode's locale-free full mapping, as Kotlin's lowercase() does. Shared cases: the phone's username-cases.json.
const EDGE = /^[ \t\r\n\f\v ]+|[ \t\r\n\f\v ]+$/g;

export const usernameKey = (username: string): string => username.replace(EDGE, '').toLowerCase();

export const sameUsername = (a: string, b: string): boolean => usernameKey(a) === usernameKey(b);
