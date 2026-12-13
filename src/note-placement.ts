type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

// Search the free intervals between visible board materials. A nearest fit
// either lines up with the target or touches an edge of a free interval.
export function placeNote(
  bounds: Rect,
  target: Rect,
  obstacles: Rect[],
  width: number,
  height: number,
  focus = { x: width / 2, y: height / 2 },
  gap = 10,
) {
  const cx = (target.left + target.right) / 2,
    cy = (target.top + target.bottom) / 2;
  const right = bounds.right - width,
    bottom = bounds.bottom - height;
  if (right < bounds.left || bottom < bounds.top) return;
  const xs = new Set([bounds.left, right, cx - focus.x]);
  for (const box of obstacles) {
    xs.add(box.left - width - gap);
    xs.add(box.right + gap);
  }
  const rows = obstacles.slice().sort((a, b) => a.top - b.top);
  let best: { x: number; y: number } | undefined,
    distance = Infinity;
  for (const x of xs) {
    if (x < bounds.left || x > right) continue;
    let start = bounds.top;
    const consider = (end: number) => {
      if (start > end) return;
      const y = Math.max(start, Math.min(end, cy - focus.y));
      const d = Math.hypot(x + focus.x - cx, y + focus.y - cy);
      if (d < distance) {
        best = { x, y };
        distance = d;
      }
    };
    for (const row of rows) {
      if (row.right + gap <= x || row.left - gap >= x + width) continue;
      consider(Math.min(bottom, row.top - gap - height));
      start = Math.max(start, row.bottom + gap);
      if (start > bottom) break;
    }
    consider(bottom);
  }
  return best;
}
