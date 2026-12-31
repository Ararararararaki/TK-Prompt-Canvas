import { useState } from "react";
import {
  captureGraphNodePreset,
  GRAPH_PRESET_NAME_LIMIT,
  graphNodePresetsSchema,
  saveGraphPreset,
} from "../../shared/graph-presets";
import { presetSaveError, useAi } from "../core/ai";
import { useStore } from "../core/store";

export default function GraphNodePresetSave({
  nodeId,
  commitDraft,
  instructionName,
}: {
  nodeId: string;
  commitDraft: () => boolean;
  instructionName: string;
}) {
  const [draft, setDraft] = useState<{ name: string; include: boolean } | null>(
    null,
  );
  const presets=useAi(s=>s.config?.graphNodePresets);
  const [asDefault,setAsDefault]=useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  async function save() {
    if (!draft || saving) return;
    setMessage("");
    if (!commitDraft()) return setMessage("无法保存当前正文");
    const { project } = useStore.getState();
    const node = project.promptGraph.nodes.find(({ id }) => id === nodeId);
    if (!node || (node.kind !== "transform" && node.kind !== "combine")) return;
    const preset = captureGraphNodePreset(
      project,
      node,
      crypto.randomUUID(),
      draft.name,
      draft.include,
    );
    setSaving(true);
    try {
      await useAi
        .getState()
        .savePresetConfig("graphNodePresets", (current) =>
          saveGraphPreset(graphNodePresetsSchema, asDefault?current.map(p=>({...p,blankDefault:undefined})):current, {...preset,blankDefault:asDefault||undefined}),
        );
      setDraft(null);
      setMessage(asDefault?"已设为空白创作默认预设":"已保存节点预设");
    } catch (cause) {
      setMessage(presetSaveError(cause));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="graph-preset-editor">
      {draft ? (
        <>
          <input
            aria-label="节点预设名称"
            placeholder="节点预设名称"
            maxLength={GRAPH_PRESET_NAME_LIMIT}
            value={draft.name}
            disabled={saving}
            onChange={(e) =>
              setDraft({ ...draft, name: e.currentTarget.value })
            }
          />
          <label className="graph-preset-toggle">
            <input
              type="checkbox"
              checked={draft.include}
              disabled={saving}
              onChange={(e) =>
                setDraft({ ...draft, include: e.currentTarget.checked })
              }
            />
            一并保存{instructionName}
          </label>
          <label className="graph-preset-toggle"><input type="checkbox" checked={asDefault} disabled={saving} onChange={e=>setAsDefault(e.target.checked)}/>用于新建空白创作</label>
          <div className="graph-preset-row">
            <button
              type="button"
              className="graph-button"
              disabled={saving}
              onClick={() => void save()}
            >
              保存节点预设
            </button>
            <button
              type="button"
              className="graph-button"
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setMessage("");
              }}
            >
              取消
            </button>
          </div>
        </>
      ) : (
        <div className="graph-preset-row">
          <button
            type="button"
            className="graph-button"
            onClick={() => {
              const node = useStore
                .getState()
                .project.promptGraph.nodes.find(({ id }) => id === nodeId);
              setDraft({
                name: node?.label.slice(0, GRAPH_PRESET_NAME_LIMIT) ?? "",
                include: true,
              });
              setMessage("");
            }}
          >
            存为节点预设
          </button>
        </div>
      )}
      {!draft && !!presets?.length && <label>空白创作默认预设
        <select value={presets.find(p=>p.blankDefault)?.id??""} disabled={saving} onChange={async e=>{
          const id=e.currentTarget.value;
          setSaving(true);
          try{await useAi.getState().savePresetConfig("graphNodePresets",items=>items.map(p=>({...p,blankDefault:p.id===id||undefined})));setMessage("");}
          catch(error){setMessage(presetSaveError(error));}finally{setSaving(false);}
        }}><option value="">无</option>{presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </label>}
      {message && (
        <small
          className={draft ? "graph-preset-error" : "hint"}
          role={draft ? "alert" : "status"}
          title={message}
        >
          {message}
        </small>
      )}
    </div>
  );
}
