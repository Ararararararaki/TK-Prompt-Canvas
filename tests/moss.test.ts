import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { emptyProject, makeNode } from "../shared/model";
import { execute } from "../shared/scene/commands";
import { compileScene } from "../shared/moss/adapter";
import {
  compilePrompt,
  centeredBox,
} from "../shared/moss/vendor/compilePrompt";
import { parseDraftJson } from "../shared/moss/vendor/json";
it("官方陶瓷杯示例与中文换行编译为中心化 yxyx", () => {
  const draft = {
    width: 1536,
    height: 1024,
    bbox_coord_space: "abs",
    bbox_format: "xyxy",
    summary: { caption: "陶瓷杯", canvas: "single" },
    items: [
      { label: "object", caption: "象牙白陶瓷杯", bbox: [176, 224, 800, 864] },
      {
        label: "text",
        caption: "深绿色文字",
        text: "一杯温暖\n一刻从容",
        bbox: [928, 512, 1376, 656],
      },
    ],
  };
  const result = JSON.parse(compilePrompt(draft));
  expect(result.items[0].bbox).toEqual([-288, -592, 352, 32]);
  expect(result.items[1].text).toContain("\n");
  expect(result).not.toHaveProperty("width");
});
it("部分属性更新不会重置 Layout 类型、人工描述或锁定状态", () => {
  const p = emptyProject();
  p.nodes = [
    makeNode({
      id: "title",
      kind: "prompt",
      text: "标题",
      description: "书法",
      promptLocked: true,
    }),
  ];
  const r = execute(p, {
    kind: "update",
    updates: [{ id: "title", patch: { text: "新标题" } }],
  });
  expect(r.project.nodes[0].layoutLabel).toBe("text");
  expect(r.project.nodes[0].description).toBe("书法");
  expect(r.project.nodes[0].promptLocked).toBe(true);
});
it("拒绝未知字段、空框、非有限数、错误类型、错误尺寸及重复 JSON 键", () => {
  expect(() => compilePrompt({ caption: "a", id: "editor" })).toThrow(
    "unknown fields",
  );
  for (const box of [
    [0, 0, 0, 1],
    [0, 0, Infinity, 1],
    [-1, 0, 4, 4],
    [0, 0, 513, 10],
  ])
    expect(() => centeredBox(box, 512, 512, "box")).toThrow();
  expect(() => parseDraftJson('{"caption":"a","caption":"b"}')).toThrow(
    "Duplicate",
  );
  expect(() => compilePrompt(parseDraftJson('{"width":512.0}'))).toThrow();
});
it("场景变换、同源与身份保持不同，错误定位到具体对象", () => {
  const p = emptyProject();
  p.canvas.height = 896;
  p.prompt = "主体与标题";
  p.nodes = [
    makeNode({
      id: "first",
      kind: "region",
      x: 100,
      y: 80,
      width: 200,
      height: 100,
      description: "绿色杯子",
    }),
    makeNode({
      id: "second",
      kind: "prompt",
      x: 400,
      y: 40,
      width: 200,
      height: 80,
      text: "你好",
      description: "黑色书法",
    }),
  ];
  const r = compileScene(p);
  expect(r.issues).toEqual([]);
  expect(JSON.parse(r.prompt!).items[0].bbox).toEqual([-368, -500, -268, -300]);
  p.nodes[0].x = -10;
  expect(
    compileScene(p).issues.some(
      (i) => i.nodeIds[0] === "first" && i.level === "error",
    ),
  ).toBe(true);
  expect(compileScene(p, { clip: true }).prompt).not.toBeNull();
  p.nodes[0].layoutLabel = "reference";
  expect(compileScene(p).draft.items.length).toBe(1);
});
it("只有显式同 Entity 才可选择合并，旋转仅输出包围盒并提示", () => {
  const p = emptyProject();
  p.canvas.height = 896;
  p.prompt = "两个人";
  p.entities = [
    { id: "person", name: "A", description: "穿绿衣服的人", color: "#aabbcc" },
  ];
  p.nodes = [
    makeNode({
      kind: "region",
      entityId: "person",
      layoutLabel: "character",
      width: 100,
      height: 100,
      x: 200,
      y: 200,
      rotation: 20,
    }),
    makeNode({
      kind: "region",
      entityId: "person",
      layoutLabel: "character",
      width: 100,
      height: 100,
      x: 400,
      y: 200,
    }),
  ];
  expect(compileScene(p).draft.items.length).toBe(2);
  const r = compileScene(p, { mergeEntities: true });
  expect(r.draft.items.length).toBe(1);
  expect(r.issues.some((i) => i.message.includes("旋转"))).toBe(true);
  expect(r.mapping[0].nodeIds).toHaveLength(2);
});
it("只有未完成的自动创作框被跳过，完成后进入输出，显式设置保留", () => {
  let p = emptyProject();
  p.nodes = [
    makeNode({
      id: "finished",
      kind: "region",
      description: "A porcelain tea cup.",
    }),
    makeNode({ id: "draft", name: "草稿框", kind: "region", x: -100 }),
  ];
  const initial = compileScene(p);
  expect(initial.draftNodeIds).toEqual(["draft"]);
  expect(initial.issues).toEqual([]);
  expect(initial.prompt).toContain("porcelain");
  p = execute(p, {
    kind: "update",
    updates: [{ id: "draft", patch: { x: 250, requireOutput: true } }],
  }).project;
  expect(compileScene(p).prompt).toBeNull();
  expect(compileScene(p).issues).toContainEqual({
    level: "error",
    message: expect.stringContaining("草稿框：待补提示词"),
    nodeIds: ["draft"],
  });
  p = execute(p, {
    kind: "update",
    updates: [
      {
        id: "draft",
        patch: { requireOutput: false, description: "A blue window." },
      },
    ],
  }).project;
  expect(compileScene(p).prompt).toContain("blue window");
  p = execute(p, {
    kind: "update",
    updates: [{ id: "draft", patch: { participates: false } }],
  }).project;
  expect(compileScene(p).draft.items).toHaveLength(1);
  expect(compileScene(p).draftNodeIds).toEqual([]);
});
it("与已固定版本的官方 Python 编译器逐框对照（含浮点舍入临界值）", () => {
  const oracle = path.resolve("tests/reference/compile_prompt.py");
  expect(fs.existsSync(oracle)).toBe(true);
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const boxes = Array.from({ length: 200 }, () => {
    const x = rand() * 900,
      y = rand() * 900;
    return [x, y, x + rand() * 100 + 0.01, y + rand() * 100 + 0.01];
  });
  boxes.push([1.9999999995, 2.0000000005, 511.9999999995, 512.0000000005]);
  const input = {
    width: 1024,
    height: 1024,
    bbox_coord_space: "abs",
    bbox_format: "xyxy",
    summary: { caption: "oracle" },
    items: boxes.map((bbox) => ({ label: "object", caption: "box", bbox })),
  };
  const script =
    "import sys,json,runpy; m=runpy.run_path(sys.argv[1]); print(m['compile_prompt'](json.load(sys.stdin)))";
  const py = spawnSync("python", ["-X", "utf8", "-c", script, oracle], {
    input: JSON.stringify(input),
    encoding: "utf8",
    windowsHide: true,
  });
  expect(py.status, py.stderr).toBe(0);
  expect(JSON.parse(compilePrompt(input))).toEqual(JSON.parse(py.stdout));
});
