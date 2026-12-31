import { makeNode, type Project, type SceneNode } from "../model";
import {
  cardSlot,
  projectPuzzleWorkspace,
  type Card,
} from "../agent/projection";
import {
  characterEvidenceText,
  createGraphNode,
  graphNodeText,
} from "../prompt-graph";
import { compileScene } from "../moss/adapter";
import { nodeFromAsset } from "./assets";
import { cropFromLocal, promptTarget } from "./regions";
import type { Command } from "./commands";

export const aligned = (n: number) =>
  Math.min(16384, Math.max(64, Math.round(n / 16) * 16));
type Area = {
  name: string;
  description: string;
  text: string;
  layoutLabel: SceneNode["layoutLabel"];
  x: number;
  y: number;
  width: number;
  height: number;
};
export function areaCommand(items: Area[], owner?: SceneNode): Command {
  if (!owner)
    return {
      kind: "add",
      assets: [],
      nodes: items.map((i) => makeNode({ ...i, kind: "region" })),
    };
  if (!owner.sourceAssetId) throw Error("请选择图片");
  return {
    kind: "region-add",
    regions: items.map((i) => ({
      id: crypto.randomUUID(),
      ownerNodeId: owner.id,
      name: i.name,
      label: i.layoutLabel,
      description: i.description,
      text: i.text,
      crop: cropFromLocal(owner, i),
    })),
  };
}
export function commandsFromMaterialCard(
  p: Project,
  c: Card,
  at = { x: p.canvas.width / 2, y: p.canvas.height / 2 },
) {
  const assets = (c.assets ?? []).filter(
    (a) => !p.assets.some((b) => a.id === b.id),
  );
  const a = [...p.assets, ...assets].find((a) => a.id === c.assetId);
  if (!a && c.recipe) throw Error("请先在拼图工作台展开组合卡，再送到场景排版");
  const character =
    c.live?.kind === "reference" && c.live.source.kind === "character"
      ? c.live.source.character
      : undefined;
  const role = cardSlot(c),
    person =
      !!character || role === "character" || c.categories.includes("人物");
  const name = c.name.trim() || "素材",
    value = character
      ? [characterEvidenceText(character), c.text]
          .filter(Boolean)
          .join(", ")
          .slice(0, 20000)
      : c.text.trim()
        ? c.text
        : a?.metadata?.description || name;
  const n = a
    ? nodeFromAsset(a)
    : makeNode({
        kind: "region",
        width: person ? 320 : 360,
        height: person ? 420 : 180,
      });
  n.layoutLabel = person
    ? "character"
    : a || role !== "free" || c.categories.includes("其他")
      ? "object"
      : "text";
  n.name = name;
  n.description = value;
  n.text = !a && (person || n.layoutLabel === "text") ? value : "";
  n.x = at.x - n.width / 2;
  n.y = at.y - n.height / 2;
  const commands: Command[] = assets.length
    ? [{ kind: "add", assets, nodes: [] }]
    : [];
  commands.push({ kind: "add", assets: [], nodes: [n] });
  return { commands, createdIds: [n.id], summary: "已投放 " + name };
}
export function commandsFromPuzzleGroupToLayout(
  p: Project,
  boardId: string,
  groupId: string,
) {
  const b = projectPuzzleWorkspace(p).boards.find(
    (b) => b.imageNode.id === boardId,
  );
  const g = b?.groups.find((g) => g.id === groupId);
  if (!b || !g) throw Error("找不到拼图方案");
  const a = b.asset,
    s = a ? Math.min(1, 4096 / Math.max(a.width, a.height)) : 1;
  const width = aligned(a ? a.width * s : p.canvas.width),
    height = aligned(a ? a.height * s : p.canvas.height);
  const commands: Command[] = [{ kind: "canvas", ...p.canvas, width, height }],
    createdIds: string[] = [];
  if (g.text.trim()) commands.push({ kind: "prompt", text: g.text });
  const owner = a
    ? {
        ...nodeFromAsset(a),
        layoutLabel: "object" as const,
        width,
        height,
        description: g.text.slice(0, 20000) || a.name,
      }
    : undefined;
  if (owner) {
    commands.push(
      { kind: "add", assets: [], nodes: [owner] },
      { kind: "reorder", ids: [owner.id], direction: "bottom" },
    );
    createdIds.push(owner.id);
  }
  const inputs = [...g.characters, ...g.references].filter((v) => !v.disabled);
  const cols =
      Math.min(
        inputs.length,
        Math.ceil(Math.sqrt((inputs.length * width) / height)),
      ) || 1,
    w = width / cols,
    h = height / (Math.ceil(inputs.length / cols) || 1);
  const items = inputs.map((v, i): Area => {
    const name = v.label.slice(0, 500).trim() || "区域",
      value =
        ("character" in v && v.character
          ? characterEvidenceText(v.character)
          : graphNodeText(p, v.node.id)) ||
        v.node.materialText ||
        name;
    const layoutLabel =
      "replaceTarget" in v
        ? "character"
        : v.node.kind === "reference" &&
            v.node.source.kind === "text" &&
            (!v.role || v.role === "free")
          ? "text"
          : "object";
    return {
      name,
      layoutLabel,
      description: (v.node.materialText || value).slice(0, 20000),
      text:
        layoutLabel === "text"
          ? (v.node.kind === "reference" && v.node.source.kind === "text"
              ? v.node.source.text
              : value
            ).slice(0, 4000)
          : "",
      x: ((i % cols) + 0.05) * w,
      y: (Math.floor(i / cols) + 0.05) * h,
      width: 0.9 * w,
      height: 0.9 * h,
    };
  });
  if (!items.length && !owner)
    items.push({
      name: "创作主体",
      layoutLabel: "object",
      description: (
        g.text ||
        g.node.instruction ||
        g.node.label ||
        "创作主体"
      ).slice(0, 20000),
      text: "",
      x: 0,
      y: 0,
      width,
      height,
    });
  if (items.length) {
    const cmd = areaCommand(items, owner);
    commands.push(cmd);
    if (cmd.kind === "add") createdIds.push(...cmd.nodes.map((n) => n.id));
    if (cmd.kind === "region-add")
      createdIds.push(...cmd.regions.map((n) => n.id));
  }
  return { commands, createdIds, summary: "已送到场景排版" };
}
export function commandsFromLayoutToPuzzle(p: Project, ids: string[]) {
  const graph = structuredClone(p.promptGraph);
  let x = Math.max(0, ...graph.nodes.map((n) => n.x + 340));
  function ref(name: string, value: string, assetId?: string | null) {
    const n = createGraphNode("reference", x, 0);
    x += 340;
    n.label = name.slice(0, 200);
    n.source = assetId
      ? { kind: "image", assetId }
      : { kind: "text", text: value || name };
    graph.nodes.push(n);
    return n;
  }
  const targets = ids.flatMap((id) => {
    const n = promptTarget(p, id);
    return n && n.kind !== "group" ? [n] : [];
  });
  const main = targets.find(
    (n) => n.sourceAssetId && p.nodes.some((m) => m.id === n.id),
  );
  const board = main ? ref(main.name, "", main.sourceAssetId) : undefined;
  const group = board
    ? createGraphNode("transform", x, 420)
    : createGraphNode("combine", x, 420);
  group.label = "场景排版";
  const boardId = board?.id ?? crypto.randomUUID();
  if (group.kind === "transform") {
    group.anchorId = boardId;
    group.role = "replacement";
    graph.edges.push({ from: boardId, to: group.id });
  } else group.blankBoardId = boardId;
  graph.nodes.push(group);
  for (const n of targets) {
    if (n === main) continue;
    const r = ref(
      n.name,
      n.layoutLabel === "text"
        ? n.text || n.description
        : [...new Set([n.description, n.text].filter(Boolean))].join("\n"),
      p.nodes.find((m) => m.id === n.id)?.sourceAssetId,
    );
    if (n.description) r.materialText = n.description.slice(0, 20000);
    graph.edges.push({
      from: r.id,
      to: group.id,
      ...(n.layoutLabel === "character"
        ? { slot: "character" as const, purpose: "identity" as const }
        : { purpose: "context" as const }),
    });
  }
  if (ids.length && !targets.length) throw Error("请选择图片或区域");
  if (!ids.length) {
    const prompt =
      compileScene(p, { clip: true }).prompt ||
      p.prompt ||
      p.nodes.map((n) => n.description || n.text || n.name).join("\n");
    for (let i = 0; i < prompt.length; i += 20000)
      graph.edges.push({
        from: ref("完整排版", prompt.slice(i, i + 20000)).id,
        to: group.id,
      });
  }
  const commands: Command[] = [{ kind: "prompt-graph", graph }];
  return { commands, summary: "已送去拼图工作台", groupId: group.id, boardId };
}
