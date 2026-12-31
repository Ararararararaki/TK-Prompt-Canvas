import { characterLabel, seriesSearchNames } from "../../shared/character-localization";
import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Plus, Sparkles, TextCursorInput, Trash2, Users } from "lucide-react";
import {
  captureGraphNodePreset,
  deleteGraphPreset,
  GRAPH_PRESET_NAME_LIMIT,
  graphCharacterGroupsSchema,
  graphInstructionPresetsSchema,
  graphNodePresetsSchema,
  matchesGraphSearch,
  saveGraphPreset,
  type GraphCharacterGroup,
  type GraphInstructionPreset,
  type GraphNodePreset,
} from "../../shared/graph-presets";
import { GRAPH_SKILLS } from "../../shared/graph-prompt-options";
import { presetSaveError, useAi } from "../core/ai";
import { placePromptText } from "../core/actions";
import { useStore } from "../core/store";
import { isWorkflowView } from "../core/workbench-view";
import {
  addGraphNodePreset,
  applyPresetToGraphNode,
  graphNodePresetMime,
} from "../core/graph-node-presets";
import {
  characterAccent,
  usePuzzleBus,
  useWorkbenchMode,
  type ResourcePayload,
} from "../core/workbench-drop";
import { roleLabels } from "./graph-roles";

type PresetSubTab = "nodes" | "groups" | "instructions" | "templates";

const promptTemplates = [
  "人物与外观",
  "服装与造型",
  "动作与姿态",
  "场景与光影",
  "全局描述",
];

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

function beginResourceDrag(
  event: ReactPointerEvent<HTMLElement>,
  payload: ResourcePayload,
  label: string,
  sublabel?: string,
  accent?: string,
) {
  const interactive = (event.target as HTMLElement).closest(
    "button, input, select",
  );
  if (
    event.button !== 0 ||
    (interactive && interactive !== event.currentTarget)
  )
    return;
  const startX = event.clientX;
  const startY = event.clientY;
  const rect = event.currentTarget.getBoundingClientRect();
  let active = false;
  let lastX = startX;
  let tilt = 0;

  const onMove = (ev: PointerEvent) => {
    if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6)
      return;
    active = true;
    const vx = ev.clientX - lastX;
    lastX = ev.clientX;
    tilt += (Math.max(-8, Math.min(8, vx * 0.5)) - tilt) * 0.25;
    usePuzzleBus.getState().setDrag({
      payload,
      label,
      sublabel,
      accent,
      x: ev.clientX,
      y: ev.clientY,
      width: Math.min(220, rect.width),
      height: Math.min(84, rect.height),
      tilt,
      altKey: ev.altKey,
    });
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

const EMPTY_GROUPS: NonNullable<ReturnType<typeof useAi.getState>["config"]>["graphCharacterGroups"] = [];
const EMPTY_INSTRUCTIONS: NonNullable<ReturnType<typeof useAi.getState>["config"]>["graphInstructionPresets"] = [];

export default function GraphNodePresetLibrary({
  query,
  selectedId,
}: {
  query: string;
  selectedId?: string;
}) {
  const project = useStore((s) => s.project);
  const workflowMode = useWorkbenchMode((s) => s.workflowMode);
  const inPuzzle = isWorkflowView(project) && workflowMode === "puzzle";
  const presets = useAi((s) => s.config?.graphNodePresets);
  const charGroupsRaw = useAi((s) => s.config?.graphCharacterGroups);
  const instructionPresetsRaw = useAi((s) => s.config?.graphInstructionPresets);
  const charGroups = charGroupsRaw ?? EMPTY_GROUPS;
  const instructionPresets = instructionPresetsRaw ?? EMPTY_INSTRUCTIONS;
  const target = useStore((s) =>
    s.project.promptGraph.nodes.find(({ id }) => id === selectedId),
  );
  const canApply =
    !target?.disabled &&
    (target?.kind === "transform" || target?.kind === "combine");
  const [subTab, setSubTab] = useState<PresetSubTab>("nodes");
  const [edit, setEdit] = useState<{
    id: string;
    name: string;
    include: boolean;
  } | null>(null);
  const [editGroup, setEditGroup] = useState<{ id: string; name: string } | null>(
    null,
  );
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

  async function persistNodes(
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

  async function persistGroups(
    change: (current: GraphCharacterGroup[]) => GraphCharacterGroup[],
    text: string,
  ) {
    setNotice(undefined);
    setSaving(true);
    try {
      await useAi.getState().savePresetConfig("graphCharacterGroups", change);
      setEditGroup(null);
      setConfirmId("");
      setNotice({ text });
    } catch (cause) {
      setNotice({ text: presetSaveError(cause), error: true });
    } finally {
      setSaving(false);
    }
  }

  async function persistInstructions(
    change: (current: GraphInstructionPreset[]) => GraphInstructionPreset[],
    text: string,
  ) {
    setNotice(undefined);
    setSaving(true);
    try {
      await useAi.getState().savePresetConfig("graphInstructionPresets", change);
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
    void persistNodes(
      (current) => saveGraphPreset(graphNodePresetsSchema, current, {...next,blankDefault:preset.blankDefault}, true),
      "已更新节点预设",
    );
  }

  const visibleNodes = presets?.filter((preset) =>
    matchesGraphSearch(query, [
      preset.name,
      ...Object.values(summary(preset)),
      preset.instruction ?? "",
    ]),
  );
  const visibleGroups = charGroups.filter((group) =>
    matchesGraphSearch(query, [
      group.name,
      ...group.members.map(
        (m) =>
          `${m.character.name} ${characterLabel(m.character)} ${seriesSearchNames(m.character.series).join(" ")} ${m.character.id} ${m.replaceTarget ?? ""}`,
      ),
    ]),
  );
  const visibleInstructions = instructionPresets.filter((item) =>
    matchesGraphSearch(query, [item.name, item.text]),
  );
  const visibleTemplates = promptTemplates.filter((name) =>
    name.includes(query.trim()),
  );

  return (
    <div className="graph-preset-library">
      <div className="preset-subtabs" role="tablist" aria-label="预设分类">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "nodes"}
          className={subTab === "nodes" ? "active" : ""}
          onClick={() => {
            setSubTab("nodes");
            setConfirmId("");
          }}
        >
          节点{presets?.length ? ` ${presets.length}` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "groups"}
          className={subTab === "groups" ? "active" : ""}
          onClick={() => {
            setSubTab("groups");
            setConfirmId("");
          }}
        >
          人物组{charGroups.length ? ` ${charGroups.length}` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "instructions"}
          className={subTab === "instructions" ? "active" : ""}
          onClick={() => {
            setSubTab("instructions");
            setConfirmId("");
          }}
        >
          额外修改{instructionPresets.length ? ` ${instructionPresets.length}` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "templates"}
          className={subTab === "templates" ? "active" : ""}
          onClick={() => {
            setSubTab("templates");
            setConfirmId("");
          }}
        >
          文字
        </button>
      </div>

      {notice && (
        <small
          className={notice.error ? "graph-preset-error" : "hint"}
          role={notice.error ? "alert" : "status"}
          title={notice.text}
        >
          {notice.text}
        </small>
      )}

      {subTab === "nodes" && (
        <>
          {visibleNodes?.length === 0 && (
            <p className="hint">
              {presets?.length
                ? "没有匹配的节点预设"
                : "可在工作流卡片详情中存为节点预设。"}
            </p>
          )}
          {visibleNodes?.map((preset) => {
            const info = summary(preset);
            return (
              <article
                key={preset.id}
                className="graph-preset-card"
                aria-label={preset.name}
                draggable={!inPuzzle && edit?.id !== preset.id}
                onPointerDown={(e) => {
                  if (!inPuzzle || edit?.id === preset.id) return;
                  beginResourceDrag(
                    e,
                    { kind: "node-preset", preset },
                    preset.name,
                    `${info.kind} · ${info.skill}`,
                  );
                }}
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
                            setEdit({
                              ...edit,
                              include: e.currentTarget.checked,
                            })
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
                    {inPuzzle ? (
                      <button
                        type="button"
                        className="graph-button"
                        onClick={(e) => {
                          const rect = e.currentTarget
                            .closest("article")
                            ?.getBoundingClientRect();
                          usePuzzleBus.getState().dispatchAction({
                            payload: { kind: "node-preset", preset },
                            intent: "apply",
                            sourceRect: rect
                              ? {
                                  left: rect.left,
                                  top: rect.top,
                                  width: rect.width,
                                  height: rect.height,
                                }
                              : undefined,
                            label: preset.name,
                          });
                        }}
                      >
                        套用到当前组
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="graph-button"
                        onClick={() => addGraphNodePreset(preset)}
                      >
                        加入画布
                      </button>
                    )}
                    {!inPuzzle && (
                      <button
                        type="button"
                        className="graph-button"
                        disabled={!canApply}
                        title={
                          canApply
                            ? target.label
                            : "先在工作流选中一张处理卡或组合卡"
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
                    )}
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
                        if (confirmId !== preset.id)
                          return setConfirmId(preset.id);
                        void persistNodes(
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
        </>
      )}

      {subTab === "groups" && (
        <>
          {visibleGroups.length === 0 && (
            <p className="hint">
              {charGroups.length
                ? "没有匹配的人物组合"
                : "在拼图工作台配好一组角色后，点「存为人物组」即可在这里一键复用。"}
            </p>
          )}
          {visibleGroups.map((group) => (
            <article
              key={group.id}
              className="graph-preset-card preset-group-card"
              aria-label={`人物组合 ${group.name}`}
              onPointerDown={(e) => {
                if (!inPuzzle || editGroup?.id === group.id) return;
                beginResourceDrag(
                  e,
                  { kind: "character-group", group },
                  group.name,
                  `${group.members.length} 位角色 · 整组嵌入`,
                  characterAccent(group.members[0]?.character.id ?? group.id),
                );
              }}
            >
              <div className="preset-group-head">
                <span className="preset-dot-stack">
                  {group.members.slice(0, 5).map((m) => (
                    <span
                      key={m.character.id}
                      className="preset-color-dot"
                      style={{ background: characterAccent(m.character.id) }}
                    />
                  ))}
                </span>
                <strong title={group.name}>{group.name}</strong>
                <small>{group.members.length} 人</small>
              </div>
              <small className="preset-group-members">
                {group.members
                  .map(
                    (m) =>
                      `${characterLabel(m.character)}${m.replaceTarget ? `(${m.replaceTarget})` : ""}`,
                  )
                  .join(" · ")}
              </small>
              {editGroup?.id === group.id ? (
                <div className="graph-preset-editor">
                  <input
                    aria-label="编辑人物组合名称"
                    maxLength={GRAPH_PRESET_NAME_LIMIT}
                    disabled={saving}
                    value={editGroup.name}
                    onChange={(e) =>
                      setEditGroup({
                        ...editGroup,
                        name: e.currentTarget.value,
                      })
                    }
                  />
                  <div className="graph-preset-row">
                    <button
                      type="button"
                      className="graph-button"
                      disabled={saving}
                      onClick={() =>
                        void persistGroups(
                          (current) =>
                            saveGraphPreset(
                              graphCharacterGroupsSchema,
                              current,
                              { ...group, name: editGroup.name },
                              true,
                            ),
                          "已重命名人物组合",
                        )
                      }
                    >
                      保存
                    </button>
                    <button
                      type="button"
                      className="graph-button"
                      disabled={saving}
                      onClick={() => setEditGroup(null)}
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
                    onClick={(e) => {
                      const rect = e.currentTarget
                        .closest("article")
                        ?.getBoundingClientRect();
                      useWorkbenchMode.getState().setWorkflowMode("puzzle");
                      if (!isWorkflowView(useStore.getState().project))
                        useStore
                          .getState()
                          .workspace({ editorView: "workflow" });
                      usePuzzleBus.getState().dispatchAction({
                        payload: { kind: "character-group", group },
                        intent: "attach",
                        sourceRect: rect
                          ? {
                              left: rect.left,
                              top: rect.top,
                              width: rect.width,
                              height: rect.height,
                            }
                          : undefined,
                        label: group.name,
                        accent: characterAccent(
                          group.members[0]?.character.id ?? group.id,
                        ),
                      });
                    }}
                  >
                    <Users size={12} /> 嵌入当前组
                  </button>
                  <button
                    type="button"
                    className="graph-button"
                    disabled={saving}
                    onClick={() => {
                      setConfirmId("");
                      setEditGroup({ id: group.id, name: group.name });
                    }}
                  >
                    改名
                  </button>
                  <button
                    type="button"
                    className="graph-button"
                    disabled={saving}
                    onBlur={() => setConfirmId("")}
                    onClick={() => {
                      if (confirmId !== group.id) return setConfirmId(group.id);
                      void persistGroups(
                        (current) => deleteGraphPreset(current, group.id),
                        "已删除人物组合",
                      );
                    }}
                  >
                    {confirmId === group.id ? "确认删除" : "删除"}
                  </button>
                </div>
              )}
            </article>
          ))}
        </>
      )}

      {subTab === "instructions" && (
        <>
          {visibleInstructions.length === 0 && (
            <p className="hint">
              {instructionPresets.length
                ? "没有匹配的额外修改预设"
                : "在工作流「额外修改 / 本步要求」或快捷反推中保存的常用要求会出现在这里。"}
            </p>
          )}
          {visibleInstructions.map((item) => (
            <article
              key={item.id}
              className="graph-preset-card"
              aria-label={`额外修改预设 ${item.name}`}
              onPointerDown={(e) => {
                if (!inPuzzle) return;
                beginResourceDrag(
                  e,
                  { kind: "instruction-preset", preset: item },
                  item.name,
                  item.text.slice(0, 40),
                );
              }}
            >
              <strong title={item.name}>
                <Sparkles size={12} style={{ verticalAlign: -1, marginRight: 4 }} />
                {item.name}
              </strong>
              <small title={item.text}>{item.text}</small>
              <div className="graph-preset-row">
                {inPuzzle && (
                  <button
                    type="button"
                    className="graph-button"
                    onClick={(e) => {
                      const rect = e.currentTarget
                        .closest("article")
                        ?.getBoundingClientRect();
                      usePuzzleBus.getState().dispatchAction({
                        payload: { kind: "instruction-preset", preset: item },
                        intent: "apply",
                        sourceRect: rect
                          ? {
                              left: rect.left,
                              top: rect.top,
                              width: rect.width,
                              height: rect.height,
                            }
                          : undefined,
                        label: item.name,
                      });
                    }}
                  >
                    应用到当前组
                  </button>
                )}
                <button
                  type="button"
                  className="graph-button"
                  disabled={saving}
                  onBlur={() => setConfirmId("")}
                  onClick={() => {
                    if (confirmId !== item.id) return setConfirmId(item.id);
                    void persistInstructions(
                      (current) => deleteGraphPreset(current, item.id),
                      "已删除额外修改预设",
                    );
                  }}
                >
                  <Trash2 size={11} />
                  {confirmId === item.id ? "确认" : "删除"}
                </button>
              </div>
            </article>
          ))}
        </>
      )}

      {subTab === "templates" && (
        <div className="prompt-library">
          {visibleTemplates.map((name) => (
            <button
              type="button"
              className="prompt-template"
              key={name}
              onClick={(e) => {
                if (inPuzzle) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  usePuzzleBus.getState().dispatchAction({
                    payload: { kind: "prompt-template", name },
                    intent: "reference",
                    sourceRect: {
                      left: rect.left,
                      top: rect.top,
                      width: rect.width,
                      height: rect.height,
                    },
                    label: name,
                  });
                } else {
                  placePromptText(name, name);
                }
              }}
            >
              <TextCursorInput size={15} />
              <span>{name}</span>
              <Plus size={14} />
            </button>
          ))}
          {!visibleTemplates.length && (
            <p className="hint">没有匹配的提示词模板</p>
          )}
        </div>
      )}
    </div>
  );
}
