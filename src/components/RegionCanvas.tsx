import { useEffect, useRef, useState } from "react";
import Konva from "konva";
import { Group, Rect, Text, Transformer } from "react-konva";
import {
  makeNode,
  regionSchema,
  uid,
  type PromptRegion,
} from "../../shared/model";
import {
  decompose,
  inverse,
  point,
  screenToWorld,
  worldMatrix,
  type Point,
  type Box,
} from "../../shared/scene/geometry";
import {
  cropFromLocal,
  intersectCrop,
  regionGeometry,
  regionVisible,
} from "../../shared/scene/regions";
import { useStore } from "../core/store";

function RegionShape({ region }: { region: PromptRegion }) {
  const p = useStore((s) => s.project),
    selected = useStore((s) => s.selection.includes(region.id));
  const tool = useStore((s) => s.tool),
    ref = useRef<Konva.Rect>(null),
    tr = useRef<Konva.Transformer>(null);
  const g = regionGeometry(p, region);
  useEffect(() => {
    if (tr.current && ref.current) tr.current.nodes([ref.current]);
  }, [selected, g?.local.width, g?.local.height]);
  if (!g || !regionVisible(p, region, false, false)) return null;
  const editable = regionVisible(p, region, true);
  const commit = () => {
    const rect = ref.current!;
    try {
      const crop = cropFromLocal(g.owner, {
        x: rect.x(),
        y: rect.y(),
        width: rect.width() * rect.scaleX(),
        height: rect.height() * rect.scaleY(),
      });
      rect.scale({ x: 1, y: 1 });
      if (
        !useStore.getState().command({
          kind: "region-update",
          updates: [{ id: region.id, patch: { crop } }],
        })
      )
        rect.setAttrs(g.local);
    } catch (e) {
      rect.setAttrs({ ...g.local, scaleX: 1, scaleY: 1 });
      useStore.getState().notify(String(e));
    }
  };
  const choose = (e: Konva.KonvaEventObject<PointerEvent>) => {
    e.cancelBubble = true;
    if (!editable) return;
    const s = useStore.getState();
    s.select(
      e.evt.ctrlKey || e.evt.shiftKey
        ? s.selection.includes(region.id)
          ? s.selection.filter((id) => id !== region.id)
          : [...s.selection, region.id]
        : [region.id],
    );
  };
  const transform = decompose(worldMatrix(p, g.owner));
  const color = selected
    ? "#e8cf95"
    : region.label === "text"
      ? "#aac3ed"
      : "#81b8ac";
  return (
    <Group
      {...transform}
      id={"region-view-" + region.id}
      name="auxiliary"
      regionId={region.id}
    >
      <Rect
        ref={ref}
        {...g.local}
        fill={selected ? "#dfcda016" : "#80b8ac07"}
        stroke={color}
        strokeWidth={selected ? 1.5 : 1}
        strokeScaleEnabled={false}
        dash={selected ? undefined : [5, 4]}
        draggable={editable && tool === "select"}
        listening={tool === "select"}
        onPointerDown={choose}
        onDragStart={(e) => {
          e.cancelBubble = true;
        }}
        onDragMove={(e) => {
          e.cancelBubble = true;
        }}
        onDragEnd={(e) => {
          e.cancelBubble = true;
          commit();
        }}
        onTransformEnd={(e) => {
          e.cancelBubble = true;
          commit();
        }}
        onDblClick={(e) => {
          e.cancelBubble = true;
          window.dispatchEvent(
            new CustomEvent("prompt:guide", { detail: region.id }),
          );
        }}
      />
      <Text
        text={region.name}
        x={g.local.x + 4}
        y={g.local.y + 4}
        width={Math.max(20, g.local.width - 8)}
        fontSize={Math.min(
          14,
          12 / p.workspace.viewport.zoom / Math.max(transform.scaleX, 0.05),
        )}
        fill={color}
        listening={false}
        ellipsis
        wrap="none"
      />
      {selected && editable && tool === "select" && (
        <Transformer
          ref={tr}
          rotateEnabled={false}
          flipEnabled={false}
          keepRatio={false}
          ignoreStroke
          anchorSize={7}
          borderStroke={color}
          anchorStroke={color}
          anchorFill="#282c2d"
          onPointerDown={(e) => {
            e.cancelBubble = true;
          }}
          boundBoxFunc={(old, next) =>
            Math.abs(next.width) < 4 || Math.abs(next.height) < 4 ? old : next
          }
        />
      )}
    </Group>
  );
}
export function RegionShapes() {
  const regions = useStore((s) => s.project.regions),
    shown = useStore((s) => s.regionView);
  return shown ? (
    <>
      {regions.map((r) => (
        <RegionShape key={r.id} region={r} />
      ))}
    </>
  ) : null;
}
export function RegionDrawing() {
  const p = useStore((s) => s.project),
    tool = useStore((s) => s.tool),
    selection = useStore((s) => s.selection);
  const [box, setBox] = useState<Box | null>(null),
    start = useRef<Point | null>(null),
    sourceStart = useRef<Point | null>(null);
  const parent = p.regions.find((r) => selection.includes(r.id));
  const owner = p.nodes.find(
    (n) =>
      n.id === (parent?.ownerNodeId ?? selection[0]) &&
      ["image", "fragment"].includes(n.kind),
  );
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        useStore.setState({ tool: "select" });
        setBox(null);
        start.current = null;
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  const creative = tool === "create";
  if (!creative && (tool !== "region" || !owner)) return null;
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const host = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - host.left, y: e.clientY - host.top };
  };
  const local = (q: Point) =>
    point(
      inverse(worldMatrix(p, owner!)),
      screenToWorld(q, p.workspace.viewport),
    );
  return (
    <div
      className="region-drawing"
      data-testid="region-drawing"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const q = at(e),
          a = creative ? screenToWorld(q, p.workspace.viewport) : local(q);
        if (
          !creative &&
          owner &&
          (a.x < 0 || a.y < 0 || a.x > owner.width || a.y > owner.height)
        ) {
          useStore.getState().notify("请在选中的图片内划出区域");
          return;
        }
        start.current = q;
        sourceStart.current = a;
        e.currentTarget.setPointerCapture(e.pointerId);
        setBox({ x: q.x, y: q.y, width: 0, height: 0 });
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const q = at(e),
          a = start.current;
        setBox({
          x: Math.min(q.x, a.x),
          y: Math.min(q.y, a.y),
          width: Math.abs(q.x - a.x),
          height: Math.abs(q.y - a.y),
        });
      }}
      onPointerUp={(e) => {
        const a = sourceStart.current,
          b = creative
            ? screenToWorld(at(e), p.workspace.viewport)
            : local(at(e));
        start.current = null;
        sourceStart.current = null;
        setBox(null);
        if (!a || Math.hypot(b.x - a.x, b.y - a.y) < 4) return;
        if (creative) {
          const node = makeNode({
            kind: "region",
            name: `创作区域 ${p.nodes.filter((n) => n.kind === "region").length + 1}`,
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.max(4, Math.abs(b.x - a.x)),
            height: Math.max(4, Math.abs(b.y - a.y)),
            layoutLabel: "object",
            color: "#8dbbae",
          });
          useStore
            .getState()
            .command({ kind: "add", assets: [], nodes: [node] });
          useStore.getState().select([node.id]);
          useStore.setState({ tool: "select" });
          return;
        }
        try {
          let crop = cropFromLocal(owner!, {
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.abs(b.x - a.x),
            height: Math.abs(b.y - a.y),
          });
          if (parent) {
            const clipped = intersectCrop(crop, parent.crop);
            if (!clipped) throw Error("子区域需在当前区域内");
            crop = clipped;
          }
          const r = regionSchema.parse({
            id: uid(),
            ownerNodeId: owner!.id,
            parentRegionId: parent?.id ?? null,
            name: `区域 ${p.regions.filter((r) => r.ownerNodeId === owner!.id).length + 1}`,
            crop,
          });
          useStore.getState().command({ kind: "region-add", regions: [r] });
          useStore.setState({ tool: "select", regionView: true });
        } catch (e) {
          useStore.getState().notify(String(e));
        }
      }}
    >
      <div className="region-draw-hint">
        {creative
          ? "在画布拖出创作范围"
          : `在${parent ? "当前区域" : "图片"}内拖出人物 / 物件范围`}{" "}
        <kbd>Esc 取消</kbd>
      </div>
      {box && (
        <div
          className="region-draft-box"
          style={{
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
          }}
        />
      )}
    </div>
  );
}
