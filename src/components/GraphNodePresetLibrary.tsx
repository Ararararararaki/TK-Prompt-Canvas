import { useEffect, useState } from "react";
import {
  captureGraphNodePreset,
  deleteGraphPreset,
  GRAPH_PRESET_NAME_LIMIT,
  graphNodePresetsSchema,
  matchesGraphSearch,
  saveGraphPreset,
  type GraphNodePreset,
} from "../../shared/graph-presets";
import { GRAPH_SKILLS } from "../../shared/graph-prompt-options";
import { presetSaveError, useAi } from "../core/ai";
import { useStore } from "../core/store";
import {
  addGraphNodePreset,
  applyPresetToGraphNode,
  graphNodePresetMime,
} from "../core/graph-node-presets";
import { roleLabels } from "./graph-roles";

function summary(preset: GraphNodePreset) {
  const { skill, model } = preset.promptOptions;
  return {
    kind: preset.kind === "combine" ? "组合" : roleLabels[preset.role],
    skill:
      typeof skill === "object"
        ? skill.name
        : GRAPH_SKILLS.find(({ id }) => id === (skill ?? "caption"))!.name,
    model: model ?? "跟随全局模型",
  };
}

export default function GraphNodePresetLibrary({
  query,
  selectedId,
}: {
  query: string;
  selectedId?: string;
}) {
  const presets = useAi((s) => s.config?.graphNodePresets);
  const target = useStore((s) =>
    s.project.promptGraph.nodes.find(({ id }) => id === selectedId),
  );
  const canApply =
    !target?.disabled &&
    (target?.kind === "transform" || target?.kind === "combine");
  const [edit, setEdit] = useState<{
    id: string;
    name: string;
    include: boolean;
  } | null>(null);
  const [confirmId, setConfirmId] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    void useAi
      .getState()
      .loadConfig()
      .catch(() =>
        setNotice({ text: "读取预设失败，请重新打开预设页", error: true }),
      );
  }, []);
  async function persist(
    change: (current: GraphNodePreset[]) => GraphNodePreset[],
    text: string,
  ) {
    setNotice(undefined);
    setSaving(true);
    try {
      await useAi.getState().savePresetConfig("graphNodePresets", change);
      setEdit(null);
      setConfirmId("");
      setNotice({ text });
    } catch (cause) {
      setNotice({ text: presetSaveError(cause), error: true });
    } finally {
      setSaving(false);
    }
  }
  function saveEdit(preset: GraphNodePreset, useCurrent: boolean) {
    if (!edit || saving) return;
    const { project } = useStore.getState();
    const node = project.promptGraph.nodes.find(({ id }) => id === selectedId);
    const next =
      useCurrent &&
      node &&
      !node.disabled &&
      (node.kind === "transform" || node.kind === "combine")
        ? captureGraphNodePreset(
            project,
            node,
            preset.id,
            edit.name,
            edit.include,
          )
        : { ...preset, name: edit.name };
    void persist(
      (current) => saveGraphPreset(graphNodePresetsSchema, current, next, true),
      "已更新节点预设",
    );
  }
  const visible = presets?.filter((preset) =>
    matchesGraphSearch(query, [
      preset.name,
      ...Object.values(summary(preset)),
      preset.instruction ?? "",
    ]),
  );
  return (
    <div className="graph-preset-library">
      {notice && (
        <small
          className={notice.error ? "graph-preset-error" : "hint"}
          role={notice.error ? "alert" : "status"}
          title={notice.text}
        >
          {notice.text}
        </small>
      )}
      {visible?.length === 0 && (
        <p className="hint">
          {presets?.length
            ? "没有匹配的节点预设"
            : "可在工作流卡片详情中存为节点预设。"}
        </p>
      )}
      {visible?.map((preset) => {
        const info = summary(preset);
        return (
          <article
            key={preset.id}
            className="graph-preset-card"
            aria-label={preset.name}
            draggable={edit?.id !== preset.id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "copy";
              e.dataTransfer.setData(graphNodePresetMime, preset.id);
            }}
          >
            <strong title={preset.name}>{preset.name}</strong>
            <small>
              {info.kind} ·{" "}
              {preset.instruction === undefined ? "未保存正文" : "已保存正文"}
            </small>
            <small title={info.skill + " · " + info.model}>
              {info.skill} · {info.model}
            </small>
            {edit?.id === preset.id ? (
              <div className="graph-preset-editor">
                <input
                  aria-label="编辑节点预设名称"
                  maxLength={GRAPH_PRESET_NAME_LIMIT}
                  disabled={saving}
                  value={edit.name}
                  onChange={(e) =>
                    setEdit({ ...edit, name: e.currentTarget.value })
                  }
                />
                {canApply && (
                  <label className="graph-preset-toggle">
                    <input
                      type="checkbox"
                      checked={edit.include}
                      disabled={saving}
                      onChange={(e) =>
                        setEdit({ ...edit, include: e.currentTarget.checked })
                      }
                    />
                    更新时一并保存正文
                  </label>
                )}
                <div className="graph-preset-row">
                  <button
                    type="button"
                    className="graph-button"
                    disabled={saving}
                    onClick={() => saveEdit(preset, false)}
                  >
                    保存名称
                  </button>
                  <button
                    type="button"
                    className="graph-button"
                    disabled={saving || !canApply}
                    title={target?.label}
                    onClick={() => saveEdit(preset, true)}
                  >
                    用当前节点更新
                  </button>
                  <button
                    type="button"
                    className="graph-button"
                    disabled={saving}
                    onClick={() => {
                      setEdit(null);
                      setNotice(undefined);
                    }}
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="graph-preset-row">
                <button
                  type="button"
                  className="graph-button"
                  onClick={() => addGraphNodePreset(preset)}
                >
                  加入画布
                </button>
                <button
                  type="button"
                  className="graph-button"
                  disabled={!canApply}
                  title={
                    canApply ? target.label : "先在工作流选中一张处理卡或组合卡"
                  }
                  onClick={() => {
                    if (
                      selectedId &&
                      applyPresetToGraphNode(selectedId, preset)
                    )
                      setNotice({ text: "已应用到 " + target?.label });
                  }}
                >
                  应用到当前节点
                </button>
                <button
                  type="button"
                  className="graph-button"
                  disabled={saving}
                  onClick={() => {
                    setConfirmId("");
                    setNotice(undefined);
                    setEdit({
                      id: preset.id,
                      name: preset.name,
                      include: preset.instruction !== undefined,
                    });
                  }}
                >
                  编辑
                </button>
                <button
                  type="button"
                  className="graph-button"
                  disabled={saving}
                  onBlur={() => setConfirmId("")}
                  onClick={() => {
                    if (confirmId !== preset.id) return setConfirmId(preset.id);
                    void persist(
                      (current) => deleteGraphPreset(current, preset.id),
                      "已删除节点预设",
                    );
                  }}
                >
                  {confirmId === preset.id ? "确认删除" : "删除"}
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
