// The stamp each new job's id starts with: "<ms>-<four letters>". The milliseconds never repeat in a run, even when two
// starts share a millisecond or the clock moves back, and the random letters keep a new id apart from rows saved
// before the app restarted. Ids stay plain letters, digits and dashes, because the service names a cache folder after them.
let last = 0;

export function jobStamp(now: number = Date.now(), random: () => number = Math.random): string {
  last = Math.max(Math.floor(now), last + 1);
  const letters = Array.from({ length: 4 }, () => Math.floor(random() * 36).toString(36)).join('');
  return `${last}-${letters}`;
}
