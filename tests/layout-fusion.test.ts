import { it, expect } from "vitest";
import { emptyProject, assetSchema, type Project } from "../shared/model";
import { executeBatch, type Command } from "../shared/scene/commands";
import { compileScene } from "../shared/moss/adapter";
import {
  commandsFromMaterialCard,
  commandsFromLayoutToPuzzle,
  commandsFromPuzzleGroupToLayout,
} from "../shared/scene/fusion";
import {
  commandsFromLayoutRecipe,
  LAYOUT_RECIPES,
} from "../shared/scene/layout-recipes";
import {
  projectPuzzleWorkspace,
  newMaterial,
} from "../shared/agent/projection";
import { compileOps } from "../shared/agent/ops";
import {
  normalizeLayoutDraft,
  layoutDraftToCommands,
} from "../shared/layout-draft";
import { useStore } from "../src/core/store";
const asset = assetSchema.parse({
  id: "a",
  name: "主图",
  width: 811,
  height: 1209,
  path: "a.png",
  bytes: 1,
  modified: 0,
  hash: "a".repeat(64),
  inLibrary: false,
});
const card = { ...newMaterial(), name: "标题", text: "夜雨" };
const image = { ...card, assetId: asset.id, assets: [asset] };
const person = { ...card, categories: ["角色"], text: "角色标签" };
const apply = (p: Project, c: Command[]) => executeBatch(p, c).project;
const add = (p: Project, c: typeof card) =>
  apply(p, commandsFromMaterialCard(p, c).commands);
function valid(p: Project) {
  expect((p.canvas.width % 16) + (p.canvas.height % 16)).toBe(0);
  expect(
    compileScene(p, { clip: true }).issues.filter((i) => i.level === "error"),
  ).toEqual([]);
}
it("补齐图片且保留归档标记，识别文字与人物", () => {
  const p = add(add(add(emptyProject(), image), card), person);
  expect(p.assets).toEqual([asset]);
  expect(p.nodes.map((n) => n.layoutLabel)).toEqual([
    "object",
    "text",
    "character",
  ]);
  expect(p.nodes[1].text).toBe(card.text);
  expect(commandsFromMaterialCard(p, image).commands).toHaveLength(1);
});
for (const mode of ["图片", "创作", "空选"])
  it(mode + "往返拼图方案", () => {
    const p = add(
      mode === "图片" ? add(emptyProject(), image) : emptyProject(),
      person,
    );
    const result = commandsFromLayoutToPuzzle(
      p,
      mode === "空选" ? [] : p.nodes.map((n) => n.id),
    );
    expect(result.commands).toHaveLength(1);
    const q = apply(p, result.commands),
      b = projectPuzzleWorkspace(q).boards.find(
        (b) => b.imageNode.id === result.boardId,
      )!;
    expect(!!b.asset).toBe(mode === "图片");
    const group = b.groups[0];
    expect(group.characters.length + group.references.length).toBeGreaterThan(
      0,
    );
    const target = { ...q, nodes: [] };
    const after = apply(
      target,
      commandsFromPuzzleGroupToLayout(target, b.imageNode.id, group.id)
        .commands,
    );
    valid(after);
    if (b.asset) {
      expect(after.regions[0].label).toBe("character");
      expect(after.nodes[0].width).toBe(after.canvas.width);
    }
  });
for (const r of LAYOUT_RECIPES)
  it(r.name, () => {
    const p = emptyProject();
    valid(apply(p, commandsFromLayoutRecipe(p, r.id)));
  });
it("裁剪边界、过滤退化框、逐字保留并映射到原图", () => {
  const draft = normalizeLayoutDraft(
    {
      width: 1023,
      height: 1025,
      items: [
        [-1, 0, 512, 1200],
        [0, 0, 7, 100],
      ].map((bbox) => ({
        label: "text",
        caption: "白字",
        text: " 夜雨 ",
        bbox,
      })),
    },
    800,
    800,
  );
  expect(draft.items).toHaveLength(1);
  expect(draft.items[0].bbox).toEqual([0, 0, 512, 1024]);
  const p = emptyProject(),
    q = apply(p, layoutDraftToCommands(p, draft).commands);
  valid(q);
  expect(q.nodes[0].text).toBe(" 夜雨 ");
  const a = add(p, image),
    n = a.nodes[0];
  n.crop = [0.25, 0.25, 0.5, 0.5];
  expect(
    apply(a, layoutDraftToCommands(a, draft, { targetNodeId: n.id }).commands)
      .regions[0].crop,
  ).toEqual([0.25, 0.25, 0.25, 0.5]);
});
it("高层操作可执行", () => {
  const p = emptyProject(),
    q = apply(
      p,
      compileOps(p, [
        { op: "recipe", recipeId: "single-portrait" },
        {
          op: "create-region",
          label: "object",
          x: 1,
          y: 1,
          width: 100,
          height: 100,
        },
      ]).commands,
    );
  valid(q);
  expect(q.nodes).toHaveLength(2);
  const a = apply(
    q,
    compileOps(q, [{ op: "transfer", direction: "layout-to-puzzle" }]).commands,
  );
  valid(
    apply(
      a,
      compileOps(a, [{ op: "transfer", direction: "puzzle-to-layout" }])
        .commands,
    ),
  );
});
it("撤销只指向当前版本", () => {
  const get = useStore.getState,
    s = get();
  s.batch(commandsFromLayoutRecipe(s.project, "text-poster"));
  s.notify("应用", { undo: true });
  expect(get().toastUndoProject).toBe(get().project);
  s.workspace({ editorView: "layout" });
  expect(get().toastUndoProject).toBe(get().project);
  s.command({ kind: "prompt", text: "手改" });
  expect(get().toastUndoProject).not.toBe(get().project);
  s.notify("结束");
  expect(get().toastUndoProject).toBeNull();
});

it("文字排版和逐字正文独立往返，静音输入不参与", () => {
  const p = add(add(emptyProject(), { ...card, text: "夜雨" }), person);
  p.nodes[0].description = "竖排金色";
  const send = commandsFromLayoutToPuzzle(
      p,
      p.nodes.map((n) => n.id),
    ),
    q = apply(p, send.commands);
  q.promptGraph.edges.find((e) => e.purpose === "identity")!.muted = true;
  const out = apply(
    { ...q, nodes: [] },
    commandsFromPuzzleGroupToLayout(q, send.boardId, send.groupId).commands,
  );
  expect(out.nodes).toHaveLength(1);
  expect(out.nodes[0]).toMatchObject({
    layoutLabel: "text",
    description: "竖排金色",
    text: "夜雨",
  });
});
it("图片区域操作使用局部像素，空草案不会写入", () => {
  const p = add(emptyProject(), image),
    n = p.nodes[0];
  const q = apply(
    p,
    compileOps(p, [
      {
        op: "create-region",
        ownerNodeId: n.id,
        label: "object",
        x: 0,
        y: 0,
        width: n.width / 2,
        height: n.height,
      },
    ]).commands,
  );
  expect(q.regions[0].crop).toEqual([0, 0, 0.5, 1]);
  expect(() =>
    layoutDraftToCommands(p, normalizeLayoutDraft({ items: [] }, 1024, 1024)),
  ).toThrow();
});
