import type { Box, Point } from "../../shared/scene/geometry";

export type SnapGuide = { at: number; kind: "grid" | "object" };
export type SnapResult = { delta: Point; x?: SnapGuide; y?: SnapGuide };
/** Screen-space magnet radius stays consistent at every zoom level. The shared
 * world bounding box anchors a multiselection without altering relative offsets. */
export function snapTranslation(
  box: Box,
  delta: Point,
  options: {
    zoom: number;
    gridSize: number;
    grid: boolean;
    objects: Box[];
    radius?: number;
  },
): SnapResult {
  const tolerance = (options.radius ?? 8) / options.zoom;
  const result: SnapResult = { delta: { ...delta } };
  for (const axis of ["x", "y"] as const) {
    const length = axis === "x" ? "width" : "height",
      start = box[axis] + delta[axis];
    let distance = tolerance,
      correction = 0,
      guide: SnapGuide | undefined;
    // Prefer the grid on ties, to avoid jitter between coincident candidates.
    if (options.grid) {
      const at = Math.round(start / options.gridSize) * options.gridSize,
        d = at - start;
      if (Math.abs(d) <= distance) {
        distance = Math.abs(d);
        correction = d;
        guide = { at, kind: "grid" };
      }
    }
    for (const other of options.objects)
      for (const at of [
        other[axis],
        other[axis] + other[length] / 2,
        other[axis] + other[length],
      ])
        for (const own of [
          start,
          start + box[length] / 2,
          start + box[length],
        ]) {
          const d = at - own;
          if (Math.abs(d) < distance - 1e-8) {
            distance = Math.abs(d);
            correction = d;
            guide = { at, kind: "object" };
          }
        }
    result.delta[axis] += correction;
    result[axis] = guide;
  }
  return result;
}

/** Hide dense minor lines when zoomed out, while retaining world-grid phase. */
export function visibleGridStep(step: number, zoom: number) {
  while (step * zoom < 14) step *= 2;
  return step;
}
