export interface BackPorts {
  /** Closes the signature sheet; false when it was not open. */
  closeField(): boolean;
  reading(): boolean;
  /** The arrow's own way out: leaves when nothing changed, otherwise asks first. */
  leave(): void;
}

/** Android Back in the editor. False lets Android close the screen at once: while only reading there is nothing to lose. */
export function backPress({ closeField, reading, leave }: BackPorts): boolean {
  if (closeField()) return true;
  if (reading()) return false;
  leave();
  return true;
}

export interface LeavePorts {
  /** Asks the page whether anything is unsaved; `changed` brings its answer. */
  askPage(): void;
  /** Asks the owner. True: leave. */
  confirm(): Promise<boolean>;
  /** A page that does not answer in this time (still loading, or busy) counts as changed. */
  waitMs: number;
}

/** Whether the editor may close. Back, the arrow and a link from outside share one question. */
export function leaveAsker({ askPage, confirm, waitMs }: LeavePorts) {
  let open: Promise<boolean> | null = null;
  let answer: (changed: boolean) => void = () => undefined;
  return {
    mayLeave(): Promise<boolean> {
      open ??= new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(true), waitMs);
        answer = (changed) => {
          clearTimeout(timer);
          resolve(changed);
        };
        askPage();
      })
        .then((changed) => !changed || confirm())
        .finally(() => {
          open = null;
        });
      return open;
    },
    changed: (changed: boolean) => answer(changed),
  };
}
