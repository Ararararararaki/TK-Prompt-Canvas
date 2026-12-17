import {LoraPaste} from "./LoraPaste";
import {toggleLora} from "../../shared/loras";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Layers3,
  Search,
  Plus,
  X,
  RefreshCw,
  LoaderCircle,
  ArrowUp,
  ArrowDown,
  Save,
  Image,
  ChevronRight,
  Check,
  Copy,
} from "lucide-react";
import type { LoraItem, LoraLibrary, LoraResource } from "../../shared/loras";
import { stackSyntax } from "../../shared/loras";
import { useStore } from "../core/store";
import { Dialog } from "./Controls";
import WorkflowPanel from "./WorkflowPanel";
function Preview({
  resource,
  compact = false,
}: {
  resource: LoraResource;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(
    () => setFailed(false),
    [resource.id, resource.previewKey, resource.preview],
  );
  return resource.preview && !failed ? (
    <img
      src={`tkasset://lora/${resource.id}?v=${resource.previewKey || "0"}`}
      alt={compact ? "" : resource.name}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  ) : compact ? (
    <Layers3 size={23} strokeWidth={1} />
  ) : (
    <span className="lora-no-preview">
      <Image size={22} strokeWidth={1} />
      <small>{failed ? "预览暂不可读，可选择本地图片" : "尚未读取预览"}</small>
    </span>
  );
}

function Weight({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
}) {
  const [draft, setDraft] = useState(value),
    active = useRef(false);
  useEffect(() => {
    if (!active.current) setDraft(value);
  }, [value]);
  const commit = () => {
    active.current = false;
    if (draft !== value) onChange(draft);
  };
  return (
    <div className="lora-weight">
      <input
        aria-label={label + " 滑块"}
        type="range"
        min={Math.min(-2, value)}
        max={Math.max(2, value)}
        step="0.05"
        value={draft}
        onPointerDown={() => (active.current = true)}
        onChange={(e) => {
          active.current = true;
          setDraft(Number(e.target.value));
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <input
        aria-label={label}
        type="number"
        min={-20}
        max={20}
        step="0.05"
        value={draft}
        onFocus={() => (active.current = true)}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v >= -20 && v <= 20) setDraft(v);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </div>
  );
}

export default function GenerationStudio({
  onClose,
  initialTab = "loras",
}: {
  onClose: () => void;
  initialTab?: "loras" | "workflow";
}) {
  const p = useStore((s) => s.project),
    stack = p.generation.loraStack;
  const [library, setLibrary] = useState<LoraLibrary | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [url, setUrl] = useState("http://127.0.0.1:8188"),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [base, setBase] = useState("");
  const urlEdited = useRef(false);
  const [page, setPage] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [fetching, setFetching] = useState<string[]>([]);
  const [groupName, setGroupName] = useState(""),
    [groupId, setGroupId] = useState(""),
    [independent, setIndependent] = useState(() =>
      stack.some((v) => v.weight !== v.clipWeight),
    ),
    [tab, setTab] = useState(initialTab);
  const load = async () => {
    setBusy(true);
    setError("");
    try {
      const data = await window.desktop.loraLibrary();
      setLibrary(data);
      if (!urlEdited.current) setUrl(data.url);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => setPage(0), [query, category, base]);
  const resources = library?.resources || [],
    byPath = useMemo(
      () => new Map(resources.map((r) => [r.path, r])),
      [resources],
    );
  const filtered = useMemo(
    () =>
      resources.filter(
        (r) =>
          (!category || r.categories.includes(category)) &&
          (!base || r.baseModel === base) &&
          (r.name + " " + r.path + " " + r.trainedWords.join(" "))
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [resources, query, category, base],
  );
  const visible = filtered.slice(page * 18, (page + 1) * 18),
    detail = resources.find((r) => r.id === selected);
  const change = (next: LoraItem[]) =>
    useStore
      .getState()
      .command({ kind: "generation", patch: { loraStack: next } });
  const update = (index: number, patch: Partial<LoraItem>) =>
    change(stack.map((v, i) => (i === index ? { ...v, ...patch } : v)));
  const add = (r: LoraResource) => {
    setSelected(r.id);
    if (stack.some((v) => v.path === r.path)) {
      useStore.getState().notify("已在 LoRA 堆中");
      return;
    }
    change([
      ...stack,
      { path: r.path, enabled: true, weight: 1, clipWeight: 1 },
    ]);
  };
  const info = async (r: LoraResource) => {
    if (fetching.includes(r.id)) return;
    setFetching((v) => [...v, r.id]);
    try {
      const next = await window.desktop.loraInfo(r.id);
      setLibrary((old) =>
        old
          ? {
              ...old,
              resources: old.resources.map((v) => (v.id === r.id ? next : v)),
            }
          : old,
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setFetching((v) => v.filter((id) => id !== r.id));
    }
  };
  const warmed = useRef(false);
  useEffect(() => {
    if (!library || warmed.current) return;
    warmed.current = true;
    const pending = library.resources.filter((r) => !r.preview).slice(0, 8);
    let cursor = 0;
    void Promise.all(
      Array.from({ length: 2 }, async () => {
        while (cursor < pending.length) await info(pending[cursor++]);
      }),
    );
  }, [library]);
  const saveGroup = async () => {
    try {
      const group = await window.desktop.loraSaveGroup({
        id: crypto.randomUUID(),
        name: groupName,
        items: stack,
        updated: new Date().toISOString(),
        source: "canvas",
      });
      setLibrary((old) =>
        old ? { ...old, groups: [...old.groups, group] } : old,
      );
      setGroupId(group.id);
      useStore.getState().notify("LoRA 组已保存");
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Dialog title="生成工作室" onClose={onClose}>
      <div className="generation-studio">
        <div className="generation-nav">
          <button
            className={tab === "loras" ? "active" : ""}
            onClick={() => setTab("loras")}
          >
            <Layers3 size={15} />
            LoRA 资源与堆栈
          </button>
          <button
            className={tab === "workflow" ? "active" : ""}
            onClick={() => setTab("workflow")}
          >
            工作流与提交预览
            <ChevronRight size={13} />
          </button>
          <span className="generation-connection">
            <i className={library ? "connected" : ""} />
            {library ? `ComfyUI ${library.comfyVersion}` : "等待连接"}
          </span>
        </div>
        <div className="generation-connection-form">
          <label>
            现有 ComfyUI
            <input
              aria-label="ComfyUI 地址"
              value={url}
              onChange={(e) => {
                urlEdited.current = true;
                setUrl(e.target.value);
              }}
            />
          </label>
          <button
            disabled={busy}
            onClick={() =>
              void window.desktop
                .comfyUrl(url)
                .then(load)
                .catch((e) => setError(String(e)))
            }
          >
            {busy ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <RefreshCw size={14} />
            )}
            连接与刷新
          </button>
          <span>资源读取自 Toolkit · 新建组保存到 Canvas</span>
        </div>
        {error && (
          <div className="generation-error" role="alert">
            {error}
            <button aria-label="关闭生成错误" onClick={() => setError("")}>
              <X size={12} />
            </button>
          </div>
        )}
        {tab === "loras" ? (
          <div className="lora-workspace">
            <section className="lora-catalog">
              <div className="lora-search">
                <Search size={15} />
                <input
                  aria-label="搜索 LoRA"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="名称、路径或触发词…"
                />
                <select
                  aria-label="LoRA 分类"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">所有分类</option>
                  {library?.categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <select
                  aria-label="LoRA 底模"
                  value={base}
                  onChange={(e) => setBase(e.target.value)}
                >
                  <option value="">所有底模</option>
                  {[...new Set(resources.map((r) => r.baseModel))]
                    .sort()
                    .map((b) => (
                      <option key={b}>{b}</option>
                    ))}
                </select>
              </div>
              <div className="lora-catalog-heading">
                <span>
                  {filtered.length} 个 LoRA ·{" "}
                  {resources.filter((r) => r.preview).length} 张已知预览
                </span>
                <button
                  disabled={!!fetching.length || !visible.length}
                  onClick={() =>
                    void (async () => {
                      for (const r of visible.slice(0, 8)) await info(r);
                    })()
                  }
                >
                  {fetching.length ? (
                    <LoaderCircle size={12} className="spin" />
                  ) : (
                    <Image size={12} />
                  )}
                  读取当前页前 8 项信息与图片
                </button>
              </div>
              <div className="lora-card-grid">
                {busy && !library ? (
                  <div className="generation-loading">
                    <LoaderCircle className="spin" />
                    读取本地模型信息…
                  </div>
                ) : (
                  visible.map((r) => (
                    <article
                      key={r.id}
                      className={
                        "lora-resource " + (selected === r.id ? "selected" : "")
                      }
                      data-testid="lora-card"
                    >
                      <button
                        className="lora-card-image"
                        aria-label={`查看 LoRA ${r.name}`}
                        onClick={() => setSelected(r.id)}
                      >
                        <Preview resource={r} />
                        <span className="lora-base">{r.baseModel}</span>
                      </button>
                      <div className="lora-card-info">
                        <strong title={r.path}>{r.name}</strong>
                        <small>
                          {r.categories.join(" · ") ||
                            r.path.replace(/[\\/][^\\/]+$/, "")}
                        </small>
                        <button
                          aria-label={`添加 LoRA ${r.name}`}
                          className={
                            stack.some((v) => v.path === r.path) ? "added" : ""
                          }
                          onClick={() => add(r)}
                        >
                          {stack.some((v) => v.path === r.path) ? (
                            <Check size={15} />
                          ) : (
                            <Plus size={15} />
                          )}
                        </button>
                      </div>
                    </article>
                  ))
                )}
              </div>
              <div className="lora-pagination">
                <button
                  disabled={page === 0}
                  onClick={() => setPage((v) => v - 1)}
                >
                  上一页
                </button>
                <span>
                  {page + 1} / {Math.max(1, Math.ceil(filtered.length / 18))}
                </span>
                <button
                  disabled={(page + 1) * 18 >= filtered.length}
                  onClick={() => setPage((v) => v + 1)}
                >
                  下一页
                </button>
              </div>
              {detail && (
                <div className="lora-detail">
                  <div>
                    <strong>{detail.name}</strong>
                    <small>{detail.path}</small>
                  </div>
                  <button
                    disabled={fetching.includes(detail.id)}
                    onClick={() => void info(detail)}
                  >
                    {fetching.includes(detail.id) ? (
                      <LoaderCircle size={13} className="spin" />
                    ) : (
                      <RefreshCw size={13} />
                    )}
                    读取信息与预览
                  </button>
                  <button
                    onClick={() =>
                      void (async () => {
                        try {
                          const result = await window.desktop.loraChoosePreview(
                            detail.id,
                          );
                          if (result)
                            setLibrary((old) =>
                              old
                                ? {
                                    ...old,
                                    resources: old.resources.map((r) =>
                                      r.id === result.id ? result : r,
                                    ),
                                  }
                                : old,
                            );
                        } catch (e) {
                          setError(String(e));
                        }
                      })()
                    }
                  >
                    <Image size={13} />
                    选择本地预览图
                  </button>
                  <p>
                    {detail.trainedWords.join(", ") ||
                      "尚无触发词；可从现有 Toolkit 元数据服务读取。"}
                  </p>
                  {detail.trainedWords.length > 0 && (
                    <button
                      onClick={() =>
                        void window.desktop.copyText(
                          detail.trainedWords.join(", "),
                        )
                      }
                    >
                      <Copy size={12} />
                      复制触发词
                    </button>
                  )}
                </div>
              )}
            </section>
            <aside className="lora-stack-panel">
              <div className="lora-stack-heading">
                <Layers3 size={16} />
                <strong>LoRA 堆</strong>
                <span>
                  {stack.filter((v) => v.enabled).length} / {stack.length}
                </span>
                <label>
                  <input
                    type="checkbox"
                    checked={independent}
                    onChange={(e) => setIndependent(e.target.checked)}
                  />
                  独立 CLIP
                </label>
              </div>
              <LoraPaste key={groupId} library={library??undefined} stack={stack} change={items=>{change(items);if(items.some(v=>v.weight!==v.clipWeight))setIndependent(true)}}/>
<div className="lora-group-controls">
                <select
                  aria-label="已保存 LoRA 组"
                  value={groupId}
                  onChange={(e) => {
                    setGroupId(e.target.value);
                    const group = library?.groups.find(
                      (g) => g.id === e.target.value,
                    );
                    if (group) {
                      change(group.items);
                      setGroupName(group.name);
                      if (group.items.some((v) => v.weight !== v.clipWeight))
                        setIndependent(true);
                    }
                  }}
                >
                  <option value="">载入已保存的组…</option>
                  <optgroup label="Canvas 分组">
                    {library?.groups
                      .filter((g) => g.source === "canvas")
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} · {g.items.length}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Toolkit 分组 · 只读">
                    {library?.groups
                      .filter((g) => g.source === "toolkit")
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} · {g.items.length}
                        </option>
                      ))}
                  </optgroup>
                </select>
                <div>
                  <input
                    aria-label="LoRA 组名称"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="给这个组合命名…"
                  />
                  <button
                    disabled={!groupName.trim() || !stack.length}
                    onClick={() => void saveGroup()}
                  >
                    <Save size={13} />
                    另存组
                  </button>
                </div>
              </div>
              <div className="lora-stack-list">
                <AnimatePresence initial={false}>
                  {stack.map((item, i) => {
                    const r = byPath.get(item.path);
                    return (
                      <motion.article
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.16 }}
                        key={item.path}
                        className={
                          "lora-stack-item " + (!item.enabled ? "disabled" : "")
                        }
                        draggable
                        onDragStart={(e) => {
                          (
                            e as unknown as React.DragEvent
                          ).dataTransfer.setData(
                            "application/x-tk-lora-index",
                            String(i),
                          );
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = Number(
                            (
                              e as unknown as React.DragEvent
                            ).dataTransfer.getData(
                              "application/x-tk-lora-index",
                            ),
                          );
                          if (
                            Number.isInteger(from) &&
                            from >= 0 &&
                            from < stack.length &&
                            from !== i
                          ) {
                            const next = [...stack],
                              moved = next.splice(from, 1)[0];
                            next.splice(i, 0, moved);
                            change(next);
                          }
                        }}
                      >
                        <div className="lora-stack-top">
                          <input
                            aria-label={`启用 LoRA ${i + 1}`}
                            type="checkbox"
                            checked={item.enabled}
                            onChange={(e) =>
                              update(i,toggleLora(item,e.target.checked))
                            }
                          />
                          {r ? (
                            <Preview resource={r} compact />
                          ) : (
                            <Layers3 size={23} strokeWidth={1} />
                          )}
                          <div>
                            <strong title={item.path}>
                              {r?.name || item.path}
                            </strong>
                            <small>{r?.baseModel || "资源库中未找到"}</small>
                          </div>
                          <button
                            aria-label={`上移 LoRA ${i + 1}`}
                            disabled={i === 0}
                            onClick={() => {
                              const next = [...stack];
                              [next[i - 1], next[i]] = [next[i], next[i - 1]];
                              change(next);
                            }}
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            aria-label={`下移 LoRA ${i + 1}`}
                            disabled={i === stack.length - 1}
                            onClick={() => {
                              const next = [...stack];
                              [next[i + 1], next[i]] = [next[i], next[i + 1]];
                              change(next);
                            }}
                          >
                            <ArrowDown size={11} />
                          </button>
                          <button
                            aria-label={`移除 LoRA ${i + 1}`}
                            onClick={() =>
                              change(stack.filter((_, k) => i !== k))
                            }
                          >
                            <X size={13} />
                          </button>
                        </div>
                        <Weight
                          label={`LoRA ${i + 1} 模型权重`}
                          value={item.weight}
                          onChange={(weight) =>
                            update(i, {
                              weight,
                              ...(!independent ? { clipWeight: weight } : {}),
                            })
                          }
                        />
                        {independent && (
                          <Weight
                            label={`LoRA ${i + 1} CLIP 权重`}
                            value={item.clipWeight}
                            onChange={(clipWeight) => update(i, { clipWeight })}
                          />
                        )}
                        <small className="lora-trigger-preview">
                          {r?.trainedWords.join(", ")}
                        </small>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
                {!stack.length && (
                  <div className="lora-stack-empty">
                    <Layers3 size={30} strokeWidth={1} />
                    <p>从左侧添加 LoRA</p>
                    <span>混合角色、画风与细节，再保存成组</span>
                  </div>
                )}
              </div>
              <div className="lora-stack-footer">
                <label>
                  <input
                    type="checkbox"
                    checked={p.generation.includeTriggers}
                    onChange={(e) =>
                      useStore.getState().command({
                        kind: "generation",
                        patch: { includeTriggers: e.target.checked },
                      })
                    }
                  />
                  提交时合入已启用 LoRA 的触发词
                </label>
                <details>
                  <summary>查看实际 LoRA 语法</summary>
                  <pre data-testid="lora-syntax">
                    {stackSyntax(stack) || "空堆栈"}
                  </pre>
                </details>
                {library?.warnings.length ? (
                  <details>
                    <summary>
                      {library.warnings.length} 个已有组需要检查
                    </summary>
                    <pre>{library.warnings.join("\n")}</pre>
                  </details>
                ) : null}
              </div>
            </aside>
          </div>
        ) : (
          <WorkflowPanel />
        )}
      </div>
    </Dialog>
  );
}
