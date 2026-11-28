import { useState } from "react";
import { Tags } from "lucide-react";
import { assetMetadataSchema, type Asset } from "../../shared/model";
import { Dialog } from "./Controls";
import { useStore } from "../core/store";

export default function AssetEditor({
  asset,
  onClose,
}: {
  asset: Asset;
  onClose: () => void;
}) {
  const [name, setName] = useState(asset.name),
    [description, setDescription] = useState(asset.metadata?.description ?? ""),
    [tags, setTags] = useState(asset.metadata?.tags.join(", ") ?? ""),
    [category, setCategory] = useState(asset.metadata?.category ?? ""),
    [label, setLabel] = useState(asset.metadata?.layoutLabel ?? "object"),
    [apply, setApply] = useState(false),
    [error, setError] = useState("");
  const nodes = useStore((s) => s.project.nodes);
  const instances = nodes.filter(
    (n) =>
      n.sourceAssetId === asset.id &&
      !n.promptLocked &&
      !n.locked &&
      n.kind !== "group",
  );
  const submit = () => {
    try {
      const metadata = assetMetadataSchema.parse({
        ...asset.metadata,
        description,
        tags: [
          ...new Set(
            tags
              .split(/[,，\n]/)
              .map((t) => t.trim())
              .filter(Boolean),
          ),
        ],
        category,
        layoutLabel: label,
      });
      const ok = useStore.getState().batch([
        { kind: "asset-metadata", id: asset.id, name: name.trim(), metadata },
        ...(apply && instances.length
          ? [
              {
                kind: "update" as const,
                updates: instances.map((n) => ({
                  id: n.id,
                  patch: { description, layoutLabel: label },
                })),
              },
            ]
          : []),
      ]);
      if (ok) onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Dialog title="编辑素材提示词" onClose={onClose}>
      <form
        className="asset-editor"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="asset-editor-preview">
          <img src={`tkasset://image/${asset.id}`} alt={asset.name} />
          <span>
            {asset.width} × {asset.height} · 原图只读
          </span>
        </div>
        <div className="asset-editor-fields">
          <label>
            素材名称
            <input
              aria-label="素材名称"
              maxLength={500}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="asset-editor-pair">
            <label>
              MOSS 类型
              <select
                aria-label="素材 MOSS 类型"
                value={label}
                onChange={(e) => setLabel(e.target.value as typeof label)}
              >
                <option value="object">物件 object</option>
                <option value="character">角色 character</option>
                <option value="text">文字 text</option>
                <option value="reference">仅参考，不参与编译</option>
              </select>
            </label>
            <label>
              分类
              <input
                aria-label="素材分类"
                value={category}
                maxLength={100}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="家具 / 食物 / 场景…"
              />
            </label>
          </div>
          <label>
            <span>
              <Tags size={12} /> 标签
            </span>
            <input
              aria-label="素材标签"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="逗号分隔，如：苹果, 水果, red apple"
            />
          </label>
          <label>
            物件描述 / MOSS caption
            <textarea
              aria-label="素材提示词"
              rows={5}
              maxLength={10000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="描述这个素材本身的外观、颜色和姿态。拖入画布后会继承此描述。"
            />
          </label>
          <p className="hint">
            拖入画布即创建独立对象；bbox
            随位置、缩放和旋转实时计算，无需在这里手填坐标。
          </p>
          {instances.length > 0 && (
            <label className="asset-editor-sync">
              <input
                type="checkbox"
                checked={apply}
                onChange={(e) => setApply(e.target.checked)}
              />
              同时更新画布上 {instances.length} 个未锁定提示词实例
            </label>
          )}
          {asset.metadata?.provenance && (
            <p className="asset-provenance">
              {asset.metadata.provenance.library} ·{" "}
              {asset.metadata.provenance.license} ·{" "}
              {asset.metadata.provenance.author}
            </p>
          )}
          {error && (
            <p className="import-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="asset-editor-actions">
          <button type="button" onClick={onClose}>
            取消
          </button>
          <button className="primary" type="submit">
            保存素材描述
          </button>
        </div>
      </form>
    </Dialog>
  );
}
