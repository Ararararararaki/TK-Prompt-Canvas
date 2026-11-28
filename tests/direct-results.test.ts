import { expect, test } from "vitest";
import { aiConfigSchema } from "../shared/ai";
import type { AiItem, AiJob } from "../shared/ai";
import { connectionSnapshot } from "../shared/ai-connection";
import {
  emptyProject,
  makeNode,
  decodeProject,
  assetSchema,
} from "../shared/model";
import { pendingResults, resultCommands } from "../shared/ai-results";
import { executeBatch } from "../shared/scene/commands";
import { compileScene } from "../shared/moss/adapter";
import { mergeWd14, retainWd14Names } from "../shared/wd14-result";
import { useStore } from "../src/core/store";

function fixture() {
  const p = emptyProject();
  p.canvas = { width: 1024, height: 1024, background: "#ffffff" };
  p.assets = [
    assetSchema.parse({
      id: "asset",
      name: "fixture.jpg",
      path: "D:/read-only.jpg",
      hash: "a".repeat(64),
      width: 400,
      height: 500,
      bytes: 1,
      modified: 1,
    }),
  ];
  p.nodes = [
    makeNode({ id: "left", sourceAssetId: "asset", width: 400, height: 500 }),
    makeNode({
      id: "right",
      sourceAssetId: "asset",
      width: 400,
      height: 500,
      x: 420,
    }),
  ];
  const wd = {
    tags: ["pink_hair", "hoshino_(blue_archive)"],
    characters: ["hoshino_(blue_archive)"],
    model: "wd14",
    crop: [0, 0, 1, 1] as [number, number, number, number],
  };
  const initial: AiItem = {
    id: "initial",
    assetId: "asset",
    nodeId: "left",
    hash: p.assets[0].hash,
    previous: "",
    description: "",
    stage: "wd14",
    wd14: wd,
    tags: wd.tags,
  };
  const final: AiItem = {
    ...initial,
    id: "final",
    stage: "llm",
    description: "hoshino_(blue_archive), Hoshino sits beside the window.",
    tags: wd.tags,
  };
  const job: AiJob = {
    id: "job",
    projectId: p.id,
    revision: "original",
    kind: "vision",
    status: "running",
    total: 1,
    done: 0,
    created: "2026-11-04T01:00:00Z",
    task: "",
    items: [],
    initial: [initial],
    model: "selected-model",
  };
  return { p, job, initial, final };
}
test("OpenCode tasks retain the selected direct transport and session header", () => {
  const c = aiConfigSchema.parse({
    provider: "opencode-go",
    model: "deepseek-v4.1-flash",
    transport: "api",
    sessionHeader: "x-opencode-session",
  });
  const frozen = connectionSnapshot(c);
  c.model = "";
  expect(frozen).toMatchObject({
    transport: "api",
    model: "deepseek-v4.1-flash",
    sessionHeader: "x-opencode-session",
  });
});
test("WD14 initial result arrives before final, persists, and final compile needs no global style", () => {
  let { p, job, final } = fixture();
  let plan = pendingResults(p, [job]);
  p = executeBatch(
    p,
    plan.entries.flatMap((e) => resultCommands(p, e.job, e.items)),
    "system",
  ).project;
  p.workspace.aiConsumed = plan.consumed;
  expect(p.nodes[0].analysis?.wd14?.tags).toContain("pink_hair");
  expect(p.nodes[0].description).toBe("");
  job.items = [final];
  job.status = "completed";
  plan = pendingResults(p, [job]);
  p = executeBatch(
    p,
    plan.entries.flatMap((e) => resultCommands(p, e.job, e.items)),
    "system",
  ).project;
  p.workspace.aiConsumed = plan.consumed;
  expect(p.nodes[0].description).toBe(final.description);
  expect(p.nodes[1].description).toBe("");
  p.nodes[1].description = "A chair beside the desk.";
  const result = compileScene(p, { clip: true });
  expect(result.prompt).toContain("Hoshino");
  expect(p.prompt).toBe("");
  const reopened = decodeProject(JSON.parse(JSON.stringify(p)));
  expect(reopened.nodes[0].analysis?.wd14?.tags).toContain("pink_hair");
  expect(pendingResults(reopened, [job]).entries).toHaveLength(0);
});
test("Automatic writes are undoable once and polling never redoes them; manual edits and crop changes are protected", () => {
  const { p, job, final } = fixture();
  job.items = [final];
  useStore.getState().load(p, null);
  const plan = pendingResults(p, [job]);
  expect(
    useStore.getState().batch(
      plan.entries.flatMap((e) => resultCommands(p, e.job, e.items)),
      "system",
    ),
  ).toBe(true);
  useStore.getState().workspace({ aiConsumed: plan.consumed });
  useStore.getState().undo();
  expect(useStore.getState().project.nodes[0].description).toBe("");
  expect(
    pendingResults(useStore.getState().project, [job]).entries,
  ).toHaveLength(0);
  p.nodes[0].description = "My edit while waiting";
  expect(
    pendingResults(p, [job])
      .entries.flatMap((e) => e.items)
      .some((i) => i.id === final.id),
  ).toBe(false);
  p.nodes[0].description = "";
  p.nodes[0].crop = [0, 0, 0.5, 1];
  final.targetCrop = [0, 0, 1, 1];
  expect(
    pendingResults(p, [job])
      .entries.flatMap((e) => e.items)
      .some((i) => i.id === final.id),
  ).toBe(false);
});
test("Newest results win, initial tags require an explicit reason for omission, canonical identity remains", () => {
  const { p, job, final } = fixture();
  job.items = [final];
  const newer = {
    ...job,
    id: "new",
    created: "2026-11-04T02:00:00Z",
    initial: [],
    items: [{ ...final, id: "new-final", description: "New caption" }],
  };
  const plan = pendingResults(p, [job, newer]);
  expect(
    plan.entries
      .flatMap((e) => e.items)
      .filter((i) => i.stage === "llm")
      .map((i) => i.id),
  ).toEqual(["new-final"]);
  const wd = final.wd14!;
  const tags = mergeWd14(
    wd,
    [],
    ["sitting"],
    [{ tag: "pink_hair", reason: "The visible hair is blue" }],
  );
  expect(tags).toEqual(["hoshino_(blue_archive)", "sitting"]);
  expect(retainWd14Names("A girl sits.", wd.characters, tags)).toContain(
    "hoshino_(blue_archive)",
  );
});
test("A large direct batch is compacted within the command transaction limit", () => {
  const { p, job, final } = fixture();
  p.nodes = [];
  job.initial = [];
  job.items = Array.from({ length: 350 }, (_, i) => {
    const id = `node-${i}`;
    p.nodes.push(
      makeNode({ id, sourceAssetId: "asset", width: 40, height: 50 }),
    );
    return { ...final, nodeId: id, id: `result-${i}` };
  });
  const commands = resultCommands(p, job, job.items);
  expect(commands.length).toBe(2);
  const next = executeBatch(p, commands).project;
  expect(next.nodes.every((n) => n.description === final.description)).toBe(
    true,
  );
});
