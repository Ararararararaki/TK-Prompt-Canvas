import { SendPuzzle } from "./Fusion";
import { useRef, useState } from "react";
import {
  Archive,
  Copy,
  Focus,
  Trash2,
  Layers,
  UserRound,
  Plus,
  ScanLine,
  Sparkles,
  Group,
  Ungroup,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { useStore } from "../core/store";
import {
  isLibraryAsset,
  uid,
  blendModes,
  type SceneNode,
} from "../../shared/model";
import {
  isPartialCrop,
  locateAssetInLibrary,
  saveAssetsToLibrary,
  saveNodeImageToLibrary,
} from "../core/actions";
import { promptTarget, regionGeometry } from "../../shared/scene/regions";
import { promptUpdate } from "../core/prompts";
import { IconButton, NumberField } from "./Controls";
import { fitNodeToCanvas } from "../../shared/scene/geometry";
import { isCreationRegion } from "../../shared/creation";
import NodeStatus from "./NodeStatus";
import InterrogationControls from "./InterrogationControls";

export function PromptField({
  value,
  onCommit,
  label = "区域提示词",
  placeholder = "描述这个区域里的外观、动作、环境和遮挡。",
}: {
  value: string;
  onCommit: (value: string) => void;
  label?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value),
    [base, setBase] = useState(value);
  const discard = useRef(false);
  if (base !== value) {
    setBase(value);
    setDraft(value);
  }
  return (
    <textarea
      aria-label={label}
      className="card-editor prompt-editor"
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (!discard.current && draft !== value) onCommit(draft);
        discard.current = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          discard.current = true;
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
    />
  );
}
import { compileScene as layoutIssues } from "../../shared/moss/adapter";
export default function PromptInspector({ id }: { id: string }) {
  const p = useStore((s) => s.project),
    [entityName, setEntityName] = useState("");
  const n = promptTarget(p, id);
  if (!n) return null;
  const region = p.regions.find((r) => r.id === n.id),
    owner = region ? p.nodes.find((v) => v.id === region.ownerNodeId) : n,
    source = p.assets.find((a) => a.id === n.sourceAssetId);
  const command = useStore.getState().command,
    update = (patch: Partial<SceneNode>) =>
      command(promptUpdate(p, n.id, patch));
  return (
    <aside className="inspector panel">
      <div className="panel-heading">
        <span>反推与创作</span>
        <span className="muted">1 个选中</span>
      </div>
      <div className="inspector-properties">
        <div>
          <SendPuzzle />
          {source && !region && (
            <button
              title="将当前图片裁切范围发送到已配置的视觉模型"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("layout:split", { detail: n.id }),
                )
              }
            >
              AI 拆区域
            </button>
          )}
        </div>
        <div className="target-heading">
          {source && (
            <img src={`tkasset://image/${source.id}`} draggable={false} />
          )}
          <div>
            <strong>{n.name}</strong>
            <small>
              {region
                ? `图片内区域 · ${owner?.name}`
                : n.kind === "group"
                  ? "漫画格 / 分组"
                  : n.sourceAssetId
                    ? "图片整体"
                    : "创作区域"}
            </small>
          </div>
        </div>
        <InterrogationControls />
        {n.kind !== "group" && (
          <>
            <div className="target-quick-actions">
              <button
                onClick={() =>
                  n.sourceAssetId
                    ? window.dispatchEvent(
                        new CustomEvent("prompt:guide", { detail: n.id }),
                      )
                    : document
                        .querySelector<HTMLTextAreaElement>(
                          '[aria-label="右栏反推指导词"]',
                        )
                        ?.focus()
                }
              >
                <Sparkles size={13} />
                {n.sourceAssetId ? "指导此区域" : "创作此区域"}
              </button>
              {source && (
                <button
                  aria-label="手工划出局部区域"
                  onClick={() =>
                    useStore.setState({ tool: "region", regionView: true })
                  }
                >
                  <ScanLine size={13} />
                  {region ? "继续细分" : "划出子区域"}
                </button>
              )}
              {source && !region && (
                <>
                  {!isLibraryAsset(source) ? (
                    <button
                      aria-label="存入项目素材"
                      onClick={() => saveAssetsToLibrary([source.id])}
                    >
                      <Archive size={13} />
                      存入素材
                    </button>
                  ) : (
                    <button
                      aria-label="在项目素材中定位"
                      onClick={() => locateAssetInLibrary(source.id)}
                    >
                      <Focus size={13} />
                      定位素材
                    </button>
                  )}
                  {isPartialCrop(n.crop) && (
                    <button
                      aria-label="将裁切存为新素材"
                      onClick={() =>
                        void saveNodeImageToLibrary(source.id, {
                          crop: n.crop,
                          name: n.name,
                        })
                      }
                    >
                      <Archive size={13} />
                      裁切存素材
                    </button>
                  )}
                </>
              )}
            </div>
            {!region &&
              n.layoutLabel !== "text" &&
              (n.kind === "prompt" || n.kind === "region") && (
                <PromptField
                  label="卡片内容"
                  value={n.text}
                  onCommit={(text) => update({ text })}
                />
              )}
            <div className="prompt-meta-row">
              <div
                role="group"
                aria-label="Layout 元素类型"
                style={{ display: "flex", flexWrap: "wrap" }}
              >
                {(["character", "object", "text", "reference"] as const).map(
                  (layoutLabel, i) => (
                    <button
                      key={layoutLabel}
                      className={layoutLabel === n.layoutLabel ? "active" : ""}
                      aria-pressed={layoutLabel === n.layoutLabel}
                      onClick={() => update({ layoutLabel })}
                    >
                      {["人物", "物体", "文字", "仅参考"][i]}
                    </button>
                  ),
                )}
              </div>

              <label>
                <input
                  type="checkbox"
                  checked={n.promptLocked}
                  onChange={(e) => update({ promptLocked: e.target.checked })}
                />
                锁定提示词
              </label>
            </div>
            {n.layoutLabel === "text" && (
              <>
                <label>
                  文字排版与样式 (caption)
                  <PromptField
                    label="文字排版与样式 (caption)"
                    placeholder="字体、颜色、位置与氛围"
                    value={n.description}
                    onCommit={(description) => update({ description })}
                  />
                </label>
                {!n.text.trim() && (
                  <small>文字区域缺少实际文字，MOSS 编译时可能漏字</small>
                )}
                <label>
                  画面实际文字 (text)
                  <PromptField
                    key={n.id + "text"}
                    label="画面实际文字 (text)"
                    value={n.text}
                    onCommit={(text) => update({ text })}
                    placeholder="逐字保留画面中的文字"
                  />
                </label>
              </>
            )}
            <label className="compact-field">
              角色 / 物体身份
              <select
                aria-label="关联身份"
                value={n.entityId ?? ""}
                onChange={(e) => update({ entityId: e.target.value || null })}
              >
                <option value="">未关联身份</option>
                {p.entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="entity-create">
              <input
                aria-label="新身份名称"
                value={entityName}
                onChange={(e) => setEntityName(e.target.value)}
                placeholder="新建身份名称"
              />
              <IconButton
                label="创建身份并关联"
                disabled={!entityName.trim()}
                onClick={() => {
                  command({
                    kind: "entity",
                    ids: [n.id],
                    entity: {
                      id: uid(),
                      name: entityName.trim(),
                      description: "",
                      color: "#8dbbae",
                    },
                  });
                  setEntityName("");
                }}
              >
                <Plus size={14} />
              </IconButton>
            </div>
          </>
        )}
        {region && (
          <section className="region-bounds">
            <div className="section-label">原图内 bbox · 百分比</div>
            <div className="field-grid">
              {["左 X %", "上 Y %", "宽 %", "高 %"].map((label, i) => (
                <NumberField
                  key={label}
                  label={label}
                  value={region.crop[i] * 100}
                  min={i < 2 ? 0 : 0.1}
                  max={100}
                  onChange={(v) => {
                    const crop = [...region.crop] as typeof region.crop;
                    crop[i] = v / 100;
                    update({ crop });
                  }}
                />
              ))}
            </div>
            <code>
              画布 bbox{" "}
              {(() => {
                const b = regionGeometry(p, region)?.box;
                return b
                  ? [b.x, b.y, b.x + b.width, b.y + b.height]
                      .map(Math.round)
                      .join(", ")
                  : "已裁出可见范围";
              })()}
            </code>
          </section>
        )}
        {n.kind === "group" && (
          <>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={n.panel}
                onChange={(e) => update({ panel: e.target.checked })}
              />
              作为一个漫画格
            </label>
            <PromptField
              label="漫画格构图说明"
              value={n.description}
              onCommit={(description) => update({ description })}
            />
            <button onClick={() => command({ kind: "ungroup", ids: [n.id] })}>
              <Ungroup size={14} />
              取消组合
            </button>
          </>
        )}
        {!region && (
          <details className="inspector-advanced">
            <summary>位置与变换</summary>
            <div className="field-grid">
              {(["x", "y", "rotation"] as const).map((k) => (
                <NumberField
                  key={k}
                  label={k === "rotation" ? "旋转" : k.toUpperCase()}
                  value={n[k]}
                  onChange={(v) => update({ [k]: v })}
                />
              ))}
              <NumberField
                label="宽度"
                value={n.width * n.scaleX}
                min={1}
                onChange={(v) => update({ scaleX: v / n.width })}
              />
              <NumberField
                label="高度"
                value={n.height * n.scaleY}
                min={1}
                onChange={(v) => update({ scaleY: v / n.height })}
              />
              <NumberField
                label="不透明度"
                value={n.opacity * 100}
                min={0}
                max={100}
                onChange={(v) => update({ opacity: v / 100 })}
              />
            </div>
            {source && (
              <div className="transform-presets">
                <button onClick={() => update(fitNodeToCanvas(p, n, "fit"))}>
                  适应输出
                </button>
                <button onClick={() => update(fitNodeToCanvas(p, n, "fill"))}>
                  铺满输出
                </button>
                <button
                  onClick={() =>
                    update({
                      rotation: 0,
                      scaleX: 1,
                      scaleY: 1,
                      skewX: 0,
                      skewY: 0,
                    })
                  }
                >
                  重置变换
                </button>
              </div>
            )}
            <label className="compact-field">
              混合模式
              <select
                aria-label="混合模式"
                value={n.blend}
                onChange={(e) =>
                  update({ blend: e.target.value as SceneNode["blend"] })
                }
              >
                {blendModes.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
          </details>
        )}
        {isCreationRegion(n) ? (
          <label className="compact-field">
            MOSS 输出
            <select
              aria-label="创作框输出方式"
              value={
                !n.participates ? "omit" : n.requireOutput ? "required" : "auto"
              }
              onChange={(e) =>
                update({
                  participates: e.target.value !== "omit",
                  requireOutput: e.target.value === "required",
                })
              }
            >
              <option value="auto">自动，写好后输出</option>
              <option value="required">始终参与</option>
              <option value="omit">不参与</option>
            </select>
          </label>
        ) : (
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={n.participates}
              onChange={(e) => update({ participates: e.target.checked })}
            />
            参与 MOSS 输出
          </label>
        )}
        {!!source && !region && (
          <div className="region-list">
            <div className="section-label">
              图片内区域{" "}
              <small>
                {p.regions.filter((r) => r.ownerNodeId === n.id).length}
              </small>
            </div>
            {p.regions
              .filter((r) => r.ownerNodeId === n.id)
              .map((r) => (
                <button
                  key={r.id}
                  onClick={() => useStore.getState().select([r.id])}
                >
                  <ScanLine size={13} />
                  <span>{r.name}</span>
                  <small>{r.description ? "已描述" : "待描述"}</small>
                </button>
              ))}
          </div>
        )}
        <details className="inspector-advanced">
          <summary>来源与技术参数</summary>
          <NodeStatus project={p} node={n} asset={source} />
          {source && (
            <div className="source-details">
              <span>{source.name}</span>
              <code>{n.crop.map((v) => v.toFixed(3)).join(", ")}</code>
            </div>
          )}
        </details>
        <div className="object-actions">
          <IconButton
            label="重复 Ctrl D"
            onClick={() => command({ kind: "duplicate", ids: [n.id] })}
          >
            <Copy size={15} />
          </IconButton>
          {!region && (
            <>
              <IconButton
                label="向前一层"
                onClick={() =>
                  command({ kind: "reorder", ids: [n.id], direction: "up" })
                }
              >
                <ArrowUp size={15} />
              </IconButton>
              <IconButton
                label="向后一层"
                onClick={() =>
                  command({ kind: "reorder", ids: [n.id], direction: "down" })
                }
              >
                <ArrowDown size={15} />
              </IconButton>
            </>
          )}
          <IconButton
            label="删除实例"
            onClick={() => command({ kind: "delete", ids: [n.id] })}
          >
            <Trash2 size={15} />
          </IconButton>
        </div>
        {layoutIssues(p, { clip: true })
          .issues.filter((i) => i.nodeIds.includes(id))
          .map((i, k) => (
            <small key={k}>{i.message}</small>
          ))}
      </div>
    </aside>
  );
}
