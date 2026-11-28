import { it, expect, describe } from "vitest";
import { emptyProject, makeNode, uid, type Project } from "../shared/model";
import { execute } from "../shared/scene/commands";
import { point, worldMatrix } from "../shared/scene/geometry";
function fixture() {
  const p = emptyProject(),
    assetId = uid();
  p.assets.push({
    id: assetId,
    name: "双人物图.png",
    path: "D:\\fixture.png",
    width: 800,
    height: 600,
    hash: "a".repeat(64),
    bytes: 100,
    modified: 1,
    managed: false,
  });
  p.nodes = [
    makeNode({
      sourceAssetId: assetId,
      width: 800,
      height: 600,
      x: 90,
      y: 130,
      rotation: 34,
      scaleX: 0.75,
      scaleY: 1.2,
    }),
  ];
  return p;
}
describe("非破坏性碎片", () => {
  it.each([
    [[0.5], [], 2],
    [[], [0.3, 0.7], 3],
    [[0.4], [0.3, 0.7], 6],
  ] as [number[], number[], number][])(
    "水平/垂直/网格切割覆盖完整源图",
    (cutsX, cutsY, count) => {
      const p = fixture(),
        parent = p.nodes[0],
        r = execute(p, { kind: "split", id: parent.id, cutsX, cutsY });
      expect(r.project.nodes).toHaveLength(count);
      expect(
        r.project.nodes.reduce((s, n) => s + n.crop[2] * n.crop[3], 0),
      ).toBeCloseTo(1);
      expect(new Set(r.project.nodes.map((n) => n.sourceAssetId))).toEqual(
        new Set([parent.sourceAssetId]),
      );
      expect(r.project.assets).toEqual(p.assets);
      expect(new Set(r.project.nodes.map((n) => n.fragmentId)).size).toBe(
        count,
      );
    },
  );
  it("旋转、非等比缩放后的碎片局部原点落在正确世界位置", () => {
    const p = fixture(),
      parent = p.nodes[0],
      r = execute(p, {
        kind: "split",
        id: parent.id,
        cutsX: [0.35],
        cutsY: [0.4],
      }).project;
    const expected = point(worldMatrix(p, parent), { x: 280, y: 240 }),
      actual = point(worldMatrix(r, r.nodes[3]), { x: 0, y: 0 });
    expect(actual.x).toBeCloseTo(expected.x, 7);
    expect(actual.y).toBeCloseTo(expected.y, 7);
  });
  it("二次切割组合源坐标，并保留 fragment 祖先", () => {
    const p = fixture(),
      a = execute(p, {
        kind: "split",
        id: p.nodes[0].id,
        cutsX: [0.5],
        cutsY: [],
      }).project,
      half = a.nodes[1],
      b = execute(a, {
        kind: "split",
        id: half.id,
        cutsX: [0.5],
        cutsY: [0.5],
      }).project;
    const children = b.nodes.filter(
      (n) => n.parentFragmentId === half.fragmentId,
    );
    expect(children).toHaveLength(4);
    expect(children[3].crop).toEqual([0.75, 0.5, 0.25, 0.5]);
    expect(children.every((n) => n.entityId === null)).toBe(true);
  });
  it("重组祖先恢复原尺寸位置和裁切，嵌套记录正确清理", () => {
    const p = fixture(),
      a = execute(p, {
        kind: "split",
        id: p.nodes[0].id,
        cutsX: [0.5],
        cutsY: [],
      }).project,
      b = execute(a, {
        kind: "split",
        id: a.nodes[0].id,
        cutsX: [],
        cutsY: [0.5],
      }).project;
    const result = execute(b, {
      kind: "reassemble",
      splitId: a.splits[0].id,
    }).project;
    expect(result.nodes).toEqual(p.nodes);
    expect(result.splits).toHaveLength(0);
  });
  it("同源不推断身份；不同 Entity 重组被拒绝且原数据保持", () => {
    let p = fixture();
    p = execute(p, {
      kind: "split",
      id: p.nodes[0].id,
      cutsX: [0.5],
      cutsY: [],
    }).project;
    const entity = {
      id: uid(),
      name: "人物 A",
      description: "",
      color: "#88aa99",
    };
    p = execute(p, { kind: "entity", ids: [p.nodes[0].id], entity }).project;
    expect(p.nodes[1].entityId).toBeNull();
    expect(() =>
      execute(p, { kind: "reassemble", splitId: p.splits[0].id }),
    ).toThrow(/身份不一致/);
    expect(p.nodes).toHaveLength(2);
  });
  it("缺失碎片与重复切割线不会静默补图或产生空框", () => {
    const p = fixture();
    expect(() =>
      execute(p, {
        kind: "split",
        id: p.nodes[0].id,
        cutsX: [0.5, 0.5],
        cutsY: [],
      }),
    ).toThrow();
    const a = execute(p, {
      kind: "split",
      id: p.nodes[0].id,
      cutsX: [0.5],
      cutsY: [],
    }).project;
    a.nodes.splice(0, 1);
    expect(() =>
      execute(a, { kind: "reassemble", splitId: a.splits[0].id }),
    ).toThrow(/已删除/);
  });
});
