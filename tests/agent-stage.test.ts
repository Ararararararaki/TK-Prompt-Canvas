import { test, expect, onTestFinished } from "vitest";
import { mkdtemp, rm, access } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { AgentService } from "../electron/agent";
import {
  assetMetadataSchema,
  emptyProject,
  characterReferenceSchema,
  type Project,
} from "../shared/model";
import { newMaterial } from "../shared/agent/projection";
import { revision, executeBatch } from "../shared/scene/commands";

async function setup(localRoles = false) {
  const root = await mkdtemp(path.join(os.tmpdir(), "tk-stage-"));
  let p = emptyProject();
  const history: Project[] = [];
  let installed = false;
  let attempts = 0;
  const service = new AgentService(root, async () => ({ text: "" }));
  onTestFinished(async () => {
    await service.stop();
    await rm(root, { recursive: true, force: true });
  });
  const character = characterReferenceSchema.parse({
    id: "real",
    trigger: "verified",
    name: "角色",
    source: "local",
  });
  const card = { ...newMaterial(), name: "光线", text: "光线" };
  p.materials.push(card);
  const role = (name: string) => ({
    ...newMaterial(),
    categories: ["角色"],
    name,
    text: name,
  });
  if (localRoles) p.materials.push(role("项目角色"));
  service.configure({
    bridge: {
      export: async () => ({ png: "", width: 1, height: 1 }),
      apply: async (commands) => {
        history.push(p);
        p = executeBatch(p, commands, "agent").project;
        service.publish(p, []);
      },
    },
    services: {
      personal: async () => [
        { card: localRoles ? role("个人角色") : card, assets: [] },
      ],
      illustrations: async () => (installed ? [{ card, assets: [] }] : []),
      objects: async () => ({
        items: installed
          ? [
              {
                name: "光线",
                key: "light",
                libraryId: "mock",
                metadata: assetMetadataSchema.parse({ tags: ["光源"] }),
              },
            ]
          : [],
        libraries: [],
        errors: [],
      }),
      object: async () => {
        throw Error();
      },
      characters: async () => ({
        results: [character],
        status: "ready",
        messages: [],
      }),
      gallery: async () => ({
        items: [{ key: "key", name: "图", tags: [], width: 12, height: 12 }],
        next: null,
      }),
      importImage: async (key) => ({
        id: key,
        name: "图",
        width: 12,
        height: 12,
        path: "fixture.png",
        hash: "a".repeat(64),
        managed: true,
        bytes: 123,
        modified: 1,
      }),
      run: async () => {
        if (!attempts++) throw Error("模型未就绪");
        return { text: "生成完成", model: "fixture" };
      },
    },
  });
  service.publish(p, []);
  service.setPolicy({ direct: true });
  await service.start();
  const post = async (route: string, input: object) =>
    (
      await fetch(service.status().url + "/v1/" + route, {
        method: "POST",
        body: JSON.stringify({ revision: revision(p), ...input }),
        headers: {
          Authorization: "Bearer " + JSON.parse(service.credentials()).token,
        },
      })
    ).json();
  const execute = (...ops: object[]) => post("stage/execute", { ops });
  return {
    service,
    history,
    post,
    execute,
    project: () => p,
    install: () => {
      installed = true;
    },
    undo: () => {
      p = history.pop()!;
      service.publish(p, []);
    },
  };
}

test("本地角色卡可直接挂载和替换，手写同名文本仍须校验", async () => {
  const { post, execute, service } = await setup(true);
  const { results } = await post("assets/search", { slot: "character" });
  const [material, personal] = results;
  expect(material.cardId).toMatch(/^material:/);
  expect(personal.cardId).toMatch(/^personal:/);
  expect(
    await execute({ op: "create" }, { op: "attach", cardId: material.cardId }),
  ).toMatchObject({ applied: true, pending: false, notes: [] });
  const input = () => service.puzzle.state().boards[0].groups[0].cards[0];
  expect(input().slot).toBe("character");
  expect(
    await execute({
      op: "replace",
      nodeId: input().nodeId,
      cardId: personal.cardId,
    }),
  ).toMatchObject({ applied: true, pending: false, notes: [] });
  expect(input().name).toBe("个人角色");
  expect(
    (await execute({ op: "attach", slot: "character", text: "个人角色" }))
      .pending,
  ).toBe(true);
  expect(
    (await execute({ op: "attach", cardId: "personal:missing" })).error,
  ).toContain("重新检索");
});

test("画廊重复导入不写历史，已有图片仍可挂上舞台", async () => {
  const { post, history, project } = await setup();
  const first = await post("gallery/import", { id: "key" });
  expect(first.applied).toBe(true);
  expect(await post("gallery/import", { id: "key" })).toEqual({
    ok: true,
    applied: false,
    pending: false,
    revision: first.revision,
    commands: 0,
    notes: ["图片已在项目资产中"],
    assetId: first.assetId,
  });
  expect(history).toHaveLength(1);
  expect(
    (await post("gallery/import", { id: "key", mount: "board" })).applied,
  ).toBe(true);
  expect(project().assets).toHaveLength(1);
  expect(history).toHaveLength(2);
});

test("退出时同步清理连接文件，重复停止安全", async () => {
  const { service } = await setup();
  const file = path.join(service.root, "agent", "connection.json");
  await access(file);
  const stopped = service.stop();
  await expect(access(file)).rejects.toMatchObject({ code: "ENOENT" });
  await stopped;
  await service.stop();
});

test("拼图事务、五源检索、会话验证、画廊与锁", async () => {
  const { service, history, post, execute, project, install, undo } =
    await setup();
  const p = project();
  const initial = revision(p);
  expect(
    (
      await execute(
        { op: "create" },
        { op: "attach", text: "光线" },
        { op: "saveRecipe" },
      )
    ).applied,
  ).toBe(true);
  expect(history.length).toBe(1);
  expect(
    (
      await post("stage/execute", {
        revision: initial,
        ops: [{ op: "create" }],
      })
    ).error,
  ).toContain("版本");
  const hits = await post("assets/search", { query: "光线" });
  expect(hits.results.map((h: { sourceKind: string }) => h.sourceKind)).toEqual(
    ["node", "material", "personal"],
  );
  install();
  const all = await post("assets/search", { query: "光线" });
  expect(all.results.map((r: { sourceKind: string }) => r.sourceKind)).toEqual([
    "node",
    "material",
    "personal",
    "safebooru",
    "object",
  ]);
  const attach = { op: "attach", tag: "verified" };
  expect((await execute(attach)).notes.join("")).toContain("来源未校验");
  expect(history.length).toBe(1);
  await post("characters/search", { query: "real" });
  expect((await execute(attach)).applied).toBe(true);
  expect((await execute({ op: "clear" })).pending).toBe(true);
  const page = await post("gallery/search", {
    source: "fixture",
    query: "图",
  });
  const result = await post("gallery/import", {
    id: page.items[0].id,
    mount: "board",
  });
  expect(result.applied, JSON.stringify(result)).toBe(true);
  expect(project().assets.length).toBe(1);
  expect((await post("stage/run", {})).error).toContain("允许");
  undo();
  expect(project().assets.length).toBe(0);
  expect(service.puzzle.state().boards.length).toBe(1);
  service.setPolicy({ allowStageRun: true });
  expect((await post("stage/run", {})).error).toContain("模型未就绪");
  expect((await post("stage/run", {})).text).toBe("生成完成");
  expect(service.puzzle.state().boards[0].groups[0].result).toBe("生成完成");
  const first = service.puzzle.state().boards[0].groups[0];
  expect(
    (
      await execute(
        { op: "toggle", nodeId: first.cards[0].nodeId, muted: true },
        { op: "instruction", instruction: "调整构图" },
      )
    ).applied,
  ).toBe(true);
  expect(service.puzzle.state().boards[0].groups[0].cards[0].muted).toBe(true);
  expect(
    (
      await execute({
        op: "replace",
        nodeId: first.cards[1].nodeId,
        text: "更换光线",
      })
    ).applied,
  ).toBe(true);
  expect(
    (await execute({ op: "applyRecipe", cardId: project().materials[1].id }))
      .applied,
  ).toBe(true);
  expect(service.puzzle.state().boards[0].groups.length).toBe(2);
  expect(
    (await execute({ op: "attach", text: "二" }, { op: "attach", text: "三" }))
      .applied,
  ).toBe(true);
  const inputs = service.puzzle.state().boards[0].groups[1].cards;
  expect(
    (await execute(...inputs.map(({ nodeId }) => ({ op: "remove", nodeId }))))
      .pending,
  ).toBe(true);
  service.setPolicy({ allowDelete: false });
  expect(
    (await execute({ op: "remove", nodeId: inputs[0].nodeId })).error,
  ).toContain("禁止");
  const parallel = await Promise.all(
    ["甲", "乙"].map((instruction) =>
      execute({ op: "instruction", instruction }),
    ),
  );
  expect(parallel.filter((r) => r.applied)).toHaveLength(1);
  expect(parallel.filter((r) => r.error?.includes("版本"))).toHaveLength(1);
  await service.stop();
  await service.start();
  expect((await execute(attach)).pending).toBe(true);
  expect(
    (await post("assets/search", { query: "verified", slot: "character" }))
      .results[0].tag,
  ).toBe("verified");
  expect((await execute(attach)).applied).toBe(true);
});
