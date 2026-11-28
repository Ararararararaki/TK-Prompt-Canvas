import type { Project, SceneNode, Viewport } from "../model";
export type Point = { x: number; y: number };
export type Matrix = [number, number, number, number, number, number];
export type Box = { x: number; y: number; width: number; height: number };
export const identity: Matrix = [1, 0, 0, 1, 0, 0];
export const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
export const point = (m: Matrix, p: Point): Point => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
});
export function inverse(m: Matrix): Matrix {
  const d = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(d) < 1e-12) throw Error("无效变换");
  return [
    m[3] / d,
    -m[1] / d,
    -m[2] / d,
    m[0] / d,
    (m[2] * m[5] - m[3] * m[4]) / d,
    (m[1] * m[4] - m[0] * m[5]) / d,
  ];
}
export function localMatrix(n: SceneNode): Matrix {
  const a = (n.rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return multiply(
    [c, s, -s, c, n.x, n.y],
    multiply([1, n.skewY, n.skewX, 1, 0, 0], [n.scaleX, 0, 0, n.scaleY, 0, 0]),
  );
}
export function decompose(m: Matrix) {
  const [a, b, c, d, x, y] = m,
    det = a * d - b * c,
    sx = Math.hypot(a, b);
  return {
    x,
    y,
    rotation: (Math.atan2(b, a) * 180) / Math.PI,
    scaleX: sx,
    scaleY: det / sx,
    skewX: (a * c + b * d) / det,
    skewY: 0,
  };
}
export function worldMatrix(p: Pick<Project, "nodes">, n: SceneNode): Matrix {
  return n.parentId
    ? multiply(
        worldMatrix(
          p,
          p.nodes.find((v) => v.id === n.parentId)!,
        ),
        localMatrix(n),
      )
    : localMatrix(n);
}
export function bounds(n: SceneNode, m: Matrix = localMatrix(n)): Box {
  const pts = [
    { x: 0, y: 0 },
    { x: n.width, y: 0 },
    { x: 0, y: n.height },
    { x: n.width, y: n.height },
  ].map((v) => point(m, v));
  const xs = pts.map((v) => v.x),
    ys = pts.map((v) => v.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}
export function union(boxes: Box[]): Box {
  if (!boxes.length) return { x: 0, y: 0, width: 1, height: 1 };
  const x = Math.min(...boxes.map((v) => v.x)),
    y = Math.min(...boxes.map((v) => v.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((v) => v.x + v.width)) - x,
    height: Math.max(...boxes.map((v) => v.y + v.height)) - y,
  };
}
export const screenToWorld = (p: Point, v: Viewport): Point => ({
  x: (p.x - v.x) / v.zoom,
  y: (p.y - v.y) / v.zoom,
});
export const worldToScreen = (p: Point, v: Viewport): Point => ({
  x: p.x * v.zoom + v.x,
  y: p.y * v.zoom + v.y,
});
export function zoomAt(v: Viewport, at: Point, zoom: number): Viewport {
  zoom = Math.max(0.02, Math.min(8, zoom));
  const w = screenToWorld(at, v);
  return { zoom, x: at.x - w.x * zoom, y: at.y - w.y * zoom };
}
export function hitBox(a: Box, b: Box, contains: boolean) {
  return contains
    ? a.x <= b.x &&
        a.y <= b.y &&
        a.x + a.width >= b.x + b.width &&
        a.y + a.height >= b.y + b.height
    : a.x <= b.x + b.width &&
        a.x + a.width >= b.x &&
        a.y <= b.y + b.height &&
        a.y + a.height >= b.y;
}
export function descendants(
  p: Pick<Project, "nodes">,
  ids: string[],
): string[] {
  const all = new Set(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of p.nodes)
      if (n.parentId && all.has(n.parentId) && !all.has(n.id)) {
        all.add(n.id);
        changed = true;
      }
  }
  return [...all];
}
export function roots(p: Project, ids: string[]) {
  return ids.filter((id) => {
    let n = p.nodes.find((v) => v.id === id);
    while (n?.parentId) {
      if (ids.includes(n.parentId)) return false;
      n = p.nodes.find((v) => v.id === n!.parentId);
    }
    return !!n;
  });
}
export function selectable(p: Project, n: SceneNode) {
  let cur: SceneNode | undefined = n;
  while (cur) {
    if (!cur.visible || cur.locked) return false;
    cur = p.nodes.find((v) => v.id === cur!.parentId);
  }
  return true;
}
export function fitBox(box: Box, width: number, height: number): Viewport {
  const zoom = Math.max(
    0.02,
    Math.min(2, (width - 120) / box.width, (height - 100) / box.height),
  );
  return {
    zoom,
    x: (width - box.width * zoom) / 2 - box.x * zoom,
    y: (height - box.height * zoom) / 2 - box.y * zoom,
  };
}

/** Rebase a group after editing its children without moving any visible content.
 * Saved split parents share that coordinate system and must follow the rebase. */
export function refreshGroupBounds(p: Project) {
  const children = new Map<string, SceneNode[]>();
  for (const n of p.nodes)
    if (n.parentId) {
      const list = children.get(n.parentId) ?? [];
      list.push(n);
      children.set(n.parentId, list);
    }
  const visited = new Set<string>();
  function visit(group: SceneNode) {
    if (visited.has(group.id)) return;
    visited.add(group.id);
    const list = children.get(group.id) ?? [];
    for (const child of list) if (child.kind === "group") visit(child);
    if (!list.length) return;
    const box = union(list.map((n) => bounds(n)));
    const dx = Math.abs(box.x) < 1e-9 ? 0 : box.x,
      dy = Math.abs(box.y) < 1e-9 ? 0 : box.y;
    const origin = point(localMatrix(group), { x: dx, y: dy });
    group.x = origin.x;
    group.y = origin.y;
    group.width = Math.max(1e-6, box.width);
    group.height = Math.max(1e-6, box.height);
    for (const child of list) {
      child.x -= dx;
      child.y -= dy;
    }
    for (const split of p.splits)
      if (split.parent.parentId === group.id) {
        split.parent.x -= dx;
        split.parent.y -= dy;
      }
  }
  for (const n of p.nodes) if (n.kind === "group") visit(n);
}

export function fitNodeToCanvas(
  p: Project,
  n: SceneNode,
  mode: "fit" | "fill",
) {
  const ratio = (mode === "fit" ? Math.min : Math.max)(
    p.canvas.width / n.width,
    p.canvas.height / n.height,
  );
  const target: Matrix = [
    ratio,
    0,
    0,
    ratio,
    (p.canvas.width - n.width * ratio) / 2,
    (p.canvas.height - n.height * ratio) / 2,
  ];
  const parent = p.nodes.find((v) => v.id === n.parentId);
  return decompose(
    parent ? multiply(inverse(worldMatrix(p, parent)), target) : target,
  );
}
