import { test, expect, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { PythonWorker } from "../electron/python";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { emptyProject, makeNode } from "../shared/model";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Frame = { status?: number; body: unknown };

function sse(res: http.ServerResponse, frames: unknown[]) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const frame of frames) res.write(`data: ${JSON.stringify(frame)}\n\n`);
  res.end();
}

/**
 * Emulates the DSH host annotate bridge: status / models / run (SSE).
 * `mode` drives the failure branches so the client-side mapping is exercised.
 */
async function bridgeServer(
  mode: "ok" | "unauthorized" | "error" | "noend" | "legacy",
) {
  const seen: { runs: any[] } = { runs: [] };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/tk-annotate/status") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          service: "tk-annotate-bridge",
          version: "0.2.4",
          providers: [
            { id: "workbuddy", name: "WorkBuddy" },
            { id: "opencode-go", name: "Opencode Go" },
          ],
          tokenRequired: false,
        }),
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/tk-annotate/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          provider: url.searchParams.get("provider"),
          models: [
            {
              id: "deepseek-v4.1-flash",
              name: "DeepSeek V4.1 Flash",
              reasoning: [{ id: "low", label: "Low" }],
            },
          ],
        }),
      );
      return;
    }
    const agent = url.pathname === "/tk-annotate/agent";
    if (agent && mode === "legacy") {
      res.writeHead(404).end();
      return;
    }
    if (agent && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ conversationStorage: "memory" }));
      return;
    }
    if (
      req.method === "POST" &&
      (agent || url.pathname === "/tk-annotate/run")
    ) {
      let raw = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        raw += chunk;
        if (raw.length > 32 * 1024 * 1024) req.destroy();
      });
      req.on("end", () => {
        seen.runs.push(JSON.parse(raw || "{}"));
        if (mode === "unauthorized") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end("{}");
          return;
        }
        if (mode === "error") {
          sse(res, [{ error: "provider rejected the image" }]);
          return;
        }
        if (mode === "noend") {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          res.write(`data: ${JSON.stringify({ delta: "半截" })}\n\n`);
          res.end();
          return;
        }
        sse(res, [
          { delta: "绿发" },
          { delta: "少女" },
          { done: true, ...(agent ? { mode: "agent" } : {}), chars: 2 },
        ]);
      });
      return;
    }
    res.writeHead(404);
    res.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const IMAGE = {
  mediaType: "image/jpeg",
  data: Buffer.from("fake-jpeg").toString("base64"),
  name: "source.jpg",
};

test("Static OpenCode directly sends images with an opaque session header", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-opencode-"));
  roots.push(root);
  const calls: { session: string | string[] | undefined; body: unknown }[] = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += String(chunk);
    const session = req.headers["x-opencode-session"];
    calls.push({ session, body: JSON.parse(raw) });
    res.setHeader("Content-Type", "application/json");
    if (req.url !== "/v1/chat/completions") res.writeHead(404).end("{}");
    else if (!session)
      res.writeHead(400).end('{"error":{"type":"MissingSessionID"}}');
    else
      res.end(
        '{"choices":[{"message":{"content":"blue"},"finish_reason":"stop"}]}',
      );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const profile = path.join(root, "profiles", "web");
  const worker = new PythonWorker(process.cwd(), process.cwd());
  try {
    await fs.mkdir(profile, { recursive: true });
    await fs.writeFile(
      path.join(profile, "cordis.patch.yml"),
      JSON.stringify([
        {
          id: "llm-pi-ai",
          config: {
            providers: {
              "opencode-go": {
                baseURL: `http://127.0.0.1:${port}/v1`,
                api: "openai-completions",
                apiKeyEnv: "TK_CANVAS_TEST_OPEN_CODE_KEY",
                models: [{ id: "catalog-only" }],
              },
            },
          },
        },
      ]),
    );
    await fs.writeFile(
      path.join(root, ".credentials.yaml"),
      '{"version":1,"refs":{"TK_CANVAS_TEST_OPEN_CODE_KEY":"fake"}}',
    );
    vi.stubEnv("DSH_HOME", root);
    const connection = {
      source: "dsh",
      transport: "api",
      provider: "opencode-go",
      model: "actual-vision-id",
    };
    const messages = [
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: `data:image/jpeg;base64,${IMAGE.data}` },
          },
        ],
      },
    ];
    await expect(
      worker.call("chat", { connection, messages }),
    ).resolves.toMatchObject({ text: "blue", provider: "opencode-go" });
    await expect(
      worker.call("chat", {
        connection: { ...connection, sessionHeader: "none" },
        messages,
      }),
    ).rejects.toThrow("API 会话标识");
    expect(calls[0].session).toMatch(/^[0-9a-f]{32}$/);
    expect(calls[0].body).toMatchObject({
      model: "actual-vision-id",
      messages,
    });
    expect(calls[1].session).toBeUndefined();
  } finally {
    vi.unstubAllEnvs();
    worker.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Bridge ops report status, models and streamed text from the DSH host", async () => {
  const bridge = await bridgeServer("ok");
  const cwd = process.cwd();
  const worker = new PythonWorker(cwd, cwd);
  try {
    const status = await worker.call<any>("bridge-status", { url: bridge.url });
    expect(status.version).toBe("0.2.4");
    expect(status.agentReady).toBe(true);
    expect(status.providers.map((p: any) => p.id)).toEqual([
      "workbuddy",
      "opencode-go",
    ]);
    const models = await worker.call<any>("bridge-models", {
      url: bridge.url,
      provider: "opencode-go",
    });
    expect(models.models[0].reasoning).toEqual(["low"]);
    const result = await worker.call<any>("bridge-annotate", {
      url: bridge.url,
      provider: "opencode-go",
      model: "deepseek-v4.1-flash",
      system: "system text",
      prompt: "prompt text",
      images: [IMAGE],
      maxTokens: 256,
      mode: "agent",
    });
    expect(result.text).toBe("绿发少女");
    expect(result.transport).toBe("bridge");
    expect(bridge.seen.runs[0].provider).toBe("opencode-go");
    expect(bridge.seen.runs[0].mode).toBe("agent");
    expect(bridge.seen.runs[0].sessionId).toBeUndefined();
    expect(bridge.seen.runs[0].images[0].mediaType).toBe("image/jpeg");
    expect(bridge.seen.runs[0].system).toBe("system text");
    expect(bridge.seen.runs[0].maxTokens).toBe(1024);
  } finally {
    worker.stop();
    await bridge.close();
  }
});

test("Agent never falls back to the persistent legacy route or accepts an incomplete response", async () => {
  const cwd = process.cwd();
  for (const [mode, expected] of [
    ["legacy", /未加载 TK 临时 Agent/],
    ["noend", /Agent 未返回完整正文/],
  ] as const) {
    const bridge = await bridgeServer(mode);
    const worker = new PythonWorker(cwd, cwd);
    try {
      const status = await worker.call<any>("bridge-health", {
        url: bridge.url,
      });
      expect(status.agentReady).toBe(mode !== "legacy");
      await expect(
        worker.call("bridge-annotate", {
          url: bridge.url,
          provider: "opencode-go",
          model: "m",
          prompt: "p",
          images: [IMAGE],
          mode: "agent",
        }),
      ).rejects.toThrow(expected);
      expect(bridge.seen.runs).toHaveLength(mode === "legacy" ? 0 : 1);
    } finally {
      worker.stop();
      await bridge.close();
    }
  }
});

test("Bridge failures map to actionable Chinese errors instead of raw bodies", async () => {
  const cwd = process.cwd();
  for (const [mode, expected] of [
    ["unauthorized", /token 不匹配/],
    ["error", /桥接返回错误/],
  ] as const) {
    const bridge = await bridgeServer(mode);
    const worker = new PythonWorker(cwd, cwd);
    try {
      await expect(
        worker.call("bridge-annotate", {
          url: bridge.url,
          provider: "opencode-go",
          model: "m",
          prompt: "p",
          images: [IMAGE],
        }),
      ).rejects.toThrow(expected);
    } finally {
      worker.stop();
      await bridge.close();
    }
  }
});

test("Bridge keeps partial text when the done frame never arrives", async () => {
  const cwd = process.cwd();
  const bridge = await bridgeServer("noend");
  const worker = new PythonWorker(cwd, cwd);
  try {
    const result = await worker.call<{
      text: string;
      finish: string;
      transport: string;
    }>("bridge-annotate", {
      url: bridge.url,
      provider: "opencode-go",
      model: "m",
      prompt: "p",
      images: [IMAGE],
    });
    expect(result.text).toBe("半截");
    expect(result.finish).toBe("stream-ended");
    expect(result.transport).toBe("bridge");
  } finally {
    worker.stop();
    await bridge.close();
  }
});

test("Bridge rejects non-loopback endpoints and image-less requests", async () => {
  const cwd = process.cwd();
  const worker = new PythonWorker(cwd, cwd);
  try {
    await expect(
      worker.call("bridge-status", { url: "http://example.com:3080" }),
    ).rejects.toThrow(/本机 http 地址/);
    await expect(
      worker.call("bridge-annotate", {
        url: "http://127.0.0.1:3080",
        provider: "opencode-go",
        model: "m",
        prompt: "p",
        images: [],
      }),
    ).rejects.toThrow(/必须包含一张来源图/);
  } finally {
    worker.stop();
  }
});

test("Vision with transport=bridge sends the bridge payload, keeps the skill text and retries once locally", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-bridge-"));
  roots.push(root);
  const registry = new AssetRegistry(root),
    project = emptyProject(),
    file = path.join(root, "source.png"),
    model = path.join(root, "test.onnx");
  const sharp = (await import("sharp")).default;
  await sharp({
    create: { width: 40, height: 24, channels: 3, background: "#445566" },
  })
    .png()
    .toFile(file);
  await fs.writeFile(model, "fixture");
  await fs.writeFile(path.join(root, "test.csv"), "name,category");
  const asset = await registry.register(file);
  project.assets.push(asset);
  const node = makeNode({ sourceAssetId: asset.id, description: "" });
  project.nodes.push(node);

  const seen: { calls: number; op?: string; args?: any } = { calls: 0 };
  const service = new AiService(
    root,
    root,
    registry,
    { get: async () => "", set: async () => {} },
    {
      wdFactory: () => ({
        stop() {},
        async call<T>() {
          return {
            tags: ["no_humans"],
            scores: {},
            provider: "fixture",
            elapsed: 0.01,
          } as T;
        },
      }),
      visionFactory: () => ({
        stop() {},
        async call<T>(op: string, args: any) {
          seen.calls += 1;
          seen.op = op;
          seen.args = args;
          if (seen.calls === 1) throw Error("模型未返回完整正文；未保存");
          const nodes = JSON.parse(args.prompt.split("\n\n")[0]).nodes;
          return {
            text: JSON.stringify({
              items: nodes.map((n: any) => ({
                nodeId: n.id,
                description: "Green-haired girl.",
              })),
            }),
            provider: "opencode-go",
            model: "deepseek-v4.1-flash",
            elapsed: 0.01,
          } as T;
        },
      }),
    },
  );
  try {
    await service.saveConfig({
      ...(await service.config()),
      wdModel: model,
      source: "dsh",
      transport: "bridge",
      bridgeUrl: "http://127.0.0.1:3080",
      provider: "opencode-go",
      model: "deepseek-v4.1-flash",
    });
    const job = await service.start("vision", project, [node.id], "描述");
    let done = job;
    for (let i = 0; i < 300; i++) {
      done = (await service.jobs()).find((j) => j.id === job.id)!;
      if (done.status !== "running" && done.status !== "queued") break;
      await delay(10);
    }
    expect(done.status).toBe("completed");
    expect(seen.op).toBe("bridge-annotate");
    expect(seen.args.url).toBe("http://127.0.0.1:3080");
    expect(seen.args.provider).toBe("opencode-go");
    // 一张完整来源 + 一张碎片联系表；两路都要随桥接请求送出。
    expect(seen.args.images).toHaveLength(2);
    expect(
      seen.args.images.every((i: any) => i.mediaType === "image/jpeg"),
    ).toBe(true);
    expect(seen.args.mode).toBe("agent");
    expect(seen.args.sessionId).toBeUndefined();
    expect(seen.args.prompt).toContain("只返回 JSON");
    expect(seen.args.prompt).toContain("同源不代表同身份");
    expect(done.requests![0].retry).toBe(1);
    expect(done.items[0].description).toBe("Green-haired girl.");
  } finally {
    await service.stop();
  }
});

test("worker chat translates HTTP 400 model mismatch, HTTP 401 auth failure, and HTTP 400 unsupported image without leaking upstream URLs", async () => {
  const scenarios = [
    {
      status: 400,
      model: "cn:glm-5.3-flash",
      error: {
        type: "server_error",
        message:
          "Model cn:glm-5.3-flash isn't included in OpenCode Go. See https://opencode.ai/console/go and sk-secret-test.",
      },
      match: [/cn:glm-5\.3-flash/, /不支持/, /跟随连接默认/],
      forbid: [/opencode\.ai/, /sk-secret-test/],
    },
    {
      status: 401,
      model: "gemini-4-argon",
      error: {
        type: "authentication_error",
        message: "Invalid key at https://secret-internal.example/auth",
      },
      match: [/鉴权失败/, /HTTP 401/],
      forbid: [/secret-internal\.example/, /Invalid key/],
    },
    {
      status: 400,
      model: "text-only-model",
      error: {
        type: "invalid_request_error",
        message: "This model does not support image_url input",
      },
      match: [/text-only-model/, /不支持图片输入/, /支持图片/],
      forbid: [/does not support image_url/],
    },
  ];
  let idx = 0;
  const server = http.createServer((req, res) => {
    if (req.url !== "/v1/chat/completions") return res.writeHead(404).end();
    req.resume();
    req.on("end", () => {
      const current = scenarios[idx++];
      res.writeHead(current.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: current.error }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as any;
  const worker = new PythonWorker(process.cwd(), process.cwd());
  try {
    const messages = [{ role: "user", content: [{ type: "text", text: "hi" }] }];
    for (const scenario of scenarios) {
      let thrown = "";
      try {
        await worker.call("chat", {
          connection: {
            source: "manual",
            url: `http://127.0.0.1:${port}/v1`,
            key: "sk-secret-test",
            model: scenario.model,
          },
          messages,
        });
      } catch (err) {
        thrown = err instanceof Error ? err.message : String(err);
      }
      for (const re of scenario.match) expect(thrown).toMatch(re);
      for (const re of scenario.forbid) expect(thrown).not.toMatch(re);
    }
  } finally {
    worker.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
