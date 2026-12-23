import type { RowRange } from '../glyphs/atlas';

/**
 * The rows changed after version `seen`, as ranges to upload. Ranges with at most `maxGap` clean rows between them are
 * joined: a few spare rows cost less than another upload call.
 */
export function dirtyRanges(rowVersions: ArrayLike<number>, seen: number, maxGap = 2): RowRange[] {
  const ranges: { y: number; height: number }[] = [];
  for (let y = 0; y < rowVersions.length; y++) {
    if (rowVersions[y] <= seen) continue;
    const last = ranges.at(-1);
    if (last && y - (last.y + last.height) <= maxGap) last.height = y - last.y + 1;
    else ranges.push({ y, height: 1 });
  }
  return ranges;
}
