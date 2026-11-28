import { useState, type ReactNode } from "react";
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Group,
  Layers,
  UserRound,
  ScanLine,
} from "lucide-react";
import { useStore } from "../core/store";
import type { SceneNode } from "../../shared/model";
export default function LayerBrowser() {
  const p = useStore((s) => s.project),
    ids = useStore((s) => s.selection),
    [tab, setTab] = useState("layers");
  const command = useStore.getState().command;
  const select = (id: string, append: boolean) => {
    const s = useStore.getState();
    s.select(
      append
        ? s.selection.includes(id)
          ? s.selection.filter((v) => v !== id)
          : [...s.selection, id]
        : [id],
    );
  };
  const update = (n: SceneNode, patch: Partial<SceneNode>) =>
    command({ kind: "update", updates: [{ id: n.id, patch }] });
  function layers(parent: string | null, depth = 0): ReactNode {
    return [...p.nodes]
      .reverse()
      .filter((n) => n.parentId === parent)
      .map((n) => (
        <div key={n.id}>
          <div
            className={`layer-row ${ids.includes(n.id) ? "selected" : ""}`}
            data-node-id={n.id}
            style={{ paddingLeft: 12 + depth * 14 }}
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData("application/x-tk-layer", n.id)
            }
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const id = e.dataTransfer.getData("application/x-tk-layer");
              if (id && id !== n.id)
                command({
                  kind: "place",
                  ids: [id],
                  targetId: n.id,
                  above:
                    e.clientY <
                    e.currentTarget.getBoundingClientRect().top + 16,
                });
            }}
            onClick={(e) => select(n.id, e.ctrlKey || e.shiftKey)}
            onDoubleClick={() => {
              if (n.kind === "group") {
                useStore.setState({ editing: n.id });
                useStore.getState().select([]);
              }
            }}
          >
            <span className="layer-thumb">
              {n.sourceAssetId ? (
                <img
                  src={`tkasset://image/${n.sourceAssetId}`}
                  draggable={false}
                />
              ) : (
                <Group size={13} />
              )}
            </span>
            <input
              aria-label={`重命名 ${n.name}`}
              key={n.name}
              defaultValue={n.name}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => {
                if (e.target.value !== n.name)
                  update(n, { name: e.target.value });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            {n.kind === "fragment" && (
              <span className="fragment-mark" title="非破坏性碎片" />
            )}
            <button
              aria-label={n.visible ? "隐藏图层" : "显示图层"}
              onClick={(e) => {
                e.stopPropagation();
                update(n, { visible: !n.visible });
              }}
            >
              {n.visible ? <Eye size={12} /> : <EyeOff size={12} />}
            </button>
            <button
              aria-label={n.locked ? "解锁图层" : "锁定图层"}
              onClick={(e) => {
                e.stopPropagation();
                update(n, { locked: !n.locked });
              }}
            >
              {n.locked ? <Lock size={12} /> : <Unlock size={12} />}
            </button>
          </div>
          {p.regions
            .filter((r) => r.ownerNodeId === n.id)
            .map((r) => (
              <div
                key={r.id}
                className={`layer-row layer-region ${ids.includes(r.id) ? "selected" : ""}`}
                data-region-id={r.id}
                style={{ paddingLeft: 26 + depth * 14 }}
                onClick={(e) => select(r.id, e.ctrlKey || e.shiftKey)}
              >
                <ScanLine size={12} />
                <input
                  className="region-layer-name"
                  aria-label={`重命名区域 ${r.name}`}
                  key={r.name}
                  defaultValue={r.name}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    if (e.target.value !== r.name)
                      command({
                        kind: "region-update",
                        updates: [
                          { id: r.id, patch: { name: e.target.value } },
                        ],
                      });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                <button
                  aria-label={r.visible ? "隐藏区域" : "显示区域"}
                  onClick={(e) => {
                    e.stopPropagation();
                    command({
                      kind: "region-update",
                      updates: [{ id: r.id, patch: { visible: !r.visible } }],
                    });
                  }}
                >
                  {r.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                </button>
                <button
                  aria-label={r.locked ? "解锁区域" : "锁定区域"}
                  onClick={(e) => {
                    e.stopPropagation();
                    command({
                      kind: "region-update",
                      updates: [{ id: r.id, patch: { locked: !r.locked } }],
                    });
                  }}
                >
                  {r.locked ? <Lock size={11} /> : <Unlock size={11} />}
                </button>
              </div>
            ))}
          {n.kind === "group" && layers(n.id, depth + 1)}
        </div>
      ));
  }
  return (
    <>
      <div className="panel-tabs layer-tabs">
        <button
          className={tab === "layers" ? "active" : ""}
          onClick={() => setTab("layers")}
        >
          <Layers size={14} />
          图层 <small>{p.nodes.length}</small>
        </button>
        <button
          className={tab === "entities" ? "active" : ""}
          onClick={() => setTab("entities")}
        >
          <UserRound size={14} />
          身份 <small>{p.entities.length}</small>
        </button>
      </div>
      <div className="layers-content">
        {tab === "layers" ? (
          p.nodes.length ? (
            layers(null)
          ) : (
            <div className="layer-empty">导入图片后，图层会出现在这里</div>
          )
        ) : p.entities.length ? (
          p.entities.map((e) => (
            <button
              className="entity-row"
              key={e.id}
              onClick={() =>
                useStore
                  .getState()
                  .select([
                    ...p.nodes
                      .filter((n) => n.entityId === e.id)
                      .map((n) => n.id),
                    ...p.regions
                      .filter((r) => r.entityId === e.id)
                      .map((r) => r.id),
                  ])
              }
            >
              <UserRound size={14} />
              <span>{e.name}</span>
            </button>
          ))
        ) : (
          <div className="layer-empty">选择区域后，创建或关联身份</div>
        )}
      </div>
    </>
  );
}
