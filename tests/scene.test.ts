import { describe, it, expect } from "vitest";
import { emptyProject, makeNode, projectSchema } from "../shared/model";
import { execute } from "../shared/scene/commands";
import { fitNodeToCanvas, bounds } from "../shared/scene/geometry";
import { arrangeSceneNodes } from "../src/core/scene-placement";
import {
  screenToWorld,
  worldToScreen,
  zoomAt,
  worldMatrix,
  point,
  hitBox,
} from "../shared/scene/geometry";
function fixture() {
  const p = emptyProject();
  p.nodes = [
    makeNode({
      kind: "prompt",
      x: 30,
      y: 80,
      width: 100,
      height: 50,
      rotation: 30,
    }),
    makeNode({ kind: "prompt", x: 200, y: 100, width: 70, height: 90 }),
  ];
  return p;
}
describe("坐标与命令", () => {
  it("自动加入优先放在当前可见输出内，避免叠在原有卡片上，明确落点原样保留", () => {
    const project = emptyProject();
    const visible = { x: 300, y: 150, width: 600, height: 500 };
    const original = makeNode({ x: 324, y: 174, width: 200, height: 150 });
    const second = makeNode({ width: 200, height: 150 });
    project.nodes = [original];
    const [added] = arrangeSceneNodes(project, [second], visible);
    expect(hitBox(visible, bounds(added), true)).toBe(true);
    expect(hitBox(bounds(original), bounds(added), false)).toBe(false);
    expect(project.nodes).toEqual([original]);
    const dropped = arrangeSceneNodes(project, [second], visible, {
      x: -10,
      y: 55,
    });
    expect(dropped[0]).toMatchObject({ x: -10, y: 55 });
  });
  it("Fit / Fill 在旋转非均匀分组中仍对齐输出画布", () => {
    const p = fixture(),
      r = execute(p, { kind: "group", ids: p.nodes.map((n) => n.id) }),
      g = r.project.nodes.find((n) => n.id === r.selection[0])!;
    g.rotation = 37;
    g.scaleX = 1.6;
    g.scaleY = 0.9;
    const n = r.project.nodes.find((v) => v.parentId === g.id)!;
    for (const mode of ["fit", "fill"] as const) {
      const fit = fitNodeToCanvas(r.project, n, mode),
        project = execute(r.project, {
          kind: "update",
          updates: [{ id: n.id, patch: fit }],
        }).project,
        node = project.nodes.find((v) => v.id === n.id)!,
        box = bounds(node, worldMatrix(project, node));
      expect(box.x + box.width / 2).toBeCloseTo(p.canvas.width / 2, 7);
      expect(box.y + box.height / 2).toBeCloseTo(p.canvas.height / 2, 7);
      if (mode === "fit")
        expect(
          Math.max(box.width / p.canvas.width, box.height / p.canvas.height),
        ).toBeCloseTo(1);
      else
        expect(
          Math.min(box.width / p.canvas.width, box.height / p.canvas.height),
        ).toBeCloseTo(1);
    }
  });
  it("组内编辑更新共同边界且所有世界位置保持正确", () => {
    const p = fixture(),
      ids = p.nodes.map((n) => n.id),
      g = execute(p, { kind: "group", ids });
    let project = execute(g.project, {
      kind: "update",
      updates: [
        {
          id: g.selection[0],
          patch: { rotation: 39, scaleX: 1.7, scaleY: 0.8 },
        },
      ],
    }).project;
    const child = project.nodes.find((n) => n.id === ids[0])!,
      other = project.nodes.find((n) => n.id === ids[1])!;
    const expectedOther = worldMatrix(project, other),
      edited = structuredClone(project);
    edited.nodes.find((n) => n.id === child.id)!.x -= 300;
    const expectedChild = worldMatrix(
      edited,
      edited.nodes.find((n) => n.id === child.id)!,
    );
    project = execute(project, {
      kind: "update",
      updates: [{ id: child.id, patch: { x: child.x - 300 } }],
    }).project;
    for (const [id, m] of [
      [child.id, expectedChild],
      [other.id, expectedOther],
    ] as const)
      worldMatrix(
        project,
        project.nodes.find((n) => n.id === id)!,
      ).forEach((v, i) => expect(v).toBeCloseTo(m[i], 7));
    expect(
      project.nodes.find((n) => n.id === g.selection[0])!.width,
    ).toBeGreaterThan(
      g.project.nodes.find((n) => n.id === g.selection[0])!.width,
    );
  });
  it("指针缩放保持世界坐标，往返无漂移", () => {
    const v = { x: -237, y: 73, zoom: 0.37 },
      s = { x: 713, y: 451 };
    expect(worldToScreen(screenToWorld(s, v), v)).toEqual(s);
    const next = zoomAt(v, s, 2.3);
    expect(screenToWorld(s, next).x).toBeCloseTo(screenToWorld(s, v).x, 9);
  });
  it("框选方向区分包含与相交", () => {
    expect(
      hitBox(
        { x: 0, y: 0, width: 50, height: 50 },
        { x: 45, y: 45, width: 10, height: 10 },
        true,
      ),
    ).toBe(false);
    expect(
      hitBox(
        { x: 0, y: 0, width: 50, height: 50 },
        { x: 45, y: 45, width: 10, height: 10 },
        false,
      ),
    ).toBe(true);
  });
  it("分组缩放旋转后解组仍保持真实世界坐标", () => {
    const p = fixture(),
      ids = p.nodes.map((n) => n.id),
      r = execute(p, { kind: "group", ids }),
      g = r.project.nodes.find((n) => n.id === r.selection[0])!;
    const t = execute(r.project, {
      kind: "update",
      updates: [
        { id: g.id, patch: { rotation: 43, scaleX: 1.7, scaleY: 0.8 } },
      ],
    }).project;
    const original = t.nodes
      .filter((n) => ids.includes(n.id))
      .map((n) => point(worldMatrix(t, n), { x: n.width, y: n.height }));
    const u = execute(t, { kind: "ungroup", ids: [g.id] }).project;
    u.nodes.forEach((n, i) => {
      const pos = point(worldMatrix(u, n), { x: n.width, y: n.height });
      expect(pos.x).toBeCloseTo(original[i].x, 7);
      expect(pos.y).toBeCloseTo(original[i].y, 7);
    });
  });
  it("复制拥有新实例且不修改输入，删除不删 Asset", () => {
    const p = fixture(),
      id = p.nodes[0].id,
      r = execute(p, { kind: "duplicate", ids: [id], offset: 24 });
    expect(p.nodes).toHaveLength(2);
    expect(r.project.nodes).toHaveLength(3);
    expect(r.selection[0]).not.toBe(id);
    expect(r.project.nodes[2].x).toBe(54);
    expect(
      execute(r.project, { kind: "delete", ids: r.selection }).project.nodes,
    ).toHaveLength(2);
  });
  it("拒绝无效坐标、循环父子和锁定修改", () => {
    const p = fixture();
    expect(() =>
      execute(p, {
        kind: "update",
        updates: [{ id: p.nodes[0].id, patch: { x: NaN } }],
      }),
    ).toThrow();
    p.nodes[0].locked = true;
    expect(() =>
      execute(p, { kind: "delete", ids: [p.nodes[0].id] }),
    ).toThrow();
    p.nodes[0].parentId = p.nodes[0].id;
    expect(projectSchema.safeParse(p).success).toBe(false);
  });
  it("图层提升与对齐使用实际旋转包围盒", () => {
    const p = fixture(),
      ids = p.nodes.map((n) => n.id);
    const r = execute(p, { kind: "reorder", ids: [ids[0]], direction: "top" });
    expect(r.project.nodes.at(-1)!.id).toBe(ids[0]);
    const a = execute(p, { kind: "align", ids, mode: "left" });
    expect(a.project.nodes[1].x).toBeCloseTo(5);
  });
});
