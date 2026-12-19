import { LoraPaste } from "./LoraPaste";
import { toggleLora } from "../../shared/loras";
import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Plus,
  X,
  Layers3,
} from "lucide-react";
import type {
  LoraGroup,
  LoraItem,
  LoraLibrary,
  LoraResource,
} from "../../shared/loras";
import type { StageSettings } from "../../shared/stage-generation";

function Thumb({ resource: r }: { resource?: LoraResource }) {
  const [failed, fail] = useState(false);
  return r?.preview && !failed ? (
    <img
      alt=""
      loading="lazy"
      src={"tkasset://lora/" + r.id + "?v=" + (r.previewKey || "0")}
      onError={() => fail(true)}
    />
  ) : (
    <Layers3 size={17} />
  );
}
const key = (path: string) => path.replaceAll("\\", "/").toLowerCase();
const short = (path: string) =>
  path
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.safetensors$/i, "");
const dragType = "application/x-tk-stage-lora";
export function StageLoras({
  c,
  patch,
  library,
  saved,
}: {
  c: StageSettings;
  patch: (v: Partial<StageSettings>) => void;
  library?: LoraLibrary;
  saved: (group: LoraGroup) => void;
}) {
  const [open, show] = useState(false),
    [q, search] = useState(""),
    [limit, more] = useState(60),
    [name, rename] = useState(""),
    [message, status] = useState(""),
    [saving, saveBusy] = useState(false);
  const stack = c.loraStack,
    groups = library?.groups ?? [],
    group = groups.find((g) => g.id === c.group);
  const resources = useMemo(
    () => new Map(library?.resources.map((r) => [r.path, r])),
    [library],
  );
  const matches = useMemo(() => {
    const terms = key(q).trim().split(/\s+/);
    return (library?.resources ?? []).filter((r) => {
      const s = key(
        [r.path, r.name, r.baseModel, ...r.categories, ...r.trainedWords].join(
          " ",
        ),
      );
      return terms.every((t) => s.includes(t));
    });
  }, [library, q]);
  const chosen = new Set(stack.map((v) => key(v.path)));
  const modified =
    group && JSON.stringify(stack) !== JSON.stringify(group.items);
  const [compact, fold] = useState(stack.length > 0);
  const enabled = c.lorasEnabled !== false;
  function change(loraStack: LoraItem[]) {
    status("");
    patch({ loraStack });
  }
  function edit(i: number, changeTo: Partial<LoraItem>) {
    change(stack.map((v, j) => (j === i ? { ...v, ...changeTo } : v)));
  }
  function move(i: number, to: number) {
    if (
      !Number.isInteger(i) ||
      i < 0 ||
      i >= stack.length ||
      to < 0 ||
      to >= stack.length ||
      to === i
    )
      return;
    const next = stack.slice();
    next.splice(to, 0, next.splice(i, 1)[0]);
    change(next);
  }
  function load(id: string) {
    fold(false);
    const drafts = { ...c.loraDrafts, [c.group || "manual"]: stack };
    const target = groups.find((g) => g.id === id);
    patch({
      group: id,
      loraDrafts: drafts,
      loraStack: drafts[id || "manual"] ?? target?.items ?? [],
    });
    status("");
    rename("");
  }
  async function save(replace: boolean) {
    const title = replace ? group?.name : name.trim();
    if (!title || !stack.length || saving) return;
    if (
      !replace &&
      groups.some((g) => g.source === "canvas" && g.name === title)
    ) {
      status("已有同名 Canvas 组，请换个名称或选中该组保存修改。");
      return;
    }
    saveBusy(true);
    try {
      const next = await window.desktop.loraSaveGroup({
        id: replace ? group!.id : crypto.randomUUID(),
        name: title,
        source: "canvas",
        items: stack,
        updated: new Date().toISOString(),
      });
      saved(next);
      patch({
        group: next.id,
        loraDrafts: {
          ...c.loraDrafts,
          [c.group || "manual"]: stack,
          [next.id]: next.items,
        },
      });
      rename("");
      status("已保存到 Canvas · " + title);
    } catch (e) {
      status(String(e));
    } finally {
      saveBusy(false);
    }
  }
  return (
    <fieldset
      className="stage-loras"
      disabled={saving}
      aria-label="LoRA 编辑器"
    >
      <section>
        <label>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => patch({ lorasEnabled: e.target.checked })}
          />
          启用 LoRA
        </label>
        {!enabled && (
          <small>已关闭 · 保留 {stack.length} 项，不加载模型或触发词</small>
        )}
        {enabled && (
          <>
            <select
              aria-label="LoRA 组"
              value={c.group}
              onChange={(e) => load(e.target.value)}
            >
              <option value="">自由搭配</option>
              {c.group && !group && <option value={c.group}>本机快照</option>}
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {g.source === "toolkit" ? "Toolkit" : "Canvas"}
                </option>
              ))}
            </select>
            <button
              className="graph-primary"
              aria-expanded={open}
              onClick={() => {
                fold(false);
                show(!open);
              }}
            >
              <Plus size={13} /> 添加 LoRA
            </button>
            <small>
              {enabled
                ? stack.filter((v) => v.enabled && (v.weight || v.clipWeight))
                    .length
                : 0}{" "}
              / {stack.length} 生效
            </small>
            <label>
              <input
                type="checkbox"
                checked={c.triggers}
                disabled={!enabled}
                onChange={(e) => patch({ triggers: e.target.checked })}
              />
              附加触发词
            </label>
            {c.triggers && (
              <select
                aria-label="触发词来源"
                value={c.nativeTriggers ? "tk" : "canvas"}
                onChange={(e) =>
                  patch({ nativeTriggers: e.target.value === "tk" })
                }
              >
                <option value="canvas">Canvas 资源词</option>
                <option value="tk">TK 节点输出</option>
              </select>
            )}
            <button aria-expanded={!compact} onClick={() => fold(!compact)}>
              {compact ? "编辑权重与存组" : "收起列表"}
            </button>
          </>
        )}
      </section>
      {enabled && compact && stack.length > 0 && (
        <div className="sg-weights">
          {stack.map((v) => (
            <button
              key={v.path}
              title={v.path + " · 展开调整权重"}
              data-off={!v.enabled}
              onClick={() => fold(false)}
            >
              <span>{short(v.path)}</span>
              <strong>
                {v.enabled
                  ? v.weight === v.clipWeight
                    ? v.weight
                    : v.weight + " / " + v.clipWeight
                  : "已停用"}
              </strong>
            </button>
          ))}
        </div>
      )}
      {enabled && !compact && (
        <>
          <LoraPaste
            key={c.group}
            library={library}
            stack={stack}
            change={change}
          />
          {open && (
            <div className="sl-picker">
              <section>
                <input
                  type="search"
                  autoFocus
                  aria-label="搜索已有 LoRA"
                  value={q}
                  placeholder="搜索名称、路径、分类、触发词"
                  onChange={(e) => {
                    search(e.target.value);
                    more(60);
                  }}
                />
                <small>{matches.length} 个</small>
                <button onClick={() => show(false)}>完成</button>
              </section>
              <div className="sl-results">
                {matches.slice(0, limit).map((r) => {
                  const added = chosen.has(key(r.path));
                  return (
                    <button
                      key={r.id}
                      title={r.path}
                      aria-label={"添加 LoRA " + r.path}
                      disabled={added || stack.length >= 64}
                      onClick={() =>
                        change([
                          ...stack,
                          {
                            path: r.path,
                            weight: 1,
                            clipWeight: 1,
                            enabled: true,
                          },
                        ])
                      }
                    >
                      <Thumb resource={r} />
                      <span>
                        <b>{r.name}</b>
                        <small>{r.path}</small>
                      </span>
                      {added ? "已添加" : "＋"}
                    </button>
                  );
                })}
                {!matches.length && (
                  <small>
                    {library?.resources.length
                      ? "没有匹配的 LoRA"
                      : "未读到 LoRA，请检查 ComfyUI 连接并刷新模型"}
                  </small>
                )}
                {matches.length > limit && (
                  <button onClick={() => more(limit + 60)}>显示更多</button>
                )}
              </div>
            </div>
          )}
          {stack.length >= 64 && <small>已达 64 项，请先移除再添加。</small>}
          {stack.length > 0 && (
            <>
              <section>
                <button
                  onClick={() => change(stack.map((v) => toggleLora(v, true)))}
                >
                  全开
                </button>
                <button
                  onClick={() =>
                    change(stack.map((v) => ({ ...v, enabled: false })))
                  }
                >
                  全关
                </button>
                <button
                  onClick={() => {
                    patch({ lastStack: stack, loraStack: [] });
                    status("");
                  }}
                >
                  清空列表
                </button>
                <small>
                  {enabled
                    ? "拖动排序 · 启用零权重项时默认设为 1 · 移除不删文件"
                    : "当前整组已暂停，生图不加载 LoRA"}
                </small>
              </section>
              <div className="sl-stack">
                {stack.map((v, i) => {
                  const r = resources.get(v.path),
                    label = short(v.path);
                  return (
                    <div
                      key={v.path + i}
                      className="sl-row"
                      data-off={!enabled || !v.enabled}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes(dragType))
                          e.preventDefault();
                      }}
                      onDrop={(e) => {
                        const s = e.dataTransfer.getData(dragType);
                        if (s) {
                          e.preventDefault();
                          e.stopPropagation();
                          move(Number(s), i);
                        }
                      }}
                    >
                      <span
                        draggable
                        title="拖动排序"
                        onDragStart={(e) => {
                          e.stopPropagation();
                          e.dataTransfer.setData(dragType, String(i));
                        }}
                      >
                        <GripVertical size={15} />
                      </span>
                      <Thumb resource={r} />
                      <input
                        type="checkbox"
                        aria-label={"启用 " + v.path}
                        checked={v.enabled}
                        onChange={(e) =>
                          edit(i, toggleLora(v, e.target.checked))
                        }
                      />
                      <b title={v.path}>
                        {library && !r ? "缺失 · " : ""}
                        {label}
                      </b>
                      {(["weight", "clipWeight"] as const).map((k) => (
                        <label key={k}>
                          {k === "weight" ? "模型" : "CLIP"}
                          <input
                            type="number"
                            aria-label={
                              (k === "weight" ? "模型权重 " : "CLIP 权重 ") +
                              v.path
                            }
                            min={-20}
                            max={20}
                            step=".05"
                            value={v[k]}
                            onChange={(e) =>
                              edit(i, {
                                [k]: Math.max(
                                  -20,
                                  Math.min(20, Number(e.target.value)),
                                ),
                              })
                            }
                          />
                        </label>
                      ))}
                      <button
                        title="上移"
                        aria-label={"上移 " + v.path}
                        disabled={!i}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        title="下移"
                        aria-label={"下移 " + v.path}
                        disabled={i === stack.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        title="从列表移除"
                        aria-label={"移除 " + v.path}
                        onClick={() => change(stack.filter((_, j) => j !== i))}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <section>
            {!stack.length && c.lastStack?.length ? (
              <button onClick={() => change(c.lastStack!)}>
                恢复清空前的列表
              </button>
            ) : null}
            {modified && (
              <button onClick={() => change(group.items)}>恢复组默认值</button>
            )}
            {group?.source === "canvas" && (
              <button
                disabled={!modified || !stack.length}
                onClick={() => void save(true)}
              >
                保存修改
              </button>
            )}
            <input
              aria-label="新 LoRA 组名"
              placeholder="新组名称"
              maxLength={120}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
            <button
              disabled={!name.trim() || !stack.length}
              onClick={() => void save(false)}
            >
              另存为新组
            </button>
            <small>
              {message ||
                (group?.source === "toolkit"
                  ? "Toolkit 原组只读，调整后可另存"
                  : "项目自动保留各组调整")}
            </small>
          </section>
        </>
      )}
    </fieldset>
  );
}
