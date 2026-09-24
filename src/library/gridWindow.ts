/**
 * Pure windowing maths for the virtualised Library grid (M6). Given the scroll
 * position and geometry, it returns which item range to render and how much
 * empty space to pad above and below, so a 5,000-photo grid only mounts the
 * tiles on screen. Framework-free; the component supplies measured sizes.
 */

/** The slice of items to render plus the spacer heights that keep scroll correct. */
export interface GridWindow {
  /** Number of tiles per row. */
  columns: number;
  /** First item index to render (inclusive). */
  startIndex: number;
  /** Last item index to render (exclusive). */
  endIndex: number;
  /** Pixels of empty space above the rendered rows. */
  topPad: number;
  /** Pixels of empty space below the rendered rows. */
  bottomPad: number;
  /** Total content height, so the scroll track is the right length. */
  totalHeight: number;
}

/** Inputs describing the grid's current layout and scroll state. */
export interface GridWindowInput {
  /** Total number of items in the grid. */
  itemCount: number;
  /** Available width for tiles, px. */
  containerWidth: number;
  /** Visible height of the scroll viewport, px. */
  viewportHeight: number;
  /** Current scrollTop of the viewport, px. */
  scrollTop: number;
  /** Target tile width, px (from the size slider). */
  tileWidth: number;
  /** Full height of one row (tile + meta + gap), px. */
  rowHeight: number;
  /** Extra rows to render above/below for smooth scrolling. */
  overscanRows?: number;
}

/** Computes how many columns fit, clamped to at least one. */
export function columnsFor(containerWidth: number, tileWidth: number): number {
  if (containerWidth <= 0 || tileWidth <= 0) return 1;
  return Math.max(1, Math.floor(containerWidth / tileWidth));
}

/**
 * Computes the render window for the current scroll position. Rows outside the
 * viewport (beyond the overscan margin) are excluded and replaced by spacers.
 */
export function computeGridWindow(input: GridWindowInput): GridWindow {
  const overscanRows = input.overscanRows ?? 2;
  const columns = columnsFor(input.containerWidth, input.tileWidth);
  const rowCount = Math.ceil(input.itemCount / columns);
  const totalHeight = rowCount * input.rowHeight;

  if (input.itemCount === 0 || input.rowHeight <= 0) {
    return { columns, startIndex: 0, endIndex: 0, topPad: 0, bottomPad: 0, totalHeight };
  }

  const firstVisibleRow = Math.floor(input.scrollTop / input.rowHeight);
  const visibleRows = Math.ceil(input.viewportHeight / input.rowHeight);
  const startRow = Math.max(0, firstVisibleRow - overscanRows);
  const endRow = Math.min(rowCount, firstVisibleRow + visibleRows + overscanRows);

  const startIndex = startRow * columns;
  const endIndex = Math.min(input.itemCount, endRow * columns);
  const topPad = startRow * input.rowHeight;
  const bottomPad = Math.max(0, totalHeight - endRow * input.rowHeight);

  return { columns, startIndex, endIndex, topPad, bottomPad, totalHeight };
}
