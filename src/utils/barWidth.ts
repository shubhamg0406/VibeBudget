/** Width of a progress bar. Nothing, a refund or a missing value leaves it empty; anything above zero stays visible. */
export const barWidth = (percent: number | null | undefined, smallest = 4) =>
  !percent || Number.isNaN(percent) || percent < 0 ? "0%" : `${Math.min(100, Math.max(smallest, percent))}%`;
