import type {
  StageShelf,
  StageAction,
  StageSource,
} from "../../shared/stage-reference";
import type { RecentWorkflow } from "../../shared/workflows";
import { StageLoras } from "./StageLoras";
import { useEffect, useState, useRef } from "react";
import type { Project } from "../../shared/model";
import type { GenerationPreview, Workflow } from "../../shared/workflows";
import type { LoraLibrary } from "../../shared/loras";
import {
  initialStage,
  stageWorkflowId,
  stageRequest,
  type StageSettings,
} from "../../shared/stage-generation";
import { useStore } from "../core/store";
import { archiveAssetsOnly } from "../core/actions";

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
type Run = {
  job?: string;
  preview?: boolean;
  snapshot?: StageSettings;
  images?: string[];
  selected?: string;
  message?: string;
  failed?: boolean;
};
export function useSampling(job?: string) {
  const [frame, setFrame] = useState<
    import("../../shared/workflows").SamplingFrame & { job: string }
  >();
  useEffect(() => {
    if (!job) {
      setFrame(undefined);
      return;
    }
    let done = false,
      timer: number;
    const read = async () => {
      const value = await window.desktop
        .generationFrame(job)
        .catch(
          () =>
            ({
              offline: true,
            }) as import("../../shared/workflows").SamplingFrame,
        );
      if (done) return;
      setFrame((old) =>
        old?.job === job &&
        old.node === value.node &&
        old.step === value.step &&
        old.image === value.image &&
        old.offline === value.offline
          ? old
          : { ...value, job },
      );
      timer = window.setTimeout(read, 350);
    };
    void read();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [job]);
  return frame?.job === job ? frame : undefined;
}
export function useStageResults(project: Project) {
  const key = "stage.outputs." + project.id;
  const [items, set] = useState<Record<string, Run>>(() => read(key, {}));
  const mem = useRef(items);
  function update(id: string, patch: Run) {
    if (useStore.getState().project.id !== project.id) return;
    const all = { ...mem.current, [id]: { ...mem.current[id], ...patch } };
    mem.current = all;
    set(all);
    localStorage.setItem(key, JSON.stringify(all));
  }
  useEffect(() => {
    mem.current = read(key, {});
    set(mem.current);
    let stop = false;
    const pending = new Set<string>();
    // A busy local host can briefly disappear between queue and history.
    // Retry only the read, never submission or asset import.
    const misses = new Map<string, number>();
    async function check(id: string, job: string) {
      if (pending.has(job)) return;
      pending.add(job);
      const valid = () =>
        !stop &&
        mem.current[id]?.job === job &&
        useStore.getState().project.id === project.id;
      let checking = true;
      try {
        const status = await window.desktop.generationStatus(job);
        if (!valid()) return;
        if (status.status === "unknown")
          throw Error(status.message || "暂时无法取得进度");
        checking = false;
        misses.delete(job);
        if (status.status === "completed") {
          const data = await window.desktop.generationCollect(job);
          if (!valid()) return;
          if (!data.assets.length)
            throw Error(data.errors.join(" ") || "没有输出图片");
          if (!archiveAssetsOnly(data.assets)) throw Error("图片未能保存");
          const snapshot = mem.current[id]?.snapshot;
          if (snapshot)
            void window.desktop
              .stageShelf({ type: "recent", params: snapshot })
              .then(() => window.dispatchEvent(new Event("stage-success")))
              .catch(() => {
                if (mem.current[id]?.images?.length && !mem.current[id]?.job)
                  update(id, { message: "已出图，最近参数保存失败" });
              });
          const images = [
            ...data.assets.map((a) => a.id),
            ...(mem.current[id]?.images ?? []),
          ].slice(0, 32);
          update(id, {
            job: undefined,
            snapshot: undefined,
            images,
            selected: images[0],
            message: data.errors.join(" ") || "已生成并存入素材",
          });
        } else if (["failed", "canceled"].includes(status.status))
          update(id, {
            job: undefined,
            message: status.message || "生图失败或取消",
          });
        else {
          const message = status.status === "running" ? "正在生图…" : "排队中…";
          if (mem.current[id]?.message !== message) update(id, { message });
        }
      } catch (err) {
        if (!valid()) return;
        const count = (misses.get(job) ?? 0) + 1;
        if (checking && count <= 3) {
          misses.set(job, count);
          update(id, {
            message: `正在重新查询进度（${count}/3），不会重复提交`,
          });
        } else {
          misses.delete(job);
          update(id, { failed: true, message: String(err) });
        }
      } finally {
        pending.delete(job);
      }
    }
    function poll() {
      for (const [id, r] of Object.entries(mem.current))
        if (r.job && !r.failed) void check(id, r.job);
    }
    poll();
    const timer = setInterval(poll, 2200);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [key]);
  return { items, update };
}

const ratios = [
  [1, 1],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 7],
  [7, 12],
  [9, 16],
  [9, 19],
  [9, 21],
];
function needsReview(data: GenerationPreview) {
  return (
    data.errors.length ||
    data.warnings.some((w) => !w.endsWith("未识别底模，可直接生图。"))
  );
}
function accelerationWarning(c: StageSettings) {
  const turbo =
    c.lorasEnabled !== false &&
    c.loraStack.some((x) => x.enabled && x.weight && /turbo/i.test(x.path));
  return !turbo &&
    Number(c.values["3:steps"] ?? 8) <= 12 &&
    Number(c.values["3:cfg"] ?? 1) <= 1.5
    ? "低步数、低 CFG，未启用名称含 Turbo 的加速 LoRA。请确认底模及加速方案。"
    : "";
}
function inherited(s: StageShelf) {
  return (
    s.presets.find((x) => x.name === s.preferred) ??
    (s.recent ? { name: "", params: s.recent } : undefined)
  );
}
async function sendStage(
  data: GenerationPreview,
  request: Project,
  c: StageSettings,
  preview: boolean,
) {
  const job = await window.desktop.generationSubmit(data.id, request, preview);
  const { loraDrafts, lastStack, ...snapshot } = c;
  return { job: job.id, snapshot, preview };
}
export async function quickStage(p: Project, prompt: string) {
  const key = "stage.options." + p.id;
  const existing = read<StageSettings | null>(key, null);
  const c = {
    ...initialStage,
    ...(existing ??
      inherited(await window.desktop.stageShelf({ type: "read" }))?.params),
  };
  if (!existing) localStorage.setItem(key, JSON.stringify(c));
  const preview = localStorage.getItem("stage.sampling") !== "off";
  const request = stageRequest(p, c, prompt);
  const data = await window.desktop.generationPreview(request);
  if (useStore.getState().project !== p) throw Error("方案已变化，请重新生图");
  if (data.errors.length) throw Error(data.errors.join(" · "));
  if (needsReview(data) || accelerationWarning(c))
    throw Error(accelerationWarning(c) || data.warnings.join(" · "));
  return sendStage(data, request, c, preview);
}
export function StageGenerator({
  id,
  assetId,
  prompt,
  close,
  advanced,
  submitted,
  busy,
}: {
  id: string;
  assetId?: string;
  prompt: string;
  close: () => void;
  advanced: () => void;
  submitted: (job: string, snapshot: StageSettings, preview: boolean) => void;
  busy: boolean;
}) {
  const p = useStore((s) => s.project);
  const key = "stage.options." + p.id,
    draftKey = key + "." + id;
  const [c, set] = useState<StageSettings>(() => ({
    ...initialStage,
    ...read(key, {}),
  }));
  const [custom, setCustom] = useState(() => localStorage.getItem(draftKey));
  const text = custom ?? prompt;
  const [wf, W] = useState<Workflow>(),
    [library, L] = useState<LoraLibrary>(),
    [error, E] = useState(""),
    [loading, B] = useState(false);
  const [plan, P] = useState<{ data: GenerationPreview; request: Project }>();
  const panel = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(
    () => localStorage.getItem("stage.sampling") !== "off",
  );
  const [shelf, setShelf] = useState<StageShelf>({ presets: [] });
  const [origin, setOrigin] = useState("项目参数");
  const [preset, setPreset] = useState("");
  const [edit, manage] = useState(false);
  const [sourceOpen, sources] = useState(false);
  const [recent, history] = useState<RecentWorkflow[]>([]);
  const [historyError, historyMessage] = useState("");
  const [revision, resetEditor] = useState(0);
  const ready = useRef(false);
  function restore(params: StageSettings, label: string) {
    const next = { ...initialStage, ...params };
    localStorage.setItem(key, JSON.stringify(next));
    ready.current = true;
    set(next);
    resetEditor((x) => x + 1);
    P(undefined);
    E("");
    setOrigin(label);
  }
  async function save(op: StageAction) {
    try {
      const next = await window.desktop.stageShelf(op);
      setShelf(next);
      E("");
      if (op.type === "delete") setPreset("");
      if (op.type === "save") setOrigin(op.name);
    } catch (e) {
      E(String(e));
    }
  }
  function choose(value: string) {
    if (value === "base") {
      restore(initialStage, "内置起点");
      setPreset("");
      return;
    }
    if (value === "recent" && shelf.recent) {
      restore(shelf.recent, "最近成功");
      setPreset("");
      return;
    }
    const entry = shelf.presets[Number(value)];
    if (entry) {
      restore(entry.params, entry.name);
      setPreset(entry.name);
    }
  }
  async function importFrom(source: StageSource) {
    B(true);
    E("");
    try {
      const next = await window.desktop.stageParameters(source);
      if (next) {
        restore(next, "已从出图读取 · 随机种子");
        sources(false);
        setPreset("");
      }
    } catch (e) {
      E(String(e));
    } finally {
      B(false);
    }
  }
  async function showSources() {
    sources(!sourceOpen);
    if (sourceOpen) return;
    history([]);
    historyMessage("读取中…");
    try {
      const list = (await window.desktop.generationRecent()).filter(
        (x) => x.image,
      );
      history(list);
      historyMessage(list.length ? "" : "暂无在线出图，可选本地 PNG");
    } catch {
      historyMessage("无法连接历史服务，可选本地 PNG");
    }
  }
  useEffect(() => {
    let canceled = false;
    const reload = () =>
      window.desktop
        .stageShelf({ type: "read" })
        .then((s) => {
          if (canceled) return;
          setShelf(s);
          if (!ready.current && !localStorage.getItem(key)) {
            const pinned = inherited(s);
            if (pinned?.name) {
              restore(pinned.params, "默认 · " + pinned.name);
              setPreset(pinned.name);
            } else if (s.recent) restore(s.recent, "最近成功");
            else setOrigin("内置起点 · 可读取出图");
          }
          ready.current = true;
        })
        .catch((e) => E(String(e)));
    void reload();
    window.addEventListener("stage-success", reload);
    return () => {
      canceled = true;
      window.removeEventListener("stage-success", reload);
    };
  }, [key]);
  const enabled = c.lorasEnabled !== false;
  const active = enabled
    ? c.loraStack.filter((v) => v.enabled && (v.weight || v.clipWeight))
    : [];
  const turbo = active.find((x) => x.weight && /turbo/i.test(x.path));
  const caution = accelerationWarning(c);
  const modelSummary = [
    "1:unet_name",
    "120:clip_name",
    "123:vae_name",
    "1:weight_dtype",
  ]
    .map((k) =>
      String(
        c.values[k] ?? wf?.fields.find((f) => f.key === k)?.value ?? "…",
      ).replace(/\.safetensors$/i, ""),
    )
    .join("  ·  ");

  function load() {
    P(undefined);
    E("");
    B(true);
    Promise.all([
      window.desktop.generationLoad(stageWorkflowId).then(W),
      window.desktop.loraLibrary().then(L),
    ])
      .catch((e) => E(String(e)))
      .finally(() => B(false));
  }
  useEffect(() => {
    load();
    panel.current?.scrollIntoView({ block: "start" });
  }, []);
  useEffect(() => {
    P(undefined);
  }, [text, p]);
  function patch(v: Partial<StageSettings>) {
    ready.current = true;
    setOrigin("项目参数");
    const next = { ...c, ...v };
    P(undefined);
    set(next);
    localStorage.setItem(key, JSON.stringify(next));
  }
  function values(v: StageSettings["values"]) {
    patch({ values: { ...c.values, ...v } });
  }
  const width = Number(c.values["130:width"] ?? 1024),
    height = Number(c.values["130:height"] ?? 1536);
  function size(w: number, h: number) {
    values({ "130:width": w, "130:height": h });
  }
  function scale(x: number, y: number, side: number) {
    const round = (v: number) => Math.max(64, Math.round(v / 16) * 16);
    size(
      round((side * x) / Math.max(x, y)),
      round((side * y) / Math.max(x, y)),
    );
  }
  function field(k: string, label: string) {
    const f = wf?.fields.find((v) => v.key === k);
    if (!f) return null;
    const val = String(c.values[k] ?? f.value);
    return (
      <label key={k}>
        {label}
        {f.options ? (
          <select
            title={val}
            value={val}
            onChange={(e) => values({ [k]: e.target.value })}
          >
            {!f.options.includes(val) && (
              <option value={val}>缺失 · {val}</option>
            )}
            {f.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        ) : (
          <input
            type="number"
            step={
              ["steps", "width", "height", "seed", "batch_size"].includes(
                f.input,
              )
                ? 1
                : 0.05
            }
            value={val}
            onChange={(e) => values({ [k]: Number(e.target.value) })}
          />
        )}
      </label>
    );
  }
  function sampler(node: string, label: string) {
    return (
      <section className="sg-sampler" data-fixed={!c.random}>
        <b>{label}</b>
        {field(node + ":steps", "步数")}
        {field(node + ":cfg", "CFG")}
        {field(node + ":sampler_name", "采样器")}
        {field(node + ":scheduler", "调度器")}
        {field(node + ":denoise", "降噪")}
        {!c.random && field(node + ":seed", "种子")}
      </section>
    );
  }
  const factor = c.upscale ? Number(c.values["91:upscale_by"] ?? 2) : 1;
  const blocked = busy || loading || !wf || !text.trim();
  async function generate(start: boolean) {
    B(true);
    E("");
    try {
      let current = plan;
      if (!current) {
        const request = stageRequest(p, c, text);
        const data = await window.desktop.generationPreview(request);
        if (useStore.getState().project !== p || !panel.current)
          return E("方案已变化，请重新预览");
        current = { request, data };
        if (!start || needsReview(data) || caution) {
          P(current);
          requestAnimationFrame(() =>
            panel.current
              ?.querySelector(".sg-plan")
              ?.scrollIntoView({ block: "nearest" }),
          );
          return;
        }
      }
      const result = await sendStage(current.data, current.request, c, preview);
      submitted(result.job, result.snapshot, preview);
      P(undefined);
    } catch (e) {
      P(undefined);
      E(String(e));
    } finally {
      B(false);
    }
  }
  return (
    <div
      className="stage-gen"
      ref={panel}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <section>
        <strong>MOSS 文生图</strong>
        <button onClick={load} disabled={loading}>
          刷新模型
        </button>
        <button onClick={advanced}>其他工作流</button>
        <button onClick={close}>收起生图</button>
      </section>
      <fieldset disabled={loading}>
        <div className="sg-bar">
          <select
            aria-label="生图预设方案"
            value=""
            onChange={(e) => choose(e.target.value)}
          >
            <option value="" disabled>
              生图预设 · {origin}
            </option>
            {shelf.recent && <option value="recent">最近成功</option>}
            {shelf.presets.map((v, i) => (
              <option key={v.name} value={i}>
                {v.name}
                {v.name === shelf.preferred ? " · 默认" : ""}
              </option>
            ))}
            <option value="base">内置起点</option>
          </select>
          <button aria-expanded={sourceOpen} onClick={showSources}>
            读取出图参数
          </button>
          <button aria-expanded={edit} onClick={() => manage(!edit)}>
            管理预设
          </button>
        </div>
        {sourceOpen && (
          <div className="sg-pop">
            <section>
              <button onClick={() => void importFrom({ file: true })}>
                本地 PNG
              </button>
              <button
                disabled={!assetId}
                onClick={() => assetId && void importFrom({ asset: assetId })}
              >
                当前参考图
              </button>
              <select
                aria-label="ComfyUI 出图历史"
                value=""
                onChange={(e) => void importFrom({ history: e.target.value })}
              >
                <option disabled value="">
                  ComfyUI 成功历史
                </option>
                {recent.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              <small>{historyError}</small>
            </section>
            <small>
              只取已连接的 MOSS
              参数和负向词，保留当前正向词。默认随机种子，关闭随机可用原种子。
            </small>
          </div>
        )}
        {edit && (
          <div className="sg-pop">
            <section>
              <input
                aria-label="生图预设名称"
                maxLength={42}
                placeholder="预设名称"
                value={preset}
                onChange={(e) => setPreset(e.target.value)}
              />
              <button
                disabled={!preset.trim()}
                onClick={() =>
                  void save({ type: "save", name: preset.trim(), params: c })
                }
              >
                {shelf.presets.some((x) => x.name === preset.trim())
                  ? "更新预设"
                  : "保存预设"}
              </button>
              <button
                disabled={!shelf.presets.some((x) => x.name === preset)}
                onClick={() =>
                  window.confirm("删除生图预设「" + preset + "」？") &&
                  void save({ type: "delete", name: preset })
                }
              >
                删除
              </button>
              <label>
                新项目
                <select
                  aria-label="新项目默认参数"
                  value={shelf.preferred ?? ""}
                  onChange={(e) =>
                    void save({
                      type: "prefer",
                      name: e.target.value || undefined,
                    })
                  }
                >
                  <option value="">最近成功</option>
                  {shelf.presets.map((x) => (
                    <option key={x.name}>{x.name}</option>
                  ))}
                </select>
              </label>
            </section>
            <small>
              项目已有参数优先。仅成功回收图片后更新最近记录，不继承正向提示词。
            </small>
          </div>
        )}
        <details className="sg-model">
          <summary title={modelSummary}>模型 · {modelSummary}</summary>
          <div className="sg-grid">
            {field("1:unet_name", "扩散模型")}
            {field("1:weight_dtype", "数据类型")}
            {field("120:clip_name", "文本编码器")}
            {field("123:vae_name", "VAE")}
          </div>
          <small>
            UNet 需兼容 MOSS 编码器和 VAE。当前项目各组共用生图参数。
          </small>
        </details>

        <section>
          <b>正向提示词</b>
          {custom === null ? "跟随方案" : "独立编辑"}
          <button
            onClick={() => {
              localStorage.removeItem(draftKey);
              setCustom(null);
            }}
          >
            恢复跟随方案
          </button>
        </section>
        <textarea
          aria-label="生图正向提示词"
          placeholder="直接写提示词，或使用上方方案结果"
          value={text}
          onChange={(e) => {
            setCustom(e.target.value);
            localStorage.setItem(draftKey, e.target.value);
          }}
        />
        <textarea
          aria-label="生图负向提示词"
          rows={1}
          placeholder="负向提示词"
          value={String(c.values["68:text"] ?? "")}
          onChange={(e) => values({ "68:text": e.target.value })}
        />
        <StageLoras
          key={revision}
          c={c}
          patch={patch}
          library={library}
          saved={(group) =>
            L((prev) =>
              prev
                ? {
                    ...prev,
                    groups: [
                      ...prev.groups.filter((g) => g.id !== group.id),
                      group,
                    ],
                  }
                : prev,
            )
          }
        />
        <section className="sg-ratios">
          <b>画幅</b>
          {ratios.map(([x, y]) => (
            <button
              key={y + ":" + x}
              aria-pressed={
                Math.abs(
                  Math.min(width, height) / Math.max(width, height) - x / y,
                ) < 0.006
              }
              onClick={() =>
                width > height
                  ? scale(y, x, Math.max(width, height))
                  : scale(x, y, Math.max(width, height))
              }
            >
              {width > height ? y + ":" + x : x + ":" + y}
            </button>
          ))}
          <button onClick={() => size(height, width)}>横竖互换</button>
        </section>
        <section className="sg-size">
          {field("130:width", "宽")}
          {field("130:height", "高")}
          {field("121:batch_size", "张数")}
        </section>
        <section className="sg-sides">
          {[768, 1024, 1280, 1536, 1792, 2048].map((n) => (
            <button
              key={n}
              aria-pressed={Math.max(width, height) === n}
              onClick={() => scale(width, height, n)}
            >
              长边 {n}
            </button>
          ))}
        </section>
        <section>
          <label>
            <input
              type="checkbox"
              checked={!!c.skip}
              onChange={(e) => patch({ skip: e.target.checked })}
            />
            跳层引导
          </label>
          <label title="仅影响下次任务，在主图位置显示 ComfyUI 返回的采样过程，不保存中间图">
            <input
              type="checkbox"
              checked={preview}
              onChange={(e) => {
                setPreview(e.target.checked);
                localStorage.setItem(
                  "stage.sampling",
                  e.target.checked ? "on" : "off",
                );
              }}
            />
            采样预览
          </label>
          {(
            [
              ["second", "二次采样"],
              ["upscale", "放大"],
              ["random", "各阶段随机种子"],
            ] as const
          ).map(([k, name]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={c[k]}
                onChange={(e) => patch({ [k]: e.target.checked })}
              />
              {name}
            </label>
          ))}
        </section>
        {c.skip && (
          <section className="sg-grid sg-skip">
            {(
              [
                "double_layers",
                "single_layers",
                "start_percent",
                "end_percent",
              ] as const
            ).map((name, i) => {
              const k = "157:" + name;
              return (
                <label key={k}>
                  {["双流层", "单流层", "起点比例", "终点比例"][i]}
                  <input
                    type={i < 2 ? "text" : "number"}
                    step={i < 2 ? undefined : 0.05}
                    value={String(c.values[k] ?? ["0", "22", 0, 1][i])}
                    onChange={(e) =>
                      values({
                        [k]: i < 2 ? e.target.value : Number(e.target.value),
                      })
                    }
                  />
                </label>
              );
            })}
          </section>
        )}
        {sampler("3", "首采")}
        {c.second && sampler("106", "二采")}
        {c.upscale && (
          <>
            {(c.values["91:mode_type"] ?? "None") !== "None" ? (
              sampler("91", "放大")
            ) : (
              <small>重绘模式为 None，仅使用放大模型，不做分块重绘。</small>
            )}
            <section>
              {field("86:model_name", "放大模型")}
              {field("91:upscale_by", "倍数")}
              {field("91:mode_type", "重绘模式")}
              {(c.values["91:mode_type"] ?? "None") !== "None" && (
                <>
                  {field("91:tile_width", "分块宽")}
                  {field("91:tile_height", "分块高")}
                </>
              )}
            </section>
          </>
        )}
      </fieldset>
      {plan && (
        <details className="sg-plan">
          <summary>
            查看实际提交的 {Object.keys(plan.data.graph).length} 个节点
          </summary>
          <pre>{JSON.stringify(plan.data.graph, null, 2)}</pre>
        </details>
      )}
      <div className="sg-bottom">
        <div role="status">
          {[
            error,
            ...(plan?.data.errors ?? []),
            ...(plan?.data.warnings ?? []),
            ...(library?.warnings.filter((w) =>
              library.groups.some(
                (g) => g.id === c.group && w.includes(g.name),
              ),
            ) ?? []),
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
        {caution && <div className="sg-caution">{caution}</div>}
        <section>
          <strong>
            {Math.round(width * factor)} × {Math.round(height * factor)} ·{" "}
            {Number(c.values["121:batch_size"] ?? 1)} 张
          </strong>
          <span>
            {active.length} LoRA {turbo ? "· Turbo × " + turbo.weight : ""}
          </span>
          {plan ? (
            <button onClick={() => P(undefined)} disabled={loading}>
              取消预览
            </button>
          ) : (
            <button
              aria-label="预览生图参数"
              disabled={blocked}
              onClick={() => void generate(false)}
            >
              预览参数
            </button>
          )}
          <button
            className="graph-button graph-primary"
            disabled={blocked || !!plan?.data.errors.length}
            onClick={() => void generate(true)}
          >
            {busy
              ? "正在生图…"
              : loading
                ? "处理中…"
                : plan
                  ? "确认提交 ComfyUI"
                  : "开始生图"}
          </button>
        </section>
      </div>
    </div>
  );
}
