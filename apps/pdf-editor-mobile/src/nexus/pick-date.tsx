import { Button } from '@apps-hub/ui';
import { NexusLinks } from 'nexus-links';

/** Android's own date and time dialogs. Nothing is shown where they are missing. */
export function PickDate({ from, onPick }: { from: number; onPick: (dueAt: number) => void }) {
  const pick = NexusLinks?.pickDue;
  if (!pick) return null;
  return (
    <Button
      label="Pick a date"
      size="sm"
      variant="secondary"
      onPress={() => void pick(from).then((at) => (at === null ? undefined : onPick(at)), (err) => console.warn('The date dialog did not open', err))}
      accessibilityHint="Opens a calendar, then a clock"
    />
  );
}
