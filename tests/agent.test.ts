import { afterEach, expect, test } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AgentService } from "../electron/agent";
import { emptyProject, makeNode } from "../shared/model";
import { executeBatch, revision } from "../shared/scene/commands";
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});
test("Agent API authenticates, redacts paths, stages diff, rejects stale or filesystem commands", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-agent-"));
  roots.push(root);
  const service = new AgentService(root, async () => ({ text: "{}" }));
  const p = emptyProject(),
    n = makeNode({ kind: "prompt", name: "标题", text: "原文" });
  p.nodes.push(n);
  service.publish(p, [n.id]);
  const status = await service.start(),
    url = status.url!,
    creds = JSON.parse(service.credentials()),
    headers = {
      Authorization: "Bearer " + creds.token,
      "Content-Type": "application/json",
    };
  try {
    expect((await fetch(url + "/v1/scene")).status).toBe(401);
    expect(
      (
        await fetch(url + "/v1/scene", {
          headers: { ...headers, Origin: "https://example.com" },
        })
      ).status,
    ).toBe(403);
    const scene = await (await fetch(url + "/v1/scene", { headers })).json();
    expect(scene.nodes[0].id).toBe(n.id);
    expect(scene.assets).toEqual([]);
    const body = {
      revision: revision(p),
      summary: "移动并改写标题",
      commands: [
        {
          kind: "update",
          updates: [{ id: n.id, patch: { x: 120, text: "新标题" } }],
        },
      ],
    };
    const result = await fetch(url + "/v1/plans", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    expect(result.status).toBe(201);
    const plan = await result.json();
    expect(plan.diff.changed[0].fields).toEqual(["x", "text"]);
    expect(p.nodes[0].x).toBe(0);
    const reviewed = await service.review(plan.id, p);
    const after = executeBatch(p, reviewed.commands, "agent").project;
    expect(after.nodes[0].x).toBe(120);
    expect(after.audit.at(-1)?.actor).toBe("agent");
    await service.decide(plan.id, "applied", revision(after));
    await expect(service.review(plan.id, p)).rejects.toThrow("已处理");
    // 没有渲染桥时 direct 永远不成立：execute 只能落待审计划。
    const caps = await (
      await fetch(url + "/v1/capabilities", { headers })
    ).json();
    expect(caps.version).toBe("canvas-agent/1");
    expect(caps.session.directExecute).toBe(false);
    expect(service.setPolicy({ direct: true }).direct).toBe(false);
    service.publish(after, []);
    await expect(service.stage(body)).rejects.toThrow("版本");
    await expect(
      service.stage({
        ...body,
        revision: revision(after),
        commands: [{ kind: "generation", patch: { seed: 123 } }],
      }),
    ).rejects.toThrow(/不能修改生成配置/);
    expect(
      (await new AgentService(root, async () => ({ text: "{}" })).plans())[0]
        .status,
    ).toBe("applied");
  } finally {
    await service.stop();
  }
});
