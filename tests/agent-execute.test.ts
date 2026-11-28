import { afterEach, expect, test } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AgentService } from "../electron/agent";
import { emptyProject, makeNode, type Project } from "../shared/model";
import { executeBatch, revision, type Command } from "../shared/scene/commands";
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});

test("授权后 execute 走渲染桥、一次一个撤销步、留审计并可预检", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-agent-x-"));
  roots.push(root);
  const service = new AgentService(root, async () => ({ text: "{}" })),
    before = emptyProject(),
    title = makeNode({ kind: "prompt", name: "标题", text: "原本文案" });
  before.nodes.push(title);
  const applied: Command[][] = [],
    bridge = {
      export: async () => ({
        png: "QUJD",
        width: 8,
        height: 8,
        mime: "image/png",
      }),
      apply: async (commands: Command[]) => {
        applied.push(commands);
        // 真实应用由渲染进程的 store.batch 完成；这里用同一命令管道产出结果再发布。
        const after: Project = executeBatch(
          service.status().revision ? before : before,
          commands,
          "agent",
        ).project;
        service.publish(after, []);
      },
    };
  service.configure({ bridge, app: { name: "TK", version: "0.5.0" } });
  service.publish(before, [title.id]);
  // 没有桥时不成立，有桥也必须显式打开。
  expect(service.policy().direct).toBe(false);
  expect(service.setPolicy({ direct: true }).direct).toBe(true);
  const status = await service.start(),
    url = status.url!,
    creds = JSON.parse(service.credentials()) as { token: string },
    headers = {
      Authorization: "Bearer " + creds.token,
      "Content-Type": "application/json",
    };
  try {
    const ops = [{ op: "transform", items: [{ id: title.id, x: 200 }] }],
      body = {
        revision: revision(before),
        summary: "移动标题",
        ops,
        snapshot: true,
      };
    const response = await fetch(url + "/v1/execute", {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
      result = await response.json();
    expect(response.status).toBe(200);
    expect(result.applied).toBe(true);
    expect(result.pending).toBe(false);
    expect(result.commands).toBe(1);
    expect(result.changed).toContain("修改");
    expect(result.snapshot).toMatchObject({
      width: 8,
      height: 8,
      mime: "image/png",
    });
    expect(applied[0][0].kind).toBe("update");
    expect(result.revision).not.toBe(revision(before));

    // 预检：同样的命令只回差异，不再交给渲染进程。
    const preview = await (
      await fetch(url + "/v1/execute", {
        method: "POST",
        headers,
        body: JSON.stringify({
          ...body,
          revision: result.revision,
          ops: [{ op: "transform", items: [{ id: title.id, x: 320 }] }],
          dryRun: true,
        }),
      })
    ).json();
    expect(preview.applied).toBe(false);
    expect(preview.pending).toBe(false);
    expect(preview.diff.changed[0].fields).toContain("x");
    expect(applied).toHaveLength(1);

    // 过期 revision 整批拒绝。
    const stale = await fetch(url + "/v1/execute", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    expect(stale.status).toBe(400);
    expect((await stale.json()).error).toContain("版本");

    const audit = await service.audits(10);
    expect(audit.map((a) => a.status).sort()).toEqual(["applied", "preview"]);
    expect(audit[0].transport).toBe("http");
    const api = await (await fetch(url + "/v1/audit", { headers })).json();
    expect(api).toHaveLength(2);
  } finally {
    await service.stop();
  }
});
