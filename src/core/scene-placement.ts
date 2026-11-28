import type { Project, SceneNode } from "../../shared/model";
import {
  bounds,
  hitBox,
  screenToWorld,
  type Box,
  type Point,
} from "../../shared/scene/geometry";

const gap = 24;

export function visibleSceneBox(project: Project): Box {
  const element = document.querySelector<HTMLElement>(".canvas-host");
  if (!element?.clientWidth || !element.clientHeight)
    return {
      x: 0,
      y: 0,
      width: project.canvas.width,
      height: project.canvas.height,
    };
  const viewport = project.workspace.viewport;
  return {
    ...screenToWorld({ x: 0, y: 0 }, viewport),
    width: element.clientWidth / viewport.zoom,
    height: element.clientHeight / viewport.zoom,
  };
}

/** Automatic placement keeps the current camera and first uses space inside the visible output. */
export function arrangeSceneNodes(
  project: Project,
  nodes: SceneNode[],
  visible: Box,
  drop?: Point,
) {
  if (!nodes.length) return nodes;
  const stepX = Math.max(...nodes.map((n) => n.width)) + gap;
  const stepY = Math.max(...nodes.map((n) => n.height)) + gap;
  const gridPoint = (index: number, anchor: Point, columns: number) => ({
    x: anchor.x + (index % columns) * stepX,
    y: anchor.y + Math.floor(index / columns) * stepY,
  });
  if (drop)
    return nodes.map((node, index) => ({
      ...node,
      ...gridPoint(index, drop, 4),
    }));

  const left = Math.max(visible.x, 0),
    top = Math.max(visible.y, 0);
  const output = {
    x: left,
    y: top,
    width: Math.min(visible.x + visible.width, project.canvas.width) - left,
    height: Math.min(visible.y + visible.height, project.canvas.height) - top,
  };
  const area =
    output.width >= stepX + gap && output.height >= stepY + gap
      ? output
      : visible;
  const inset = Math.min(gap, area.width / 12, area.height / 12);
  const anchor = { x: area.x + inset, y: area.y + inset };
  const columns = Math.max(
    1,
    Math.min(4, Math.floor((area.width - gap) / stepX)),
  );
  const rows = Math.max(1, Math.floor((area.height - gap) / stepY));
  const occupied = project.nodes
    .filter((n) => !n.parentId && n.visible && n.opacity > 0)
    .map((n) => bounds(n));
  const lowerRow = occupied.reduce(
    (bottom, other) => {
      const intersectsColumns =
        other.x + other.width >= anchor.x &&
        other.x <= anchor.x + columns * stepX;
      return intersectsColumns
        ? Math.max(bottom, other.y + other.height + gap)
        : bottom;
    },
    anchor.y + rows * stepY,
  );
  let index = 0,
    overflow = 0;
  return nodes.map((node) => {
    const place = (p: Point) => ({ ...node, ...p });
    for (; index < columns * rows; index++) {
      const next = place(gridPoint(index, anchor, columns));
      if (occupied.some((other) => hitBox(next, other, false))) continue;
      occupied.push(next);
      index++;
      return next;
    }
    if (nodes.length > 1)
      return place(
        gridPoint(overflow++, { x: anchor.x, y: lowerRow }, columns),
      );
    // A full view can still accept a new item without hiding an identical item underneath it.
    const origins = new Set(project.nodes.map((n) => `${n.x},${n.y}`));
    let i = 0;
    let point = anchor;
    while (origins.has(`${point.x},${point.y}`)) {
      i++;
      point = { x: anchor.x + inset * i, y: anchor.y + inset * i };
    }
    return place(point);
  });
}
