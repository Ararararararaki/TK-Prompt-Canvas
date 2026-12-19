import { characterReferenceSchema, materialSchema } from "../shared/model";
import { expect, test } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { emptyProject, referencedAssetIds, type Asset } from "../shared/model";
import {
  createGraphNode,
  enabledGraphInputs,
  graphReplacementInputs,
  graphTask,
} from "../shared/prompt-graph";
import {
  boundCaption,
  directionOf,
  suppliedTag,
} from "../shared/person-binding";
import { useStore } from "../src/core/store";
import { setGraphInputMuted, toggleGraphSolo } from "../src/core/prompt-graph";
import {
  addBlankGroup,
  clonePuzzleGroupToImage,
  detachSourceFromPuzzleGroup,
  projectPuzzleWorkspace,
  swapPuzzleBoardImage,
} from "../src/core/graph-puzzle";
import {
  newMaterial,
  nodeCards,
  presetCard,
  attachCards,
  storeCard,
  swapForCard,
  recipeOf,
  applyRecipe,
} from "../src/core/stage-materials";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { PersonalLibrary } from "../electron/personal-library";

const state = () => useStore.getState();
const project = () => state().project;
const graph = () => project().promptGraph;
const fresh = () => state().load(emptyProject(), null);
const photo: Asset = {
  id: "picture",
  name: "cover",
  path: "D:/fixture/photo.jpg",
  width: 1200,
  height: 800,
  hash: "e".repeat(64),
  bytes: 777,
  modified: 100,
  managed: false,
};
const left = {
  index: 2,
  name: "甲",
  target: "画面左边穿黑外套的人",
  tag: "alpha_(series)",
};
const right = { index: 1, name: "乙", target: "右侧", tag: "beta_(series)" };
const people = [right, left];
const a = {
  identityIndex: 2,
  side: "left",
  description: "alpha_(series), silver hair, leaning forward",
};
const b = {
  identityIndex: 1,
  side: "right",
  description: "beta_(series), red hair, standing behind the chair",
};
const reply = (...rows: (typeof a)[]) =>
  JSON.stringify({ people: rows, scene: "A desk under a skylight." });

test("viewer-relative targets survive reversed response order and keep imperfect replies", () => {
  expect(directionOf(left)).toBe("left");
  expect(directionOf({ ...left, target: "左手拿花的人" })).toBe("");
  expect(suppliedTag("alpha_(series), silver hair")).toBe(left.tag);
  expect(suppliedTag("alpha_(series), beta_(series)")).toBeUndefined();
  expect(boundCaption(reply(a, b), people)).toMatch(
    /^On the right of the frame, beta.*On the left of the frame, alpha/,
  );
  for (const raw of [
    reply(a),
    reply(a, a),
    reply(a, { ...b, side: "left" }),
    reply(a, { ...b, description: a.description }),
    reply(a, { ...b, description: b.description + " on the left" }),
    "no JSON",
  ]) {
    expect(boundCaption(raw, people).length).toBeGreaterThan(0);
  }
});
test("positioned descriptions keep other people's directions and ordinary text", () => {
  const words = "looking at the person on the left while holding a notebook";
  expect(boundCaption(reply({...b,description:words},a), people)).toContain(words);
  for(const raw of ["好","text","{incomplete", "x".repeat(23000)])
    expect(boundCaption(raw,people)).toEqual(raw);
});
test("each nonempty reply returns directly with no extra model call" , async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-bind-"));
  const answers: string[] = [];
  const prompts: string[] = [];
  const service = new AiService(
    root,
    root,
    new AssetRegistry(root),
    { get: async () => "", set: async () => {} },
    {
      visionFactory: () => ({
        stop() {},
        async call<T>(_op: string, data: unknown) {
          prompts.push(JSON.stringify(data));
          return { text: answers.shift(), model: "fixture" } as T;
        },
      }),
    },
  );
  try {
    await service.saveConfig({
      ...(await service.config()),
      transport: "api",
      provider: "fixture",
      model: "fixture",
    });
    const input = (text: string) => ({
      ...createGraphNode("reference", 0, 0),
      source: { kind: "text" as const, text },
    });
    const p = emptyProject(),
      one = input(right.tag + ", red hair"),
      two = input(left.tag + ", silver hair");
    const g = {
      ...createGraphNode("transform", 100, 0),
      instruction: "Keep the pose",
      taskNote: "Both people are adjusting collars",
      promptOptions: { correctBindings: true, wd14: false },
    };
    p.promptGraph = {
      nodes: [one, two, g],
      edges: [one, two].map((n, i) => ({
        from: n.id,
        to: g.id,
        slot: "character",
        purpose: "identity",
        replaceTarget: people[i].target,
      })),
    };
    const wrong = reply({ ...a, side: "right" }, b);
    for (const answer of [wrong, reply(a,b), "正文", "x".repeat(23000), "A person as in the reference."]) {
      answers.push(answer);
      const output = await service.runPromptGraphNode(p,g.id);
      expect(output).toMatchObject({text:boundCaption(answer,people)});
    }
    expect(prompts[0]).toContain(g.taskNote);
    expect(prompts).toHaveLength(5);

    // Verify actual model payloads too: selected subjects are reindexed without
    // ever sending inactive identities or the wardrobe assigned to them.
    const hidden = input("hidden-only purple velvet coat");
    const visible = input("visible-only garden");
    p.promptGraph = {
      nodes: [one, two, hidden, visible, g],
      edges: [
        { ...p.promptGraph.edges[0], muted: true },
        p.promptGraph.edges[1],
        { from: hidden.id, to: g.id, slot: "clothes", forPerson: one.id },
        { from: visible.id, to: g.id, slot: "background" },
      ],
    };
    answers.push(reply({ ...a, identityIndex: 1 }));
    expect(await service.runPromptGraphNode(p, g.id)).toMatchObject({
      text: expect.stringContaining("On the left of the frame, alpha"),
    });
    expect(prompts[5]).not.toContain("beta_(series)");
    expect(prompts[5]).not.toContain("hidden-only");
    expect(prompts[5]).toContain("visible-only garden");
    expect(prompts[5]).toContain("silver hair");
    expect(prompts).toHaveLength(6);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("multiple slots share snapshots, selective sync, replace and undo retain person scope and points", () => {
  fresh();
  const { groupId } = addBlankGroup();
  const card = {
    ...newMaterial(),
    name: "甲",
    text: "silver hair",
    assetId: photo.id,
  };
  expect(storeCard(card, photo)).toBe(true);
  expect(attachCards([card], [groupId], "character", "左侧")).toBe(true);
  expect(attachCards([card], [groupId], "background")).toBe(true);
  expect(attachCards([card], [groupId], "background")).toBe(false);
  const old = graph().edges[0].from;
  const linked = {
    ...graph(),
    edges: graph().edges.map((e) =>
      e.slot === "character"
        ? { ...e, point: [0.2, 0.3] as [number, number] }
        : { ...e, forPerson: old },
    ),
  };
  state().command({ kind: "prompt-graph", graph: linked });
  expect(
    graphTask(project(), groupId)?.inputs.every((i) => i.kind === "text"),
  ).toBe(true);
  const signature = graphTask(project(), groupId)?.signature;
  const blank = addBlankGroup();
  const copy = clonePuzzleGroupToImage(groupId, blank.boardId)!;
  expect(copy).toBeTruthy();
  expect(graph().edges.find((e) => e.to === copy)?.point).toBeUndefined();
  const changed = { ...card, text: "auburn hair", imageInput: true };
  expect(storeCard(changed, undefined, false, [copy])).toBe(true);
  expect(graphTask(project(), copy)?.inputs[0]).toMatchObject({
    kind: "image",
    text: "auburn hair",
  });
  expect(graphTask(project(), groupId)?.signature).toBe(signature);
  const changedInput = graph().edges.find(
    (e) => e.to === copy && e.slot === "character",
  )!.from;
  expect(
    graph().edges.find((e) => e.to === copy && e.slot === "background")!
      .forPerson,
  ).toBe(changedInput);
  state().undo();
  expect(project().materials[0].text).toBe(card.text);
  expect(
    swapForCard(old, { ...card, id: "other", name: "乙" }, [groupId]),
  ).toBe(1);
  const scope = graph().edges.filter((e) => e.to === groupId);
  expect(scope[0].point).toEqual([0.2, 0.3]);
  expect(scope[1].forPerson).toBe(scope[0].from);
  expect(scope[0].from).not.toBe(old);
  state().undo();
  expect(graphTask(project(), groupId)?.signature).toBe(signature);
  expect(detachSourceFromPuzzleGroup(groupId, old)).toBe(true);
  expect(enabledGraphInputs(graph(), groupId)).toHaveLength(0);
});

test("per-use mute retains the full cast and original, respects other groups and survives a stored combination", () => {
  fresh();
  const original = {
    ...createGraphNode("reference", 0, 0),
    source: { kind: "image" as const, assetId: photo.id },
  };
  const swap = {
    ...createGraphNode("transform", 300, 0),
    role: "replacement" as const,
    anchorId: original.id,
  };
  const actor = {
    ...createGraphNode("reference", 0, 200),
    source: { kind: "text" as const, text: "orange jacket" },
  };
  const helper = {
    ...createGraphNode("transform", 300, 200),
    role: "clothes" as const,
  };
  const p = emptyProject();
  p.assets = [photo];
  p.promptGraph = {
    nodes: [original, swap, actor, helper],
    edges: [
      { from: original.id, to: swap.id },
      // Legacy untyped text wires were implicitly characters.
      { from: actor.id, to: swap.id, point: [0.15, 0.45] },
      {
        from: helper.id,
        to: swap.id,
        purpose: "context",
        slot: "clothes",
        forPerson: actor.id,
      },
    ],
  };
  state().load(p, null);
  const clone = clonePuzzleGroupToImage(swap.id, original.id)!;
  const group = () =>
    projectPuzzleWorkspace(project()).boards[0].groups.find(
      (g) => g.id === swap.id,
    )!;
  expect(group().characters).toHaveLength(1);
  expect(graphTask(project(), swap.id)).toBeNull(); // unattached extractor blocks an enabled group
  setGraphInputMuted(actor.id, swap.id, true);
  expect(enabledGraphInputs(graph(), swap.id)).toEqual([original.id]);
  expect(enabledGraphInputs(graph(), clone)).toEqual([
    original.id,
    actor.id,
    helper.id,
  ]);
  expect(graphTask(project(), swap.id)?.inputs).toHaveLength(1);
  expect(graphReplacementInputs(graph(), swap)).toBeNull();
  expect(group().problem).toBeNull();
  expect(group().characters[0]).toMatchObject({
    disabled: true,
    edge: { point: [0.15, 0.45] },
  });
  expect(group().references[0].disabled).toBe(true);
  const saved = recipeOf(project(), group());
  const duplicate = applyRecipe(saved, original.id)!;
  expect(enabledGraphInputs(graph(), duplicate.id)).toEqual([original.id]);
  setGraphInputMuted(helper.id, swap.id, true);
  setGraphInputMuted(actor.id, swap.id, false);
  expect(enabledGraphInputs(graph(), swap.id)).toEqual([original.id, actor.id]);
  expect(
    graphReplacementInputs(graph(), swap)?.identities.map((n) => n.id),
  ).toEqual([actor.id]);
  expect(group().references[0].disabled).toBe(true);
  expect(group().characters[0].edge.point).toEqual([0.15, 0.45]);
  state().undo();
  expect(enabledGraphInputs(graph(), swap.id)).toEqual([original.id]);
  state().redo();
  expect(enabledGraphInputs(graph(), swap.id)).toEqual([original.id, actor.id]);
});

test("solo isolates one lane without changing stored switches, supports undo and restores mixed input sets",()=>{
  fresh();
  const {groupId}=addBlankGroup();
  for(const [slot,text] of [["background","mountain"],["background","lake"],["background","sea"],["light","sun"]] as const){
    attachCards([{...newMaterial(),name:text,text}],[groupId],slot);
  }
  const [a,b,c,d]=graph().edges.map(e=>e.from);
  const active=()=>enabledGraphInputs(graph(),groupId);
  setGraphInputMuted(b,groupId,true);
  expect(active()).toEqual([a,c,d]);
  toggleGraphSolo(b,groupId);
  expect(active()).toEqual([b,d]);
  toggleGraphSolo(a,groupId);
  expect(active()).toEqual([a,d]);
  state().undo();
  expect(active()).toEqual([b,d]);
  toggleGraphSolo(b,groupId);
  expect(active()).toEqual([a,c,d]);
});

test("muting an aspect invalidates previous outputs, restoring it reuses an exact match", () => {
  fresh();
  const { groupId } = addBlankGroup();
  attachCards(
    [{ ...newMaterial(), name: "actor", text: "silver hair" }],
    [groupId],
    "character",
  );
  attachCards(
    [{ ...newMaterial(), name: "pose", text: "folded arms" }],
    [groupId],
    "action",
  );
  const [actor, pose] = graph().edges;
  const sig = graphTask(project(), groupId)!.signature;
  state().command({
    kind: "prompt-graph",
    graph: {
      ...graph(),
      nodes: graph().nodes.map((n) =>
        n.id === groupId
          ? { ...n, result: { text: "old caption", signature: sig } }
          : n,
      ),
    },
  });
  const group = () => projectPuzzleWorkspace(project()).boards[0].groups[0];
  expect(group().text).toBe("old caption");
  setGraphInputMuted(pose.from, groupId, true);
  expect(group().status).toBe("stale");
  expect(group().text).toBe("");
  expect(graphTask(project(), groupId)?.inputs).toEqual([
    { kind: "text", text: "silver hair" },
  ]);
  setGraphInputMuted(actor.from, groupId, true);
  expect(group().problem).toContain("启用");
  expect(graphTask(project(), groupId)).toBeNull();
  setGraphInputMuted(actor.from, groupId, false);
  setGraphInputMuted(pose.from, groupId, false);
  expect(group().text).toBe("old caption");
});

test("combinations omit original and temporary note, retain disabled modules and copy on a blank board", () => {
  fresh();
  const blank = addBlankGroup();
  expect(swapPuzzleBoardImage(blank.boardId, photo)).toBe(true);
  const actor = { ...newMaterial(), name: "甲", text: "actor" };
  const coat = { ...newMaterial(), name: "外套", text: "blue coat" };
  for (const c of [actor, coat]) storeCard(c);
  attachCards([actor], [blank.groupId], "character", "左侧");
  attachCards([coat], [blank.groupId], "clothes");
  const person = graph().edges.find((e) => e.slot === "character")!.from;
  state().command({
    kind: "prompt-graph",
    graph: {
      nodes: graph().nodes.map((n) =>
        n.id === blank.groupId
          ? {
              ...n,
              instruction: "default",
              taskNote: "once",
              mutedSlots: ["character"],
            }
          : n,
      ),
      edges: graph().edges.map((e) =>
        e.slot === "clothes" ? { ...e, forPerson: person } : e,
      ),
    },
  });
  expect(enabledGraphInputs(graph(), blank.groupId)).toEqual([blank.boardId]);
  const group = projectPuzzleWorkspace(project()).boards[0].groups[0];
  expect(graphReplacementInputs(graph(), group.node)).toBe(null);
  const recipe = recipeOf(project(), group);
  expect(JSON.stringify(recipe)).not.toContain("once");
  expect(recipe.recipe!.node.nodes.some((n) => n.id === blank.boardId)).toBe(
    false,
  );
  fresh();
  const next = applyRecipe(recipe)!;
  expect(projectPuzzleWorkspace(project()).boards).toHaveLength(1);
  expect(graph().nodes.find((n) => n.id === next.id)).toMatchObject({
    instruction: "default",
    mutedSlots: ["character"],
  });
  expect(enabledGraphInputs(graph(), next.id)).toHaveLength(0);
});
test("text workflow nodes switch cover evidence on and off without changing the text source", () => {
  fresh();
  const { groupId } = addBlankGroup();
  const src = {
    ...createGraphNode("reference", 0, 0),
    label: "角色",
    source: { kind: "text" as const, text: "brown eyes" },
  };
  state().command({
    kind: "prompt-graph",
    graph: {
      nodes: [src, ...graph().nodes],
      edges: [{ from: src.id, to: groupId, purpose: "identity" }],
    },
  });
  const live = { ...nodeCards(project())[0], assetId: photo.id };
  expect(storeCard(live, photo)).toBe(true);
  expect(referencedAssetIds(project()).has(photo.id)).toBe(true);
  expect(graphTask(project(), groupId)!.inputs[0].kind).toBe("text");
  expect(storeCard({ ...live, imageInput: true })).toBe(true);
  expect(graphTask(project(), groupId)!.inputs[0]).toMatchObject({
    kind: "image",
    text: "brown eyes",
  });
  expect(storeCard(live)).toBe(true);
  expect(graphTask(project(), groupId)!.inputs[0].kind).toBe("text");
});
test("concurrent personal saves survive restart and missing originals and do not duplicate unchanged covers", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-library-"));
  try {
    const file = path.join(root, "original.png");
    await sharp({
      create: { width: 12, height: 12, channels: 3, background: "#001122" },
    })
      .png()
      .toFile(file);
    const registry = new AssetRegistry(root),
      library = new PersonalLibrary(registry);
    const asset = await registry.register(file);
    const card = { ...newMaterial(), name: "甲", text: "A", assetId: asset.id };
    await Promise.all([
      library.save(card),
      library.save({ ...newMaterial(), name: "乙", text: "B" }),
    ]);
    await fs.unlink(file);
    const reopened = new PersonalLibrary(new AssetRegistry(root));
    const rows = await reopened.list();
    expect(rows).toHaveLength(2);
    const copy = rows.find((r) => r.card.id === card.id)!;
    expect(copy.card.assetId).not.toBe(asset.id);
    await reopened.save({ ...copy.card, name: "新名" });
    expect((await reopened.list())[0].card.assetId).toBe(copy.card.assetId);
    await expect(
      reopened.save({ ...card, assetId: "missing" }),
    ).rejects.toThrow();
    expect(await reopened.list()).toHaveLength(2);
    await reopened.remove(card.id);
    expect(await reopened.list()).toHaveLength(1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("个人库并发转存去重、编辑后独立、用途变更及失败恢复", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-import-"));
  try {
    const library = new PersonalLibrary(new AssetRegistry(root));
    const card = { ...newMaterial(), name: "搭配", text: "river", categories: ["背景"] };
    expect(await Promise.all([library.importCard(card), library.importCard({...card,id:crypto.randomUUID()})])).toEqual([true,false]);
    const saved = (await library.list())[0].card;
    expect(saved.id).not.toBe(card.id);
    await library.save({...saved,starred:true});
    expect(await library.importCard(card)).toBe(false);
    await library.save({...saved,text:"sea"});
    expect(await library.importCard(card)).toBe(true);
    await expect(library.importCard({...card,assetId:"missing"})).rejects.toThrow();
    expect(await library.importCard({...card,categories:["光影"]})).toBe(true);
    const reopened = new PersonalLibrary(new AssetRegistry(root));
    expect((await reopened.list()).map(row=>row.card.text)).toEqual(["river","river","sea"]);
    expect(await reopened.importCard(card)).toBe(false);
  } finally {
    await fs.rm(root,{recursive:true,force:true});
  }
});

test("人物预设保存为跨项目可复用的组合并保留位置", () => {
  fresh();
  const character = characterReferenceSchema.parse({id:"sample_a",name:"A",source:"manual"});
  const card = presetCard({kind:"character-group", group:{id:"demo",name:"test",members:[{character,replaceTarget:"右侧"}]}});
  const saved = materialSchema.parse(card);
  expect(applyRecipe(saved)).toBeTruthy();
  const group = projectPuzzleWorkspace(project()).boards[0].groups[0];
  expect(group.characters[0].replaceTarget).toBe("右侧");
  expect(group.characters[0].character?.id).toBe(character.id);
});

test("人物拖入个人库保留独立封面，旧文字卡补图后不重复且不改变输入", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-cover-"));
  try {
    const file = path.join(root, "preview.png");
    await sharp({create:{width:40,height:60,channels:3,background:"blue"}}).png().toFile(file);
    const character = characterReferenceSchema.parse({id:"sample", name:"Sample", source:"local", thumb:"https://animadex.net/Outputs/test.png"});
    const card = presetCard({kind:"character",character});
    const lib = new PersonalLibrary(new AssetRegistry(root), {preview: async ({thumb}) => {
      expect(thumb).toBe(character.thumb);
      return file;
    }});
    await lib.importCard({...card,characterThumb:undefined,starred:true});
    const before = (await lib.list())[0].card;
    expect(await Promise.all([lib.importCard(card),lib.importCard(card)])).toEqual([true,false]);
    await fs.unlink(file);
    const rows = await new PersonalLibrary(new AssetRegistry(root)).list();
    expect(rows).toHaveLength(1);
    expect(rows[0].card).toMatchObject({...before,assetId:rows[0].assets[0].id,imageInput:false,starred:true});
    expect(rows[0].card).not.toHaveProperty("characterThumb");
    expect((await sharp(rows[0].assets[0].path).metadata()).height).toBe(60);
  } finally {
    await fs.rm(root,{recursive:true,force:true});
  }
});
