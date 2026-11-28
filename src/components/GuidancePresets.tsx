import { useState } from "react";
import { BookmarkPlus, Check, Pencil, Trash2 } from "lucide-react";
import {
  applyGuidance,
  deleteGuidancePreset,
  guidanceCatalog,
  guidanceSource,
  isBuiltinGuidance,
  saveGuidancePreset,
  type GuidancePreset,
} from "../../shared/guidance";
import { useAi } from "../core/ai";
import { useStore } from "../core/store";

/**
 * 指导词预设：选一条应用，或把当前文本存成新预设；自定义预设可改名与删除，
 * 内置预设只读（避免用户把内置文案改坏后无法恢复）。
 */
export default function GuidancePresets({
  field,
}: {
  field: "instruction" | "agentInstruction";
}) {
  const config = useAi((s) => s.config);
  const [picked, setPicked] = useState("builtin-default"),
    [editing, setEditing] = useState<null | { id?: string; name: string }>(
      null,
    ),
    [mode, setMode] = useState<GuidancePreset["mode"]>("append"),
    [error, setError] = useState("");
  if (!config) return null;
  const list = guidanceCatalog(config.guidancePresets),
    current = list.find((p) => p.id === picked) ?? list[0],
    source = current ? guidanceSource(current) : null,
    notify = (text: string) => useStore.getState().notify(text);
  const persist = async (presets: GuidancePreset[]) => {
    useAi.getState().patch({ guidancePresets: presets });
    await useAi.getState().save();
  };
  const write = async () => {
    setError("");
    try {
      const next = saveGuidancePreset(config.guidancePresets, {
        id: editing?.id,
        name: editing?.name ?? "",
        mode,
        instruction: current?.instruction ?? "",
      });
      await persist(next);
      const saved = next[next.length - 1];
      setPicked(editing?.id ? picked : saved.id);
      setEditing(null);
      notify(editing?.id ? "预设已更新" : "预设已保存");
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  };
  const remove = async () => {
    setError("");
    try {
      await persist(deleteGuidancePreset(config.guidancePresets, picked));
      setPicked("builtin-default");
      notify("预设已删除");
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  };
  return (
    <div className="guidance-presets" data-testid="guidance-presets">
      <div className="guidance-row">
        <select
          aria-label="指导词预设"
          data-testid="guidance-select"
          value={picked}
          onChange={(e) => {
            setPicked(e.target.value);
            setEditing(null);
            setError("");
          }}
        >
          {list.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {isBuiltinGuidance(p.id) ? "" : "（自定义）"}
            </option>
          ))}
        </select>
        <button
          type="button"
          data-testid="guidance-apply"
          title="把这条预设写进当前指导词"
          onClick={() => {
            const value = applyGuidance(
              config[field],
              current ?? { mode: "append", instruction: "" },
            );
            useAi
              .getState()
              .patch(
                field === "instruction"
                  ? { instruction: value }
                  : { agentInstruction: value },
              );
            notify(
              (current?.mode === "replace" ? "已替换指导词" : "已追加指导词") +
                (item(current) ? `：${item(current)}` : ""),
            );
          }}
        >
          <Check size={14} />
          应用
        </button>
        <button
          type="button"
          data-testid="guidance-save"
          title="把当前指导词另存为自定义预设"
          onClick={() => {
            setEditing({
              name: `${current?.name ?? "指导词"} 副本`.slice(0, 120),
            });
            setMode("append");
            setError("");
          }}
        >
          <BookmarkPlus size={14} />
          另存为
        </button>
        <button
          type="button"
          data-testid="guidance-update"
          disabled={!current || isBuiltinGuidance(current.id)}
          title={
            current && isBuiltinGuidance(current.id)
              ? "内置预设只读；用「另存为」创建可改的副本"
              : "用当前指导词覆盖这条自定义预设"
          }
          onClick={() => {
            if (!current) return;
            setEditing({ id: current.id, name: current.name });
            setMode(current.mode);
            setError("");
          }}
        >
          <Pencil size={14} />
          更新
        </button>
        <button
          type="button"
          data-testid="guidance-delete"
          disabled={!current || isBuiltinGuidance(current.id)}
          title="删除这条自定义预设"
          onClick={() => void remove()}
        >
          <Trash2 size={14} />
          删除
        </button>
      </div>
      {editing && (
        <div className="guidance-edit">
          <input
            aria-label="预设名称"
            data-testid="guidance-name"
            placeholder="预设名称"
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
          />
          <select
            aria-label="预设应用方式"
            value={mode}
            onChange={(e) => setMode(e.target.value as GuidancePreset["mode"])}
          >
            <option value="append">追加在现有指导词之后</option>
            <option value="replace">替换现有指导词</option>
          </select>
          <button
            type="button"
            className="primary"
            onClick={() => void write()}
          >
            {editing.id ? "保存修改" : "保存预设"}
          </button>
          <button type="button" onClick={() => setEditing(null)}>
            取消
          </button>
        </div>
      )}
      {source && (
        <div className="guidance-source" data-testid="guidance-source">
          <span>
            规则原文：<code>{source.title}</code>
          </span>
          <small>{source.origin}</small>
          <small>sha256 {source.sha256.slice(0, 12)}</small>
          {current?.note && <small className="note">{current.note}</small>}
        </div>
      )}
      {error && (
        <div className="guidance-error" role="alert">
          {error}
        </div>
      )}
      <p className="hint">
        预设只改内容侧重（写多少、是否写互动与遮挡），不改输出格式与锁；
        {field === "instruction"
          ? "应用后写入「本次指导」。"
          : "应用后写入 Agent 指导词。"}
      </p>
    </div>
  );
}

function item(preset: GuidancePreset | undefined) {
  return preset && !isBuiltinGuidance(preset.id) ? preset.name : "";
}
