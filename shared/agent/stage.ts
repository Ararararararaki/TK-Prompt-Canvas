import { z } from "zod";
import {
  promptGraphSchema,
  characterReferenceSchema,
  type Project,
  type CharacterReference,
  type Asset,
} from "../model";
import {
  createGraphNode,
  inputLane,
  graphProblem,
  type PromptGraphNode,
} from "../prompt-graph";
import { revision, type Command } from "../scene/commands";
import {
  frozen,
  projectPuzzleWorkspace,
  recipeOf,
  cardSlot,
  type Card,
  type PuzzleBoard,
} from "./projection";

export const slot = z.enum([
  "character",
  "clothes",
  "expression",
  "action",
  "background",
  "light",
  "composition",
  "free",
  "text",
]);
const id = z.string().min(1).max(500);
export const target = z.object({
  boardId: id.optional(),
  groupId: id.optional(),
});
export const stageOp = target
  .extend({
    op: z.enum([
      "board",
      "create",
      "switch",
      "clone",
      "instruction",
      "attach",
      "replace",
      "toggle",
      "remove",
      "clear",
      "saveRecipe",
      "applyRecipe",
    ]),
    replaceTarget: z.string().max(200).optional(),
    forPerson: id.optional(),
    name: z.string().min(1).max(200).optional(),
    taskNote: z.string().max(10000).optional(),
    instruction: z.string().max(10000).optional(),
    nodeId: id.optional(),
    cardId: id.optional(),
    assetId: id.optional(),
    tag: z.string().trim().min(1).max(300).optional(),
    text: z.string().optional(),
    slot: slot.optional(),
    muted: z.boolean().optional(),
    solo: z.boolean().optional(),
    confirmedByUser: z.boolean().optional(),
  })
  .strict();
export type Focus = { boardId?: string; groupId?: string };
export function locate(boards: PuzzleBoard[], t: Focus, active: Focus) {
  const board = t.boardId
    ? boards.find((b) => b.imageNode.id === t.boardId)
    : t.groupId
      ? boards.find((b) => b.groups.some((g) => g.id === t.groupId))
      : (boards.find((b) => b.imageNode.id === active.boardId) ?? boards[0]);
  const group =
    board?.groups.find((g) => g.id === (t.groupId ?? active.groupId)) ??
    (!t.groupId ? board?.groups[0] : undefined);
  if ((t.boardId && !board) || (t.groupId && !group))
    throw Error("找不到指定主图或方案");
  return { board, group };
}
export function stageState(p: Project, active: Focus) {
  const boards = projectPuzzleWorkspace(p).boards;
  const chosen = locate(boards, {}, active);
  return {
    revision: revision(p),
    boards: boards.map((b) => ({
      boardId: b.imageNode.id,
      assetId: b.asset?.id,
      name: b.imageNode.label,
      active: b === chosen.board,
      groups: b.groups.map((g) => ({
        groupId: g.id,
        name: g.node.label,
        active: g === chosen.group,
        taskNote: g.node.taskNote,
        instruction: g.node.instruction,
        status: g.status,
        problem: g.problem,
        manual: g.node.manual?.slice(0, 500),
        result: g.node.result?.text.slice(0, 500),
        mutedSlots: g.node.mutedSlots,
        cards: [...g.characters, ...g.references].map((c) => ({
          nodeId: c.node.id,
          name: c.label,
          slot:
            "character" in c
              ? "character"
              : c.node.kind === "reference" &&
                  c.node.source.kind === "text" &&
                  !c.edge.slot
                ? "text"
                : (c.edge.slot ?? ("role" in c ? c.role : "free")),
          replaceTarget: c.edge.replaceTarget,
          forPerson: c.edge.forPerson,
          muted: !!c.edge.muted,
          solo: !!c.edge.solo,
          disabled: c.disabled,
          tag: "character" in c ? c.character?.trigger : undefined,
          assetId: "asset" in c ? c.asset?.id : undefined,
        })),
      })),
    })),
    materials: p.materials.map(({ id, name, categories, recipe }) => ({
      id,
      name,
      categories,
      recipe: !!recipe,
    })),
  };
}
export function compileStage(
  before: Project,
  ops: z.infer<typeof stageOp>[],
  active: Focus,
  cards: Map<string, Card>,
  verified: Map<string, CharacterReference>,
  assets: Asset[] = [],
) {
  const p = {
      ...before,
      promptGraph: structuredClone(before.promptGraph),
      materials: [...before.materials],
      assets: [...before.assets],
    },
    g = p.promptGraph;
  const notes = new Set<string>(),
    commands: Command[] = [];
  let focus = active,
    removed = 0;
  function register(list: Asset[]) {
    for (const a of list)
      if (!p.assets.some((x) => x.id === a.id)) p.assets.push(a);
  }
  register(assets);
  const at = () => [Math.max(0, ...g.nodes.map((n) => n.x + 340)), 0] as const;
  for (const o of ops) {
    if (o.op === "clone" || o.op === "applyRecipe") promptGraphSchema.parse(g);
    if (
      o.cardId &&
      !["attach", "replace", "applyRecipe", "board"].includes(o.op)
    )
      throw Error("该操作不接受 cardId");
    if (o.op === "attach" || o.op === "replace") {
      if (
        [o.tag, o.text, o.assetId, o.cardId].filter((v) => v !== undefined)
          .length !== 1
      )
        throw Error("请指定唯一卡片来源");
      if (o.tag && o.slot && o.slot !== "character")
        throw Error("角色标签只允许用于角色栏");
    }
    const card = o.cardId
      ? (cards.get(o.cardId) ??
        (p.materials.find((c) => c.id === o.cardId) as Card | undefined))
      : undefined;
    if (o.cardId && !card) throw Error("请重新检索素材");
    register(card?.assets ?? []);
    const assetId = o.assetId ?? card?.assetId;
    if (assetId && !p.assets.some((x) => x.id === assetId))
      throw Error("图片资产不存在");
    let { board, group } = locate(projectPuzzleWorkspace(p).boards, o, focus);
    let boardId = board?.imageNode.id;
    if (o.op === "board") {
      if (!assetId) throw Error("需要 assetId");
      const n = createGraphNode("reference", ...at());
      n.source = { kind: "image", assetId };
      n.label = p.assets.find((a) => a.id === assetId)!.name.slice(0, 200);
      g.nodes.push(n);
      boardId = n.id;
    }
    const blank = !boardId || (o.op !== "board" && !board?.asset);
    boardId ??= crypto.randomUUID();
    if (o.op === "create" || o.op === "board") {
      const n = blank
        ? createGraphNode("combine", ...at())
        : createGraphNode("transform", ...at());
      if (n.kind === "transform") {
        n.role = "replacement";
        n.anchorId = boardId;
        g.edges.push({ from: boardId, to: n.id });
      } else n.blankBoardId = boardId;
      n.label = o.name ?? "新方案";
      n.instruction = o.instruction ?? "";
      n.taskNote = o.taskNote;
      g.nodes.push(n);
      focus = { boardId, groupId: n.id };
      continue;
    }
    if (o.op === "clone" || o.op === "applyRecipe") {
      const r =
        o.op === "clone" && group ? recipeOf(p, group).recipe : card?.recipe;
      if (!r) throw Error("缺少方案配方");
      const ids = new Map(
        r.node.nodes.map((n) => [n.id, crypto.randomUUID() as string]),
      );
      for (const old of r.node.nodes) {
        const n = structuredClone(old);
        n.id = ids.get(old.id)!;
        [n.x, n.y] = at();
        if (n.kind === "transform") {
          n.identityId = ids.get(n.identityId ?? "");
          n.anchorId = ids.get(n.anchorId ?? "");
        }
        if (
          old.id === r.groupId &&
          (n.kind === "transform" || n.kind === "combine")
        ) {
          n.label = o.name ?? n.label;
          n.blankBoardId = blank ? boardId : undefined;
          if (n.kind === "transform") {
            n.anchorId = blank ? undefined : boardId;
            if (blank) n.role = "free";
          }
          focus = { boardId, groupId: n.id };
          if (!blank) g.edges.push({ ...r.mainInput, from: boardId, to: n.id });
        }
        g.nodes.push(n);
      }
      for (const e of r.node.edges)
        g.edges.push({
          ...e,
          from: ids.get(e.from)!,
          to: ids.get(e.to)!,
          forPerson: ids.get(e.forPerson ?? ""),
        });
      continue;
    }
    if (!group) throw Error("请先创建方案");
    const to = group.id;
    focus = { boardId, groupId: to };
    if (o.op === "switch") continue;
    if (o.op === "instruction") {
      if (o.instruction === undefined && o.taskNote === undefined)
        throw Error("需要 instruction 或 taskNote");
      if (o.instruction !== undefined) group.node.instruction = o.instruction;
      if (o.taskNote !== undefined) group.node.taskNote = o.taskNote;
      continue;
    }
    if (o.op === "saveRecipe") {
      const r = recipeOf(p, group);
      r.name = o.name ?? r.name;
      p.materials.push(r);
      continue;
    }
    const links = g.edges.filter((e) => e.to === to && e.from !== boardId);
    const edge = links.find((e) => e.from === o.nodeId);
    if (
      o.op === "clear" ||
      o.op === "remove" ||
      o.op === "replace" ||
      o.op === "toggle"
    ) {
      if (o.op === "clear") {
        if (group.node.kind === "transform") group.node.identityId = undefined;
        notes.add("清空方案输入需要审核");
        removed += links.length;
        g.edges = g.edges.filter((e) => !links.includes(e));
        continue;
      }
      if (!edge) throw Error("未找到方案输入 nodeId");
      if (o.op === "toggle") {
        if (o.solo === undefined && o.muted === undefined)
          throw Error("请指定 muted 或 solo");
        if (o.muted !== undefined) edge.muted = o.muted || undefined;
        if (o.solo !== undefined) {
          if (o.solo)
            for (const e of links)
              if (inputLane(g, e) === inputLane(g, edge)) e.solo = undefined;
          edge.solo = o.solo || undefined;
        }
        continue;
      }
      removed++;
      g.edges = g.edges.filter((e) => e !== edge);
      if (o.op === "remove") {
        if (
          group.node.kind === "transform" &&
          group.node.identityId === edge.from
        )
          group.node.identityId = undefined;
        for (const e of links)
          if (e.forPerson === edge.from) e.forPerson = undefined;
        continue;
      }
    }
    const role = o.tag
      ? "character"
      : (o.slot ??
        edge?.slot ??
        (card ? cardSlot(card) : o.text ? "text" : "free"));
    let source: PromptGraphNode | undefined =
      card?.live && g.nodes.find((n) => n.id === card.live!.id);
    if (card?.live && !source) throw Error("节点已删除，请重新检索");
    if (!source) {
      const n = createGraphNode("reference", ...at());
      n.label = (
        o.name ??
        card?.name ??
        o.tag ??
        p.assets.find((a) => a.id === assetId)?.name ??
        o.text ??
        "参考"
      ).slice(0, 200);
      if (o.tag) {
        const character = verified.get(o.tag);
        if (!character && !o.confirmedByUser)
          notes.add("角色标签来源未校验，禁止凭猜测写入：" + o.tag);
        n.source = {
          kind: "character",
          character:
            character ??
            characterReferenceSchema.parse({
              id: o.tag,
              name: o.tag,
              trigger: o.tag,
              source: "manual",
            }),
        };
      } else if (card) {
        if (card.recipe) throw Error("组合配方请使用 applyRecipe");
        Object.assign(n, frozen(card, n));
        if (o.name) n.label = o.name;
      } else if (assetId) n.source = { kind: "image", assetId };
      else if (o.text) n.source = { kind: "text", text: o.text };
      else throw Error("需要 cardId、tag、text 或 assetId");
      g.nodes.push(n);
      source = n;
    }
    if (
      role === "character" &&
      !card &&
      o.text !== undefined &&
      !o.confirmedByUser &&
      !verified.has(o.text.trim())
    )
      notes.add("角色标签来源未校验，禁止凭猜测写入：" + o.text.slice(0, 300));
    if (
      o.forPerson &&
      !group.characters.some((c) => c.edgeFrom === o.forPerson)
    )
      throw Error("绑定的角色不存在");
    if (
      source.kind === "reference" &&
      source.source.kind === "image" &&
      role !== "character" &&
      role !== "text"
    ) {
      const extractor = createGraphNode("transform", ...at());
      extractor.role = role;
      extractor.label = source.label;
      g.nodes.push(extractor);
      g.edges.push({ from: source.id, to: extractor.id });
      source = extractor;
    }
    if (
      o.op === "replace" &&
      edge &&
      group.node.kind === "transform" &&
      group.node.identityId === edge.from
    )
      group.node.identityId = source.id;
    if (o.op === "replace" && edge)
      for (const e of links)
        if (e.forPerson === edge.from) e.forPerson = source.id;
    g.edges.push({
      ...(o.op === "replace" ? edge : {}),
      from: source.id,
      to,
      forPerson: o.forPerson ?? edge?.forPerson,
      replaceTarget: o.replaceTarget ?? edge?.replaceTarget,
      slot: role === "text" ? undefined : role,
      purpose: role === "character" ? "identity" : "context",
    });
  }
  promptGraphSchema.parse(g);
  const problem = graphProblem(g);
  if (problem) throw Error(problem);
  if (removed > 2) notes.add("批量移除超过两项，需要审核");
  const added = p.assets.slice(before.assets.length);
  if (added.length) commands.push({ kind: "add", assets: added, nodes: [] });
  if (ops.length) commands.push({ kind: "prompt-graph", graph: g });
  if (p.materials.length !== before.materials.length)
    commands.push({ kind: "materials", materials: p.materials });
  return { commands, notes: [...notes], focus, removed };
}
