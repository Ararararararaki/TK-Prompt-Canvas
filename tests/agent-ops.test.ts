import { expect, test } from "vitest";
import {
  capabilities,
  guardCommands,
  defaultPolicy,
  agentVersion,
} from "../shared/agent/contract";
import { compileOps } from "../shared/agent/ops";
import {
  makeNode,
  emptyProject,
  type Asset,
  type Project,
} from "../shared/model";
import type { Command } from "../shared/scene/commands";

const asset = (id: string, width: number, height: number): Asset => ({
  id,
  name: id + ".png",
  path: "D:/fixture/" + id + ".png",
  width,
  height,
  hash: "a".repeat(64),
  bytes: 1024,
  modified: 1,
  managed: false,
});

function project(): Project {
  const p = emptyProject();
  p.canvas = { width: 1200, height: 900, background: "#eeece8" };
  p.assets = [asset("a1", 400, 300), asset("a2", 200, 400)];
  return p;
}

const adds = (commands: Command[]) => {
  const cmd = commands.find((c) => c.kind === "add");
  if (!cmd || cmd.kind !== "add") throw Error("没有 add 命令");
  return cmd.nodes;
};

test("place 用世界坐标放置，未给尺寸时保持原始像素尺寸", () => {
  const p = project();
  const { commands, notes } = compileOps(p, [
    { op: "place", items: [{ assetId: "a1", x: 100, y: 50 }] },
  ]);
  expect(commands).toHaveLength(1);
  const [node] = adds(commands);
  expect(node.x).toBe(100);
  expect(node.y).toBe(50);
  expect(node.scaleX).toBe(1);
  expect(node.scaleY).toBe(1);
  expect(node.width * node.scaleX).toBe(400);
  expect(node.height * node.scaleY).toBe(300);
  expect(node.sourceAssetId).toBe("a1");
  expect(notes).toEqual([]);
});

test("place 的 width 是世界目标尺寸，只给一边时按原长宽比缩放", () => {
  const p = project();
  const [node] = adds(
    compileOps(p, [
      {
        op: "place",
        items: [{ assetId: "a1", x: 0, y: 0, width: 200 }],
      },
    ]).commands,
  );
  expect(node.width * node.scaleX).toBeCloseTo(200);
  expect(node.scaleX).toBeCloseTo(0.5);
  expect(node.scaleY).toBeCloseTo(0.5);
});

test("place 省略坐标时用统一单元格自动排布，并回传下一批起点", () => {
  const p = project();
  const { commands, notes } = compileOps(p, [
    {
      op: "place",
      columns: 2,
      gap: 20,
      items: [{ assetId: "a1" }, { assetId: "a2" }, { assetId: "a1" }],
    },
  ]);
  const nodes = adds(commands);
  // 单元格 400×400（本批最大宽高），前两项在第一行居中。
  expect([nodes[0].x, nodes[0].y]).toEqual([0, 50]);
  expect([nodes[1].x, nodes[1].y]).toEqual([520, 0]);
  // 第三项换行。
  expect([nodes[2].x, nodes[2].y]).toEqual([0, 470]);
  expect(notes[0]).toContain("origin.y=840");
});

test("transform 在组内把世界坐标换算成父级局部坐标", () => {
  const p = project();
  const group = makeNode({ kind: "group", name: "组", x: 1000, y: 500 });
  const child = makeNode({
    kind: "image",
    name: "图",
    sourceAssetId: "a1",
    parentId: group.id,
  });
  p.nodes.push(group, child);
  const [cmd] = compileOps(p, [
    { op: "transform", items: [{ id: child.id, x: 1500, y: 800 }] },
  ]).commands;
  expect(cmd.kind).toBe("update");
  if (cmd.kind !== "update") throw Error("应为 update");
  const patch = cmd.updates[0].patch;
  expect(patch.x).toBeCloseTo(500);
  expect(patch.y).toBeCloseTo(300);
});

test("arrange 拒绝跨父级混排，同父级时生成对齐命令", () => {
  const p = project();
  const a = makeNode({ kind: "image", name: "a", sourceAssetId: "a1" }),
    b = makeNode({
      kind: "image",
      name: "b",
      sourceAssetId: "a2",
      width: 200,
      height: 400,
    }),
    group = makeNode({ kind: "group", name: "组" });
  const c = makeNode({
    kind: "image",
    name: "c",
    sourceAssetId: "a1",
    parentId: group.id,
  });
  p.nodes.push(a, b, group, c);
  expect(() =>
    compileOps(p, [{ op: "arrange", ids: [a.id, c.id], mode: "row" }]),
  ).toThrow(/同属一个父级/);
  const ok = compileOps(p, [
    {
      op: "arrange",
      ids: [a.id, b.id],
      mode: "row",
      gap: 20,
      origin: { x: 10, y: 10 },
    },
  ]);
  const [row] = ok.commands;
  expect(row.kind).toBe("update");
  if (row.kind !== "update") throw Error("应为 update");
  // 单元格 400×400：400×300 的项在行内垂直居中，200×400 的项水平居中。
  expect(row.updates.map((u) => [u.patch.x, u.patch.y])).toEqual([
    [10, 60],
    [530, 10],
  ]);
});

test("compileOps 拒绝超过 100 条命令的批次", () => {
  const p = project();
  const ops = Array.from({ length: 101 }, (_, i) => ({
    op: "prompt" as const,
    text: "第 " + i + " 版",
  }));
  expect(() => compileOps(p, ops)).toThrow(/超过 100 条上限/);
});

test("命令闸门永远拒绝生成配置、改名与外部素材", () => {
  const p = project();
  const policy = { ...defaultPolicy };
  expect(() =>
    guardCommands(
      p,
      [{ kind: "generation", patch: {} } as unknown as Command],
      policy,
    ),
  ).toThrow(/生成配置/);
  expect(() =>
    guardCommands(p, [{ kind: "rename", name: "x" }], policy),
  ).toThrow(/项目名称/);
  expect(() =>
    guardCommands(
      p,
      [
        {
          kind: "add",
          assets: [asset("a1", 400, 300)],
          nodes: [],
        },
      ],
      policy,
    ),
  ).toThrow(/不能导入外部素材/);
  expect(() =>
    guardCommands(
      p,
      [
        {
          kind: "add",
          assets: [],
          nodes: [makeNode({ sourceAssetId: "zzz" })],
        },
      ],
      policy,
    ),
  ).toThrow(/不在场景中/);
});

test("命令闸门按策略拒绝删除、画布与提示词", () => {
  const p = project(),
    closed = {
      direct: false,
      allowDelete: false,
      allowCanvasResize: false,
      allowPromptWrite: false,
    };
  expect(() =>
    guardCommands(p, [{ kind: "delete", ids: ["x"] }], closed),
  ).toThrow(/不允许删除/);
  expect(() =>
    guardCommands(
      p,
      [{ kind: "canvas", width: 800, height: 600, background: "#fff" }],
      closed,
    ),
  ).toThrow(/不允许修改画布/);
  expect(() =>
    guardCommands(p, [{ kind: "prompt", text: "x" }], closed),
  ).toThrow(/不允许修改全局提示词/);
  // 放开策略后同样命令可以通过。
  guardCommands(p, [{ kind: "prompt", text: "x" }], {
    ...defaultPolicy,
    allowPromptWrite: true,
  });
});

test("capabilities 自描述包含版本、op 目录、坐标约定、素材与 MOSS 规则", () => {
  const p = project();
  p.prompt = "一张图";
  const doc = capabilities({
    app: { name: "TK Prompt Canvas", version: "0.5.0" },
    project: p,
    selection: [],
    url: "http://127.0.0.1:1/x",
    policy: defaultPolicy,
  });
  expect(doc.version).toBe(agentVersion);
  expect(doc.ops).toHaveLength(19);
  expect(doc.ops.map(o=>o.op)).toEqual(expect.arrayContaining(["recipe","create-region","transfer"]));
  expect(doc.ops.map((o) => o.op)).toContain("place");
  expect(doc.coordinates.space).toBe("canvas-world");
  expect(doc.assets[0]).toMatchObject({ id: "a1", width: 400, height: 300 });
  expect(doc.layout.canvasRule).toContain("16");
  expect(JSON.stringify(doc.commands)).toContain("anyOf");
  expect(doc.scene.revision).toContain(p.id);
  expect(doc.session.directExecute).toBe(false);
});
