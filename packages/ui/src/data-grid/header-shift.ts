// Where a grid's header rows sit when the page scrolls instead of the grid. Sticky positioning
// cannot hold them then: the grid's scroll area, which scrolls sideways, is their scroll
// container, and it does not scroll down. So they are moved down by what the page has scrolled
// past the grid's top, never beyond the grid's bottom.

/** How far down, in px, the header rows move. */
export function headerShift({
  areaTop,
  areaHeight,
  headerHeight,
}: {
  /** The scroll area's top relative to the viewport's; negative once scrolled past. */
  areaTop: number;
  /** The scroll area's inner height, header rows included. */
  areaHeight: number;
  headerHeight: number;
}): number {
  return Math.max(0, Math.min(-areaTop, areaHeight - headerHeight));
}
