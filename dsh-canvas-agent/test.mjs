import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { isAbsolute } from "node:path";
import { test } from "node:test";
import { apply } from "./lib/index.js";

test("Agent storage is transient on success, error and client disconnect", async () => {
  const written = [];
  const active = new Set();
  const ids = new Set();
  const disposed = [];
  const sent = [];
  const persistence = {
    async create({ id }) {
      written.push(["session", id]);
    },
  };
  const cache = {
    async write({ id }) {
      written.push(["checkpoint", id]);
    },
    markClean() {},
  };
  let handler;
  let cleanup;
  const loopEntered = Promise.withResolvers();
  apply({
    effect(register) {
      cleanup = register();
    },
    webServer: {
      register(route) {
        handler = route.handler;
        return () => {
          handler = undefined;
        };
      },
    },
    sessionPersistence: persistence,
    sessionProjectionCache: cache,
    attachments: { saveImages: async () => [{ attachmentId: "test" }] },
    agents: {
      async create({ sessionId: id, agentOptions, meta, setup }) {
        assert(!ids.has(id));
        ids.add(id);
        assert(isAbsolute(meta.cwd));
        setup({
          systemPrompt: {
            variable: (key, value) => {
              assert.equal(key, "cwd");
              assert.equal(value(), meta.cwd);
            },
          },
        });
        const handle = await persistence.create({ id });
        const modelErrors = {
          failed: { code: "FIXTURE" },
          circuit: {
            code: "SERVER",
            message: '503 "acp-proxy failure: proxy-reset upstream.example (circuit open, next probe +28s)"',
          },
          refusal: { code: "model_refusal" },
          filtered: { code: "content_filter" },
        };
        const modelError = modelErrors[agentOptions.model];
        const session = {
          id,
          deriveMessages: () => [
            { role: "assistant", content: [{ type: "text", text: "Blue." }] },
          ],
          snapshotEvents: () => [
            {
              type: "turn/end",
              data: {
                reason: modelError
                  ? { kind: "error", error: modelError }
                  : { kind: "completed" },
              },
            },
          ],
        };
        await handle.append([{ seq: 0 }]);
        await cache.write(session);
        active.add(id);
        const idle = Promise.withResolvers();
        return {
          agent: {
            followup(message) {
              sent.push(message);
              if (agentOptions.model === "cancel") loopEntered.resolve();
              else idle.resolve();
            },
            whenIdle: () => idle.promise,
            cancel() {
              idle.resolve();
            },
            session,
          },
          async dispose() {
            await cache.write(session);
            await handle.close();
            active.delete(id);
            disposed.push(id);
          },
        };
      },
    },
  });
  const server = createServer((req, res) => handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/tk-annotate/agent`;
  function request(model, signal, images = [{ mediaType: "image/jpeg", data: "Yg==" }]) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "agent",
        provider: "test",
        model,
        prompt: "Describe the image",
        images,
      }),
      signal,
    });
  }
  try {
    const [success, failure] = await Promise.all([
      request("ok"),
      request("failed"),
    ]);
    assert.match(await success.text(), /"done":true,"mode":"agent"/);
    assert.match(await failure.text(), /FIXTURE/);
    const circuit = await (await request("circuit")).text();
    assert.match(circuit, /暂时熔断（HTTP 503）。约 28 秒后可重试/);
    assert.doesNotMatch(circuit, /upstream\.example|看图|内容过滤/);
    assert.match(await (await request("refusal")).text(), /模型拒绝了本次请求/);
    const filtered = await (await request("filtered")).text();
    assert.match(filtered, /服务方标记本次请求为内容过滤/);
    assert.doesNotMatch(filtered, /看图|模型拒绝/);
    assert.match(await (await request("ok", undefined, [])).text(), /"done":true,"mode":"agent"/);
    const controller = new AbortController();
    const aborted = assert.rejects(request("cancel", controller.signal), {
      name: "AbortError",
    });
    await loopEntered.promise;
    controller.abort();
    await aborted;
    for (let i = 0; active.size && i < 50; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(active.size, 0);
    assert.equal(disposed.length, 7);
    assert.equal(written.length, 0);
    assert(sent.some((message) => message.content.length === 1));
    assert(sent.filter((message) => message.content.length > 1).every((message) => message.content[1].type === "image"));
    await persistence.create({ id: "regular-dsh-session" });
    await cache.write({ id: "regular-dsh-session" });
    assert.deepEqual(written, [
      ["session", "regular-dsh-session"],
      ["checkpoint", "regular-dsh-session"],
    ]);
  } finally {
    cleanup();
    server.closeAllConnections();
    server.close();
  }
});
