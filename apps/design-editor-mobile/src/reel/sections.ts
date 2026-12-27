// Which parts of the reel screen's photos group show (app/reel.tsx). After a search the group always shows, so the
// owner can see what was left out, use a photo anyway, or forget their never-pick choices, even when those choices
// left no photos at all.
export interface ReelSectionsInput { searched: boolean; picks: number; leftOut: number; choices: number }
export interface ReelSections { group: boolean; grid: boolean; leftOut: boolean; never: boolean; noPhotos: boolean }

export function reelSections(s: ReelSectionsInput): ReelSections {
  return {
    group: s.searched && (s.picks > 0 || s.leftOut > 0 || s.choices > 0),
    grid: s.searched && s.picks > 0,
    leftOut: s.searched && s.leftOut > 0,
    never: s.searched && s.choices > 0,
    noPhotos: s.searched && s.picks === 0,
  };
}

// The side of a square photo, four in a row inside a Group, which draws a 1 dp line on each side.
export const gridTile = (screenW: number, margin: number, gap: number): number => Math.floor((screenW - 2 * margin - 2 - 3 * gap) / 4);
