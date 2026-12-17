// The native reads cannot be cancelled, so ask for one at a time and keep only the newest request that arrives meanwhile.
export function singleFlight<A, T>(
  run: (arg: A) => Promise<T>,
  done: (value: T, arg: A) => void,
  failed: (error: unknown, arg: A) => void = () => undefined,
): (arg: A) => void {
  let running = false;
  let waiting: { arg: A } | undefined;
  const start = (arg: A) => {
    running = true;
    run(arg)
      .then(
        v => { if (!waiting) done(v, arg); },
        e => { if (!waiting) failed(e, arg); },
      )
      .finally(() => {
        running = false;
        const next = waiting;
        waiting = undefined;
        if (next) start(next.arg);
      });
  };
  return arg => {
    if (running) waiting = { arg };
    else start(arg);
  };
}

// For reads that run side by side: each takes a ticket, and its answer may land only while no newer read started.
// `drop` makes every ticket out of date, for when the screen no longer wants any answer (the input was cleared).
export function newestOnly(): { take: () => () => boolean; drop: () => void } {
  let latest = 0;
  return {
    take: () => {
      const mine = ++latest;
      return () => mine === latest;
    },
    drop: () => { latest++; },
  };
}
