import { randomUUID, timingSafeEqual } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const name = "tk-canvas-agent";
export const inject = [
  "webServer",
  "agents",
  "attachments",
  "sessionPersistence",
  "sessionProjectionCache",
  "systemPrompt",
];

const route = "/tk-annotate/agent";
const sessionPrefix = "tk-canvas-agent-";
const maxBodyBytes = 96 * 1024 * 1024;
const loopback = new Set(["127.0.0.1", "localhost", "::1", "::ffff:127.0.0.1"]);
const originalService = Symbol.for("cordis.original");
const workspace = realpathSync(
  fileURLToPath(new URL("../../", import.meta.url)),
);

function hostname(value) {
  try {
    return new URL(value).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return "";
  }
}

function json(res, code, body) {
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function admits(req, res, token) {
  if (
    !loopback.has(req.socket.remoteAddress) ||
    !loopback.has(hostname("http://" + req.headers.host)) ||
    (req.headers.origin && !loopback.has(hostname(req.headers.origin)))
  ) {
    json(res, 403, { error: "仅接受本机调用" });
    return false;
  }
  const given = Buffer.from(String(req.headers["x-tk-token"] ?? ""));
  if (
    token.length &&
    (given.length !== token.length || !timingSafeEqual(given, token))
  ) {
    json(res, 401, { error: "token 不匹配" });
    return false;
  }
  return true;
}

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) throw Error("请求体过大");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function imageInput(image) {
  const data = Buffer.from(String(image?.data ?? ""), "base64");
  if (data.length === 0 || data.toString("base64") !== image.data)
    throw Error("图片不是有效的 Base64");
  return {
    data,
    mediaType: String(image.mediaType ?? ""),
    ...(typeof image.name === "string" ? { name: image.name } : {}),
  };
}

function memoryHandle(header, inheritedEventCount = 0) {
  const events = [];
  let closed = false;
  const check = (options) => {
    options?.signal?.throwIfAborted();
    if (closed) throw Error("临时会话已结束");
  };
  const close = async () => {
    closed = true;
    events.length = 0;
  };
  return {
    id: header.id,
    header,
    inheritedEventCount,
    access: "write",
    async read(offset = 0, length, options) {
      check(options);
      return {
        eventState: "detached",
        events: structuredClone(
          events.slice(
            offset,
            length === undefined ? undefined : offset + length,
          ),
        ),
      };
    },
    async append(batch, options) {
      check(options);
      for (const event of batch) events.push(event);
    },
    async flush(options) {
      check(options);
    },
    close,
    [Symbol.asyncDispose]: close,
  };
}

function responseText(session) {
  const turn = session
    .snapshotEvents()
    .findLast(({ type }) => type === "turn/end");
  const reason = turn?.data?.reason;
  if (reason?.kind === "error") {
    const message = String(reason.error?.message ?? "");
    const variable =
      /^unknown prompt variable "\{\{([A-Za-z0-9_.-]+)\}\}"/.exec(
        message,
      );
    if (variable) throw Error("DSH 宿主提示词缺少变量 " + variable[1]);
    const code = String(reason.error?.code ?? "");
    if (/^(refusal|model_refusal)$/i.test(code))
      throw Error("模型拒绝了本次请求。");
    if (/^(content_filter|content_policy_violation|safety_filter)$/i.test(code))
      throw Error("服务方标记本次请求为内容过滤（content_filter）。");
    if (/acp-proxy failure:/i.test(message) && /circuit open/i.test(message)) {
      const probe = /next probe\s*\+(\d{1,5})s/i.exec(message);
      throw Error("DSH 上游代理暂时熔断（HTTP 503）。" +
        (probe ? `约 ${probe[1]} 秒后可重试。` : "稍后可重试。"));
    }
    const http = /(?:\bhttp(?: status)?\s+|^)(429|502|503|504)\b/i.exec(message)?.[1];
    if (http === "429" || code === "RATE_LIMIT")
      throw Error("DSH 上游模型服务请求过于频繁（HTTP 429），请稍后重试。");
    if (http || code === "SERVER")
      throw Error(`DSH 上游模型服务暂不可用（${http ? `HTTP ${http}` : code}），请稍后重试。`);
    const status = /^[A-Za-z0-9_-]{1,40}$/.test(code) ? `（${code}）` : "";
    throw Error("DSH Agent 模型调用失败" + status);
  }
  if (reason?.kind === "blocked" || reason?.kind === "aborted")
    throw Error("DSH Agent 本次运行被宿主中止");
  const reply = session
    .deriveMessages()
    .findLast(({ role }) => role === "assistant");
  const body = (reply?.content ?? [])
    .filter(({ type }) => type === "text")
    .map(({ text }) => text)
    .join("")
    .trim();
  if (!body)
    throw Error(
      reason?.kind === "max-tokens"
        ? "DSH Agent 达到输出上限，未返回正文"
        : "DSH Agent 未返回正文",
    );
  return body;
}

export function apply(ctx, config = {}) {
  // Cordis returns fresh method proxies on property reads. Patch and compare
  // the underlying service while forwarding other sessions with their normal receiver.
  const persistence =
    ctx.sessionPersistence[originalService] ?? ctx.sessionPersistence;
  const cache =
    ctx.sessionProjectionCache[originalService] ?? ctx.sessionProjectionCache;
  const createStored = persistence.create;
  const checkpoint = cache.write;
  const ours = new Set();
  const token = Buffer.from(
    String(config.token ?? process.env.TK_ANNOTATE_TOKEN ?? ""),
  );

  // The agent factory has no transient-session option. Route only sessions
  // owned by this request handler away from the two durable conversation stores.
  const create = async function (header, options) {
    if (!ours.has(header.id)) return createStored.call(this, header, options);
    options?.signal?.throwIfAborted();
    return memoryHandle(header, options?.inheritedEventCount);
  };
  const write = async function (session) {
    if (!ours.has(session.id)) return checkpoint.call(this, session);
    // The cache normally resets its dirty counter in write(), including when
    // its write-behind timer fires. Keep that bookkeeping for the skipped row.
    cache.markClean(session);
  };

  async function handle(req, res) {
    if (!admits(req, res, token)) return;
    if (persistence.create !== create || cache.write !== write) {
      json(res, 503, { error: "临时会话存储不可用" });
      return;
    }
    if (req.method === "GET") {
      json(res, 200, { ok: true, conversationStorage: "memory", textAndImages: true, upstreamDiagnostics: true });
      return;
    }
    if (req.method !== "POST") {
      json(res, 405, { error: "请求方法不支持" });
      return;
    }
    if (
      !/^application\/json(?:\s*;|\s*$)/i.test(
        req.headers["content-type"] ?? "",
      )
    ) {
      json(res, 415, { error: "请求体必须是 JSON" });
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const abort = () => controller.abort();
    res.once("close", abort);
    const id = sessionPrefix + randomUUID();
    let handle;
    let text = "";
    let failure;
    try {
      const body = await readBody(req);
      const { provider, model, prompt, images } = body ?? {};
      if (
        body?.mode !== "agent" ||
        ![provider, model, prompt].every(
          (value) => typeof value === "string" && value.trim(),
        ) ||
        !Array.isArray(images)
      )
        throw Error("需要 Agent 模式、提供商、模型和任务");
      const refs = images.length ? await ctx.attachments.saveImages(images.map(imageInput)) : [];
      signal.throwIfAborted();
      const maxTokens = Number(body.maxTokens);
      const effort = String(body.reasoningEffort ?? "").trim();
      ours.add(id);
      handle = await ctx.agents.create({
        sessionId: id,
        meta: { cwd: workspace },
        signal,
        setup(agentCtx) {
          agentCtx.systemPrompt.variable("cwd", () => workspace);
        },
        agentOptions: {
          provider,
          model,
          ...(effort ? { reasoningEffort: effort } : {}),
          ...(Number.isFinite(maxTokens) && maxTokens > 0
            ? { maxTokens: Math.trunc(maxTokens) }
            : {}),
        },
      });
      const { agent } = handle;
      const cancel = () => agent.cancel({ kind: "user" });
      signal.addEventListener("abort", cancel, { once: true });
      try {
        signal.throwIfAborted();
        agent.followup({
          id: randomUUID(),
          role: "user",
          source: { kind: "user" },
          content: [
            { type: "text", text: prompt },
            ...refs.map((attachment) => ({ type: "image", attachment })),
          ],
        });
        await agent.whenIdle();
        signal.throwIfAborted();
        text = responseText(agent.session);
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    } catch (error) {
      failure = String(error?.message ?? error).slice(0, 200);
    } finally {
      try {
        await handle?.dispose();
      } catch {
        failure = "临时 Agent 关闭失败";
      } finally {
        ours.delete(id);
        res.removeListener("close", abort);
      }
    }
    if (res.destroyed) return;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
    });
    if (failure) {
      res.end(`data: ${JSON.stringify({ error: failure })}\n\n`);
      return;
    }
    res.write(`data: ${JSON.stringify({ delta: text })}\n\n`);
    res.end(`data: ${JSON.stringify({ done: true, mode: "agent" })}\n\n`);
  }

  ctx.effect(() => {
    const unregister = ctx.webServer.register({
      kind: "exact",
      path: route,
      handler: handle,
    });
    persistence.create = create;
    cache.write = write;
    return () => {
      unregister();
      if (persistence.create === create) persistence.create = createStored;
      if (cache.write === write) cache.write = checkpoint;
    };
  }, "tk-canvas-agent: temporary conversations");
}

export default { name, inject, apply };
