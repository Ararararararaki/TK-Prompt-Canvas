import { SendPuzzle } from "./Fusion";
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  Archive,
  Group,
  Ungroup,
  Copy,
  Trash2,
} from "lucide-react";
import { isLibraryAsset } from "../../shared/model";
import { saveAssetsToLibrary } from "../core/actions";
import { useStore } from "../core/store";
import { IconButton } from "./Controls";
import GraphResolution from "./GraphResolution";
import { promptTarget } from "../../shared/scene/regions";
import PromptInspector from "./PromptInspector";
import InterrogationControls from "./InterrogationControls";
import type { Command } from "../../shared/scene/commands";
export default function Inspector() {
  const p = useStore((s) => s.project),
    ids = useStore((s) => s.selection),
    command = useStore.getState().command;
  if (ids.length === 1 && promptTarget(p, ids[0]))
    return <PromptInspector key={ids[0]} id={ids[0]} />;
  const onlyNodes =
    ids.length > 0 && ids.every((id) => p.nodes.some((n) => n.id === id));
  const unarchivedNodeAssetIds = [
    ...new Set(
      p.nodes
        .filter((n) => ids.includes(n.id) && n.sourceAssetId)
        .map((n) => n.sourceAssetId!)
        .filter((assetId) => {
          const asset = p.assets.find((a) => a.id === assetId);
          return !!asset && !isLibraryAsset(asset);
        }),
    ),
  ];
  const aligns: [
    Extract<Command, { kind: "align" }>["mode"],
    string,
    typeof AlignStartVertical,
  ][] = [
    ["left", "左对齐", AlignStartVertical],
    ["center", "水平居中", AlignCenterVertical],
    ["right", "右对齐", AlignEndVertical],
    ["top", "顶部对齐", AlignStartHorizontal],
    ["middle", "垂直居中", AlignCenterHorizontal],
    ["bottom", "底部对齐", AlignEndHorizontal],
    ["distribute-x", "水平等距分布", AlignHorizontalDistributeCenter],
    ["distribute-y", "垂直等距分布", AlignVerticalDistributeCenter],
  ];
  return (
    <aside className="inspector panel">
      <div className="panel-heading">
        <span>反推建议与参数</span>
        <span className="muted">
          {ids.length ? `${ids.length} 个选中` : "输出画布"}
        </span>
      </div>
      <div className="inspector-properties">
        <SendPuzzle />
        <InterrogationControls key={ids.join("|")} />
        {!ids.length ? (
          <>
            <div className="section-label">画布设置</div>
            <GraphResolution
              label="画布"
              size={p.canvas}
              update={(size) =>
                command({ kind: "canvas", ...p.canvas, ...size })
              }
            />
            <label className="select-field">
              背景色
              <input
                aria-label="画布背景色"
                type="color"
                value={p.canvas.background}
                onChange={(e) =>
                  command({
                    kind: "canvas",
                    ...p.canvas,
                    background: e.target.value,
                  })
                }
              />
            </label>
          </>
        ) : (
          <>
            <div className="section-label">多选对象</div>
            <div className="align-tools">
              {aligns.map(([mode, label, Icon]) => (
                <IconButton
                  key={mode}
                  label={label}
                  disabled={
                    !onlyNodes ||
                    (mode.startsWith("distribute") && ids.length < 3)
                  }
                  onClick={() => command({ kind: "align", ids, mode })}
                >
                  <Icon size={15} />
                </IconButton>
              ))}
            </div>
            <p className="hint">
              选中的图片可以一起移动、分组和对齐。局部区域保留各自的原图坐标。
            </p>
            <div className="object-actions">
              <IconButton
                label="组合 Ctrl G"
                disabled={!onlyNodes}
                onClick={() => command({ kind: "group", ids })}
              >
                <Group size={15} />
              </IconButton>
              <IconButton
                label="取消组合"
                disabled={
                  !onlyNodes ||
                  !p.nodes.some((n) => ids.includes(n.id) && n.kind === "group")
                }
                onClick={() => command({ kind: "ungroup", ids })}
              >
                <Ungroup size={15} />
              </IconButton>
              <IconButton
                label="重复 Ctrl D"
                onClick={() => command({ kind: "duplicate", ids })}
              >
                <Copy size={15} />
              </IconButton>
              <IconButton
                label="删除实例"
                onClick={() => command({ kind: "delete", ids })}
              >
                <Trash2 size={15} />
              </IconButton>
            </div>
            {unarchivedNodeAssetIds.length > 0 && (
              <button
                className="graph-button"
                onClick={() => saveAssetsToLibrary(unarchivedNodeAssetIds)}
              >
                <Archive size={13} />将 {unarchivedNodeAssetIds.length}{" "}
                张节点图存入素材
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
