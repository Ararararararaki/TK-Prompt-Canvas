export type CanvasResizeEdge = "right" | "bottom" | "corner";
/** Pointer deltas are screen pixels; output dimensions are world pixels, in MOSS units. */
export function resizedCanvas(
  base: { width: number; height: number },
  delta: { x: number; y: number },
  zoom: number,
  edge: CanvasResizeEdge,
) {
  const snap = (n: number) =>
    Math.max(64, Math.min(16384, Math.round(n / 16) * 16));
  return {
    width: edge === "bottom" ? base.width : snap(base.width + delta.x / zoom),
    height: edge === "right" ? base.height : snap(base.height + delta.y / zoom),
  };
}
