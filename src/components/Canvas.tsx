import { placeCard, useLayoutTools } from "./Fusion";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import Konva from "konva";
import {
  Stage,
  Layer,
  Group,
  Rect,
  Image as KImage,
  Text,
  Transformer,
  Line,
  Shape,
} from "react-konva";
import {
  MousePointer2,
  Hand,
  Plus,
  Minus,
  Scan,
  Focus,
  ScanLine,
  Maximize2,
} from "lucide-react";
import { RegionDrawing, RegionShapes } from "./RegionCanvas";
import { promptTarget } from "../../shared/scene/regions";
import TargetPopover from "./TargetPopover";
import CanvasResize from "./CanvasResize";
import type { Project, SceneNode } from "../../shared/model";
import { useStore } from "../core/store";
import { importDroppedImages } from "../core/image-drop";
import {
  canvasApi,
  addImported,
  navigate,
  placeObject,
  placeCharacter,
  readDraggedAssetIds,
} from "../core/actions";
import {
  bounds,
  union,
  worldMatrix,
  screenToWorld,
  zoomAt,
  fitBox,
  hitBox,
  selectable,
  roots,
  descendants,
  point,
  inverse,
  identity,
  type Point,
  type Box,
} from "../../shared/scene/geometry";
import {
  snapTranslation,
  visibleGridStep,
  type SnapGuide,
} from "../core/snapping";

function WorldGrid({
  width,
  height,
  project,
}: {
  width: number;
  height: number;
  project: Project;
}) {
  const { viewport: v, gridSize, theme } = project.workspace,
    step = visibleGridStep(gridSize, v.zoom);
  return (
    <>
      {[false, true].map((major) => (
        <Shape
          key={String(major)}
          listening={false}
          stroke={
            theme === "dark"
              ? major
                ? "#9299a03c"
                : "#9299a020"
              : major
                ? "#59636e36"
                : "#59636e1a"
          }
          strokeWidth={1}
          sceneFunc={(ctx, shape) => {
            ctx.beginPath();
            for (
              let i = Math.ceil(-v.x / v.zoom / step);
              i * step * v.zoom + v.x <= width;
              i++
            ) {
              if ((i % 4 === 0) !== major) continue;
              const x = Math.round(i * step * v.zoom + v.x) + 0.5;
              ctx.moveTo(x, 0);
              ctx.lineTo(x, height);
            }
            for (
              let i = Math.ceil(-v.y / v.zoom / step);
              i * step * v.zoom + v.y <= height;
              i++
            ) {
              if ((i % 4 === 0) !== major) continue;
              const y = Math.round(i * step * v.zoom + v.y) + 0.5;
              ctx.moveTo(0, y);
              ctx.lineTo(width, y);
            }
            ctx.strokeShape(shape);
          }}
        />
      ))}
    </>
  );
}

const urlFor = (id: string, full = false) =>
  `tkasset://image/${id}${full ? "?full=1" : ""}`;
const imageCache = new Map<string, Promise<HTMLImageElement>>();
function imageFor(url: string): Promise<HTMLImageElement> {
  const old = imageCache.get(url);
  if (old) return old;
  const pending = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => {
      imageCache.delete(url);
      reject(Error("原图不可用"));
    };
    img.src = url;
  });
  imageCache.set(url, pending);
  if (imageCache.size > 64) imageCache.delete(imageCache.keys().next().value!);
  return pending;
}
function useImage(id: string | null) {
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    let active = true;
    if (!id) {
      setImage(undefined);
      return;
    }
    imageFor(urlFor(id))
      .then((v) => {
        if (active) setImage(v);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id]);
  return image;
}

const SceneObject = memo(function SceneObject({
  node,
  children,
  selected,
  related,
  zoom,
}: {
  node: SceneNode;
  children?: React.ReactNode;
  selected: boolean;
  related: boolean;
  zoom: number;
}) {
  const ref = useRef<Konva.Group>(null),
    motion = useStore((s) => s.project.workspace.motion);
  useEffect(() => {
    if (
      node.kind !== "fragment" ||
      motion === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !ref.current
    )
      return;
    const target = ref.current;
    target.opacity(0);
    const tween = new Konva.Tween({
      node: target,
      opacity: node.opacity,
      duration: motion === "expressive" ? 0.3 : 0.16,
      easing: Konva.Easings.EaseOut,
    });
    tween.play();
    return () => {
      tween.destroy();
      target.opacity(node.opacity);
    };
  }, [node.id]);
  const image = useImage(node.sourceAssetId),
    crop = image
      ? {
          x: node.crop[0] * image.naturalWidth,
          y: node.crop[1] * image.naturalHeight,
          width: node.crop[2] * image.naturalWidth,
          height: node.crop[3] * image.naturalHeight,
        }
      : undefined;
  return (
    <Group
      ref={ref}
      id={node.id}
      sceneId={node.id}
      x={node.x}
      y={node.y}
      width={node.width}
      height={node.height}
      scaleX={node.scaleX}
      scaleY={node.scaleY}
      rotation={node.rotation}
      skewX={node.skewX}
      skewY={node.skewY}
      visible={node.visible}
      opacity={node.opacity}
      globalCompositeOperation={node.blend}
      listening={!node.locked}
    >
      {node.kind === "group" ? (
        children
      ) : node.kind === "image" || node.kind === "fragment" ? (
        image ? (
          <KImage
            image={image}
            width={node.width}
            height={node.height}
            crop={crop}
            assetId={node.sourceAssetId}
            sourceCrop={node.crop}
          />
        ) : (
          <>
            <Rect
              width={node.width}
              height={node.height}
              fill="#34383e"
              stroke="#8f7568"
              strokeWidth={1}
            />
            <Text
              text={"素材离线\n" + node.name}
              width={node.width}
              height={node.height}
              align="center"
              verticalAlign="middle"
              fill="#d6c1b6"
              fontSize={16}
            />
          </>
        )
      ) : (
        <>
          <Rect
            width={node.width}
            height={node.height}
            fill={node.kind === "region" ? node.color : "#ede5d8"}
            opacity={node.kind === "region" ? 0.12 : 1}
            cornerRadius={node.kind === "prompt" ? 8 : 0}
            stroke={node.color}
          />
          <Text
            text={node.text || node.name}
            x={16}
            y={16}
            width={Math.max(10, node.width - 32)}
            height={Math.max(10, node.height - 32)}
            fontFamily="Segoe UI, Microsoft YaHei UI"
            fontSize={16}
            fill={node.kind === "region" ? node.color : "#3a3731"}
            lineHeight={1.5}
            listening={false}
          />
        </>
      )}
      {(selected || related) && (
        <Rect
          name="auxiliary"
          width={node.width}
          height={node.height}
          stroke={selected ? "#dac9a5" : "#8dbbae"}
          strokeWidth={1.25 / zoom / Math.max(node.scaleX, node.scaleY)}
          dash={related && !selected ? [6 / zoom, 4 / zoom] : undefined}
          listening={false}
        />
      )}
    </Group>
  );
});
type Drag =
  | {
      type: "move";
      start: Point;
      nodes: { id: string; x: number; y: number; parent: string | null }[];
      box: Box;
      moved: boolean;
    }
  | { type: "pan"; start: Point; x: number; y: number; pointerId?: number }
  | {
      type: "marquee";
      start: Point;
      current: Point;
      initial: string[];
      append: boolean;
    };

function isScenePanSurface(event: ReactMouseEvent<HTMLDivElement>) {
  const target = event.target as Element;
  return (
    event.currentTarget.contains(target) &&
    !!target.closest(".konvajs-content,.region-drawing,.output-resize-handle")
  );
}

function preventSceneMiddleClick(event: ReactMouseEvent<HTMLDivElement>) {
  if (event.button === 1 && isScenePanSurface(event)) event.preventDefault();
}

export default function Canvas() {
  const tools = useLayoutTools();
  const [previewCanvas, setPreviewCanvas] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const host = useRef<HTMLDivElement>(null),
    stage = useRef<Konva.Stage>(null),
    world = useRef<Konva.Group>(null),
    tr = useRef<Konva.Transformer>(null),
    drag = useRef<Drag | null>(null),
    space = useRef(false);
  const [size, setSize] = useState({ width: 800, height: 650 }),
    [marquee, setMarquee] = useState<Box | null>(null),
    [guides, setGuides] = useState<{ x?: SnapGuide; y?: SnapGuide }>({});
  const p = useStore((s) => s.project),
    selection = useStore((s) => s.selection),
    editing = useStore((s) => s.editing),
    tool = useStore((s) => s.tool),
    ready = useStore((s) => s.ready);
  const v = p.workspace.viewport;
  useLayoutEffect(() => {
    const el = host.current!;
    const observer = new ResizeObserver(() =>
      setSize({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const fit = useCallback(
    (mode: string) => {
      const s = useStore.getState(),
        p = s.project,
        selected = (
          mode === "selection"
            ? (s.selection
                .map((id) => promptTarget(p, id))
                .filter(Boolean) as SceneNode[])
            : p.nodes
        ).filter(
          (n) =>
            (mode === "selection" ? s.selection.includes(n.id) : !n.parentId) &&
            n.visible,
        ),
        box =
          mode === "fit"
            ? { x: 0, y: 0, width: p.canvas.width, height: p.canvas.height }
            : union(selected.map((n) => bounds(n, worldMatrix(p, n))));
      if (mode === "actual")
        s.viewport(
          zoomAt(
            p.workspace.viewport,
            { x: size.width / 2, y: size.height / 2 },
            1,
          ),
        );
      else if (mode === "in" || mode === "out")
        s.viewport(
          zoomAt(
            p.workspace.viewport,
            { x: size.width / 2, y: size.height / 2 },
            p.workspace.viewport.zoom * (mode === "in" ? 1.2 : 1 / 1.2),
          ),
        );
      else s.viewport(fitBox(box, size.width, size.height));
    },
    [size],
  );
  useEffect(() => {
    const h = (e: Event) => fit((e as CustomEvent).detail);
    window.addEventListener("canvas:navigate", h);
    return () => window.removeEventListener("canvas:navigate", h);
  }, [fit]);
  useEffect(() => {
    if (ready && !p.nodes.length) fit("fit");
  }, [ready]);
  useLayoutEffect(() => {
    if (!tr.current || !stage.current) return;
    const nodes = roots(p, selection)
      .map((id) => stage.current!.findOne("#" + id))
      .filter(Boolean) as Konva.Node[];
    tr.current.nodes(nodes);
    tr.current.getLayer()?.batchDraw();
  }, [selection, p.nodes, v.zoom, editing]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable]",
        )
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        space.current = true;
        host.current?.classList.add("panning");
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        space.current = false;
        host.current?.classList.remove("panning");
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);
  const renderNodes = (parent: string | null): React.ReactNode =>
    p.nodes
      .filter((n) => n.parentId === parent)
      .map((node) => (
        <SceneObject
          key={node.id}
          node={node}
          zoom={v.zoom}
          selected={selection.includes(node.id)}
          related={
            !!selection.length &&
            !selection.includes(node.id) &&
            p.nodes.some(
              (n) =>
                selection.includes(n.id) &&
                ((n.entityId && n.entityId === node.entityId) ||
                  (n.sourceAssetId && n.sourceAssetId === node.sourceAssetId)),
            )
          }
        >
          {node.kind === "group" ? renderNodes(node.id) : undefined}
        </SceneObject>
      ));
  const targetNode = (target: Konva.Node) => {
    let cur: Konva.Node | null = target;
    while (cur && !cur.getAttr("sceneId")) cur = cur.getParent();
    if (!cur) return;
    let n = p.nodes.find((n) => n.id === cur!.getAttr("sceneId"));
    while (n?.parentId && n.parentId !== editing)
      n = p.nodes.find((v) => v.id === n!.parentId);
    return n;
  };
  function pointerDown(e: Konva.KonvaEventObject<PointerEvent>) {
    if (e.evt.button !== 0 || e.target.findAncestor("Transformer")) return;
    const at = stage.current?.getPointerPosition();
    if (!at) return;
    (e.evt.target as HTMLElement).setPointerCapture?.(e.evt.pointerId);
    if (space.current || tool === "hand") {
      e.evt.preventDefault();
      drag.current = { type: "pan", start: at, x: v.x, y: v.y };
      return;
    }
    const hit = targetNode(e.target),
      s = useStore.getState();
    if (hit && selectable(p, hit)) {
      let ids = s.selection;
      if (e.evt.altKey) {
        s.select(ids.filter((id) => id !== hit.id));
        return;
      }
      if (e.evt.shiftKey || e.evt.ctrlKey) {
        s.select(
          ids.includes(hit.id)
            ? ids.filter((id) => id !== hit.id)
            : [...ids, hit.id],
        );
        return;
      }
      if (!ids.includes(hit.id)) {
        ids = [hit.id];
        s.select(ids);
      }
      ids = roots(p, ids);
      const nodes = ids
        .map((id) => p.nodes.find((n) => n.id === id)!)
        .filter(Boolean);
      drag.current = {
        type: "move",
        start: at,
        nodes: nodes.map((n) => ({
          id: n.id,
          x: n.x,
          y: n.y,
          parent: n.parentId,
        })),
        box: union(nodes.map((n) => bounds(n, worldMatrix(p, n)))),
        moved: false,
      };
    } else {
      drag.current = {
        type: "marquee",
        start: at,
        current: at,
        initial: s.selection,
        append: e.evt.shiftKey || e.evt.ctrlKey,
      };
      if (!e.evt.shiftKey && !e.evt.ctrlKey) s.select([]);
    }
  }
  function panTo(g: Extract<Drag, { type: "pan" }>, at: Point) {
    useStore.getState().viewport({
      ...v,
      x: g.x + at.x - g.start.x,
      y: g.y + at.y - g.start.y,
    });
  }
  function finishMiddlePan(event: ReactPointerEvent<HTMLDivElement>) {
    const g = drag.current;
    if (g?.type !== "pan" || g.pointerId !== event.pointerId) return;
    event.stopPropagation();
    drag.current = null;
  }
  function pointerMove(e: Konva.KonvaEventObject<PointerEvent>) {
    const g = drag.current,
      at = stage.current?.getPointerPosition();
    if (!g || !at) return;
    if (g.type === "pan") {
      panTo(g, at);
      return;
    }
    if (g.type === "marquee") {
      g.current = at;
      setMarquee({
        x: Math.min(at.x, g.start.x),
        y: Math.min(at.y, g.start.y),
        width: Math.abs(at.x - g.start.x),
        height: Math.abs(at.y - g.start.y),
      });
      return;
    }
    let dx = (at.x - g.start.x) / v.zoom,
      dy = (at.y - g.start.y) / v.zoom;
    g.moved ||= Math.hypot(at.x - g.start.x, at.y - g.start.y) > 2;
    let nextGuides: { x?: SnapGuide; y?: SnapGuide } = {};
    if ((p.workspace.snap || p.workspace.gridSnap) && !e.evt.altKey) {
      const excluded = new Set(
          descendants(
            p,
            g.nodes.map((n) => n.id),
          ),
        ),
        other = p.workspace.snap
          ? p.nodes
              .filter(
                (n) =>
                  !excluded.has(n.id) && n.visible && n.parentId === editing,
              )
              .map((n) => bounds(n, worldMatrix(p, n)))
          : [];
      if (p.workspace.snap)
        other.push({
          x: 0,
          y: 0,
          width: p.canvas.width,
          height: p.canvas.height,
        });
      const result = snapTranslation(
        g.box,
        { x: dx, y: dy },
        {
          zoom: v.zoom,
          gridSize: p.workspace.gridSize,
          grid: p.workspace.gridSnap,
          objects: other,
        },
      );
      dx = result.delta.x;
      dy = result.delta.y;
      nextGuides = { x: result.x, y: result.y };
    }
    for (const n of g.nodes) {
      const parent = p.nodes.find((v) => v.id === n.parent),
        m = parent ? inverse(worldMatrix(p, parent)) : identity,
        a = point(m, { x: dx, y: dy }),
        b = point(m, { x: 0, y: 0 });
      stage
        .current!.findOne("#" + n.id)
        ?.position({ x: n.x + a.x - b.x, y: n.y + a.y - b.y });
    }
    syncRegionViews();
    setGuides(nextGuides);
    tr.current?.forceUpdate();
    stage.current?.batchDraw();
  }
  function syncRegionViews() {
    if (!stage.current || !world.current) return;
    for (const r of p.regions) {
      const owner = stage.current.findOne("#" + r.ownerNodeId);
      const view = stage.current.findOne("#region-view-" + r.id);
      if (owner && view) {
        const transform = world.current
          .getAbsoluteTransform()
          .copy()
          .invert()
          .multiply(owner.getAbsoluteTransform())
          .decompose();
        view.setAttrs(transform);
      }
    }
  }
  function pointerUp() {
    const g = drag.current;
    drag.current = null;
    setMarquee(null);
    setGuides({});
    if (!g) return;
    if (g.type === "move" && g.moved) {
      useStore.getState().command({
        kind: "update",
        updates: g.nodes.map((n) => {
          const view = stage.current!.findOne("#" + n.id)!;
          return { id: n.id, patch: { x: view.x(), y: view.y() } };
        }),
      });
    }
    if (g.type === "marquee") {
      const a = screenToWorld(g.start, v),
        b = screenToWorld(g.current, v),
        box = {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          width: Math.abs(a.x - b.x),
          height: Math.abs(a.y - b.y),
        };
      const ids = p.nodes
        .filter(
          (n) =>
            n.parentId === editing &&
            selectable(p, n) &&
            hitBox(box, bounds(n, worldMatrix(p, n)), g.current.x >= g.start.x),
        )
        .map((n) => n.id);
      useStore.getState().select(g.append ? [...g.initial, ...ids] : ids);
    }
  }
  const transformEnd = () => {
    const nodes = tr.current?.nodes() ?? [];
    useStore.getState().command({
      kind: "update",
      updates: nodes.map((n) => ({
        id: n.id(),
        patch: {
          x: n.x(),
          y: n.y(),
          rotation: n.rotation(),
          scaleX: n.scaleX(),
          scaleY: n.scaleY(),
          skewX: n.skewX(),
          skewY: n.skewY(),
        },
      })),
    });
  };
  useEffect(() => {
    canvasApi.copySelection = () => {
      if (!world.current || !selection.length) return;
      const box = union(
          p.nodes
            .filter((n) => selection.includes(n.id))
            .map((n) => bounds(n, worldMatrix(p, n))),
        ),
        ratio = Math.min(1, 4096 / Math.max(box.width, box.height)),
        div = document.createElement("div"),
        out = new Konva.Stage({
          container: div,
          width: Math.ceil(box.width * ratio),
          height: Math.ceil(box.height * ratio),
        }),
        layer = new Konva.Layer();
      out.add(layer);
      const clone = world.current.clone({
        x: -box.x * ratio,
        y: -box.y * ratio,
        scaleX: ratio,
        scaleY: ratio,
      });
      layer.add(clone);
      try {
        const keep = new Set(descendants(p, selection));
        for (const id of selection) {
          let n = p.nodes.find((n) => n.id === id);
          while (n?.parentId) {
            keep.add(n.parentId);
            n = p.nodes.find((v) => v.id === n!.parentId);
          }
        }
        clone.find(".auxiliary").forEach((n) => n.destroy());
        for (const node of p.nodes)
          clone.findOne("#" + node.id)?.opacity(node.opacity);
        clone.find("Group").forEach((n) => {
          if (n.getAttr("sceneId") && !keep.has(n.getAttr("sceneId")))
            n.destroy();
        });
        return out.toDataURL({ pixelRatio: 1 });
      } finally {
        out.destroy();
        div.remove();
      }
    };
    canvasApi.exportOutput = async () => {
      if (p.canvas.width * p.canvas.height > 64 * 1024 * 1024)
        throw Error("PNG 导出上限为 6400 万像素");
      const div = document.createElement("div"),
        out = new Konva.Stage({
          container: div,
          width: p.canvas.width,
          height: p.canvas.height,
        }),
        layer = new Konva.Layer();
      out.add(layer);
      layer.add(
        new Konva.Rect({
          width: p.canvas.width,
          height: p.canvas.height,
          fill: p.canvas.background,
        }),
      );
      const group = world.current!.clone({ x: 0, y: 0, scaleX: 1, scaleY: 1 });
      layer.add(group);
      try {
        group.find(".auxiliary").forEach((n) => n.destroy());
        for (const node of p.nodes) {
          const clone = group.findOne("#" + node.id);
          clone?.opacity(node.opacity);
          if (!node.participates) clone?.destroy();
        }
        const imageNodes = group.find("Image") as Konva.Image[];
        const full = new Map<string, HTMLImageElement>();
        for (const n of imageNodes) {
          const id = n.getAttr("assetId");
          if (id && !full.has(id))
            full.set(id, await imageFor(urlFor(id, true)));
          if (id) {
            const image = full.get(id)!,
              crop = n.getAttr("sourceCrop") as number[];
            n.image(image);
            n.crop({
              x: crop[0] * image.naturalWidth,
              y: crop[1] * image.naturalHeight,
              width: crop[2] * image.naturalWidth,
              height: crop[3] * image.naturalHeight,
            });
          }
        }
        return out.toDataURL({ pixelRatio: 1 });
      } finally {
        out.destroy();
        div.remove();
        for (const key of imageCache.keys())
          if (key.endsWith("?full=1")) imageCache.delete(key);
      }
    };
    return () => {
      delete canvasApi.copySelection;
      delete canvasApi.exportOutput;
    };
  }, [p, selection, v]);
  return (
    <div
      className={`canvas-host ${tool === "hand" ? "hand-tool" : ""}`}
      ref={host}
      data-testid="canvas"
      onContextMenu={(e) => e.preventDefault()}
      onMouseDownCapture={preventSceneMiddleClick}
      onAuxClickCapture={preventSceneMiddleClick}
      onPointerDownCapture={(event) => {
        if (event.button !== 1 || !isScenePanSurface(event)) return;
        event.preventDefault();
        event.stopPropagation();
        if (drag.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          type: "pan",
          start: { x: event.clientX, y: event.clientY },
          x: v.x,
          y: v.y,
          pointerId: event.pointerId,
        };
      }}
      onPointerMoveCapture={(event) => {
        const g = drag.current;
        if (g?.type !== "pan" || g.pointerId !== event.pointerId) return;
        event.stopPropagation();
        panTo(g, { x: event.clientX, y: event.clientY });
      }}
      onPointerUpCapture={finishMiddlePan}
      onPointerCancelCapture={finishMiddlePan}
      onLostPointerCapture={finishMiddlePan}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const rect = host.current!.getBoundingClientRect(),
          at = screenToWorld(
            { x: e.clientX - rect.left, y: e.clientY - rect.top },
            v,
          );
        const card = e.dataTransfer.getData("application/x-tk-material");
        if (card) {
          try {
            placeCard(JSON.parse(card), at);
          } catch {
            useStore.getState().notify("无法读取卡片");
          }
          return;
        }
        const objectKey = e.dataTransfer.getData("application/x-tk-object");
        const characterKey = e.dataTransfer.getData(
          "application/x-tk-character",
        );
        if (characterKey) {
          void placeCharacter(characterKey, at);
          return;
        }
        if (objectKey) {
          void placeObject(objectKey, at);
          return;
        }
        const draggedIds = readDraggedAssetIds(e.dataTransfer);
        if (draggedIds.length) {
          const assets = draggedIds
            .map((id) => p.assets.find((a) => a.id === id))
            .filter((a): a is NonNullable<typeof a> => !!a);
          if (assets.length) addImported({ assets, errors: [] }, at);
        } else {
          void importDroppedImages(e.dataTransfer, at);
        }
      }}
    >
      <div className="workspace-label">
        参考工作区 <span>/</span> {editing ? "组内编辑" : "无限画布"}
      </div>
      <Stage
        ref={stage}
        width={size.width}
        height={size.height}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={() => {
          const g = drag.current;
          if (g?.type === "move")
            for (const n of g.nodes)
              stage.current?.findOne("#" + n.id)?.position(n);
          drag.current = null;
          setMarquee(null);
          setGuides({});
          tr.current?.forceUpdate();
        }}
        onDblClick={(e) => {
          const n = targetNode(e.target);
          if (n?.kind === "group") {
            useStore.setState({ editing: n.id });
            useStore.getState().select([]);
          }
        }}
        onWheel={(e) => {
          e.evt.preventDefault();
          if (e.evt.ctrlKey || e.evt.metaKey)
            useStore
              .getState()
              .viewport(
                zoomAt(
                  v,
                  stage.current!.getPointerPosition()!,
                  v.zoom * Math.exp(-e.evt.deltaY * 0.002),
                ),
              );
          else
            useStore.getState().viewport({
              ...v,
              x: v.x - (e.evt.shiftKey ? e.evt.deltaY : e.evt.deltaX),
              y: v.y - (e.evt.shiftKey ? 0 : e.evt.deltaY),
            });
        }}
      >
        <Layer>
          <Group x={v.x} y={v.y} scaleX={v.zoom} scaleY={v.zoom}>
            <Rect
              width={previewCanvas?.width ?? p.canvas.width}
              height={previewCanvas?.height ?? p.canvas.height}
              fill={p.canvas.background}
              shadowColor="#000"
              shadowBlur={35 / v.zoom}
              shadowOpacity={0.18}
              listening={false}
            />
            {v.y > 68 && (
              <Text
                text={`输出画布   ${previewCanvas?.width ?? p.canvas.width} × ${previewCanvas?.height ?? p.canvas.height}`}
                y={-28 / v.zoom}
                fill={p.workspace.theme === "dark" ? "#9b9da1" : "#73777d"}
                fontSize={11 / v.zoom}
                listening={false}
              />
            )}
            {p.workspace.grid &&
              Array.from({ length: 2 }, (_, i) => (
                <Group key={i} listening={false}>
                  <Line
                    points={[
                      (p.canvas.width * (i + 1)) / 3,
                      0,
                      (p.canvas.width * (i + 1)) / 3,
                      p.canvas.height,
                    ]}
                    stroke="#77777755"
                    strokeWidth={1 / v.zoom}
                  />
                  <Line
                    points={[
                      0,
                      (p.canvas.height * (i + 1)) / 3,
                      p.canvas.width,
                      (p.canvas.height * (i + 1)) / 3,
                    ]}
                    stroke="#77777755"
                    strokeWidth={1 / v.zoom}
                  />
                </Group>
              ))}
          </Group>
          {p.workspace.gridVisible && (
            <WorldGrid width={size.width} height={size.height} project={p} />
          )}
        </Layer>
        <Layer>
          <Group ref={world} x={v.x} y={v.y} scaleX={v.zoom} scaleY={v.zoom}>
            {renderNodes(null)}
            <RegionShapes />
          </Group>
          <Transformer
            ref={tr}
            rotateEnabled
            flipEnabled={false}
            keepRatio
            shiftBehavior="inverted"
            ignoreStroke
            rotationSnaps={Array.from({ length: 25 }, (_, i) => i * 15)}
            anchorSize={7}
            anchorCornerRadius={1}
            borderStroke="#c9b997"
            anchorStroke="#a99874"
            anchorFill="#f1ece2"
            rotateAnchorOffset={26}
            padding={1}
            onTransform={syncRegionViews}
            onTransformEnd={transformEnd}
            boundBoxFunc={(old, next) =>
              next.width < 5 || next.height < 5 ? old : next
            }
          />
        </Layer>
        <Layer listening={false}>
          {marquee && (
            <Rect
              {...marquee}
              fill="#c9b99718"
              stroke="#c9b997"
              strokeWidth={1}
            />
          )}
          <Group x={v.x} y={v.y} scaleX={v.zoom} scaleY={v.zoom}>
            {guides.x && (
              <Line
                points={[
                  guides.x.at,
                  -v.y / v.zoom,
                  guides.x.at,
                  (size.height - v.y) / v.zoom,
                ]}
                stroke={guides.x.kind === "grid" ? "#80b6df" : "#8dbbae"}
                strokeWidth={1 / v.zoom}
                dash={[4 / v.zoom, 4 / v.zoom]}
              />
            )}
            {guides.y && (
              <Line
                points={[
                  -v.x / v.zoom,
                  guides.y.at,
                  (size.width - v.x) / v.zoom,
                  guides.y.at,
                ]}
                stroke={guides.y.kind === "grid" ? "#80b6df" : "#8dbbae"}
                strokeWidth={1 / v.zoom}
                dash={[4 / v.zoom, 4 / v.zoom]}
              />
            )}
          </Group>
          <Group x={v.x} y={v.y} scaleX={v.zoom} scaleY={v.zoom}>
            {tools.boxes}
          </Group>
        </Layer>
      </Stage>
      {tool === "select" && (
        <CanvasResize viewport={v} onPreview={setPreviewCanvas} />
      )}
      <RegionDrawing />
      <TargetPopover width={size.width} height={size.height} />
      {tools.bar}
      <div className="canvas-tools">
        {tools.button}
        <button
          aria-label="选择工具"
          className={tool === "select" ? "active" : ""}
          onClick={() => useStore.setState({ tool: "select" })}
        >
          <MousePointer2 size={17} />
        </button>
        <button
          aria-label="手形工具"
          className={tool === "hand" ? "active" : ""}
          onClick={() => useStore.setState({ tool: "hand" })}
        >
          <Hand size={17} />
        </button>
        <i />
        <button
          aria-label="手工划出局部区域"
          className={tool === "region" ? "active" : ""}
          onClick={() => {
            const selected = promptTarget(p, selection[0] ?? "");
            if (!selected?.sourceAssetId) {
              useStore
                .getState()
                .notify("先选择一张图片或已有局部区域，再拖出范围");
              return;
            }
            useStore.setState({
              tool: tool === "region" ? "select" : "region",
              regionView: true,
            });
          }}
        >
          <ScanLine size={17} />
        </button>
        <i />
        <button
          className={tool === "create" ? "active" : ""}
          aria-label="框选创作区域"
          title="在画布框选位置，创作人物或物件提示词"
          onClick={() =>
            useStore.setState({ tool: tool === "create" ? "select" : "create" })
          }
        >
          <ScanLine size={15} /> 创作
        </button>
        <i />
        <button aria-label="缩小" onClick={() => navigate("out")}>
          <Minus size={16} />
        </button>
        <button
          className="zoom-value"
          aria-label="100% 缩放"
          onClick={() => navigate("actual")}
        >
          {Math.round(v.zoom * 100)}%
        </button>
        <button aria-label="放大" onClick={() => navigate("in")}>
          <Plus size={16} />
        </button>
        <i />
        <button aria-label="适应输出画布" onClick={() => navigate("fit")}>
          <Scan size={17} />
        </button>
        <button
          aria-label="查看全部对象"
          title="查看全部对象"
          disabled={!p.nodes.some((node) => node.visible)}
          onClick={() => navigate("all")}
        >
          <Maximize2 size={17} />
        </button>
        <button
          aria-label="适应选择"
          disabled={!selection.length}
          onClick={() => navigate("selection")}
        >
          <Focus size={17} />
        </button>
      </div>
      {(guides.x || guides.y) && (
        <div className="snap-feedback" data-testid="snap-feedback">
          {guides.x?.kind === "grid" || guides.y?.kind === "grid"
            ? "网格"
            : "对象"}
          吸附{" "}
          <span>
            {guides.x ? `X ${Math.round(guides.x.at * 100) / 100}` : ""}{" "}
            {guides.y ? `Y ${Math.round(guides.y.at * 100) / 100}` : ""}
          </span>
          <kbd>Alt 暂停</kbd>
        </div>
      )}
      {editing && (
        <button
          className="exit-group"
          onClick={() => {
            const parent =
              p.nodes.find((n) => n.id === editing)?.parentId ?? null;
            useStore.setState({ editing: parent });
            useStore.getState().select([editing]);
          }}
        >
          退出分组 <kbd>Esc</kbd>
        </button>
      )}
    </div>
  );
}
