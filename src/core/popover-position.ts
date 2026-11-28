export function popoverPosition(
  anchor: { left: number; right: number; top: number; bottom: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  const margin = 10,
    gap = 8;
  const width = Math.min(size.width, Math.max(0, viewport.width - margin * 2));
  const above = Math.max(0, anchor.top - gap - margin);
  const below = Math.max(0, viewport.height - anchor.bottom - gap - margin);
  const up = above >= size.height || above > below;
  const maxHeight = Math.min(size.height, up ? above : below);
  return {
    width,
    maxHeight,
    left: Math.max(
      margin,
      Math.min(anchor.right - width, viewport.width - width - margin),
    ),
    top: Math.max(
      margin,
      up ? anchor.top - gap - maxHeight : anchor.bottom + gap,
    ),
  };
}
