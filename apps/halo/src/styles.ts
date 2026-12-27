// The order of the light styles on the Lights screen. Pure, so it is tested without React.
import type { PatternFamily, PatternInfo } from '../modules/halo-engine/src/index.ts';

/** The style in use (an unknown id falls back to the first, as the engine does) and every style by family, the one in use included. */
export function styleGroups(patterns: readonly PatternInfo[], selected: string): { inUse: PatternInfo | undefined; families: [PatternFamily, PatternInfo[]][] } {
  const families = new Map<PatternFamily, PatternInfo[]>();
  for (const p of patterns) families.set(p.family, [...(families.get(p.family) ?? []), p]);
  return { inUse: patterns.find((p) => p.id === selected) ?? patterns[0], families: [...families] };
}

/** The picture at the top of the screen is drawn first. */
export function drawOrder(patterns: readonly PatternInfo[], selected: string): string[] {
  const ids = patterns.map((p) => p.id);
  return ids.includes(selected) ? [selected, ...ids.filter((id) => id !== selected)] : ids;
}
