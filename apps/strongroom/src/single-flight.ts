// One native call at a time from a button: a second tap while the first is still open (a scanner or picker screen
// starting) is ignored, so it can't open a second scanner over the first. Pure TypeScript.
export function singleFlight(): <T>(call: () => Promise<T>) => Promise<T> | null {
  let open = false;
  return <T>(call: () => Promise<T>): Promise<T> | null => {
    if (open) return null;
    open = true;
    let p: Promise<T>;
    try {
      p = call();
    } catch (e) {
      open = false;
      return Promise.reject(e);
    }
    return p.finally(() => {
      open = false;
    });
  };
}
