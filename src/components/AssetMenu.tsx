import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  Copy,
  Expand,
  Focus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  UserRound,
} from "lucide-react";
import type { Asset } from "../../shared/model";
import { useStore } from "../core/store";
import { navigate } from "../core/actions";
import { isWorkflowView } from "../core/workbench-view";

export default function AssetMenu({
  asset,
  name = asset?.name ?? "",
  selectedCount = 1,
  x,
  y,
  onClose,
  onEdit,
  onAdd,
  onAddSelected,
  onArchive,
  onPreview,
  onQuickPrompt,
  onRemove,
}: {
  asset?: Asset;
  name?: string;
  selectedCount?: number;
  x: number;
  y: number;
  onClose: () => void;
  onEdit?: () => void;
  onAdd?: () => void;
  onAddSelected?: () => void;
  onArchive?: () => void;
  onPreview?: () => void;
  onQuickPrompt?: (replacement: boolean) => void;
  onRemove?: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null),
    close = useRef(onClose);
  close.current = onClose;
  const project = useStore((s) => s.project);
  const workflow = isWorkflowView(project);
  const multi = selectedCount > 1;
  const sourceIds = !asset
    ? []
    : workflow
      ? project.promptGraph.nodes
          .filter(
            (node) =>
              node.kind === "reference" &&
              node.source.kind === "image" &&
              node.source.assetId === asset.id,
          )
          .map((node) => node.id)
      : project.nodes
          .filter((node) => node.sourceAssetId === asset.id)
          .map((node) => node.id);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) close.current();
    };
    window.addEventListener("pointerdown", outside);
    const dismiss = () => close.current();
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", dismiss);
      previous?.focus();
    };
  }, []);
  const action = (fn: () => void) => {
    onClose();
    fn();
  };
  const estimatedHeight = multi
    ? 170
    : (onQuickPrompt ? 320 : 240) + (onRemove ? 38 : 0);
  return createPortal(
    <div
      ref={menu}
      role="menu"
      aria-label={multi ? `批量素材操作 ${selectedCount} 项` : `素材操作 ${name}`}
      className="asset-context-menu"
      style={{
        left: Math.max(8, Math.min(x, window.innerWidth - 230)),
        top: Math.max(8, Math.min(y, window.innerHeight - estimatedHeight)),
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Escape" || e.key === "Tab") {
          e.preventDefault();
          onClose();
        }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
          e.preventDefault();
          const buttons = [
              ...menu.current!.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              ),
            ],
            i = buttons.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? buttons.length - 1
                : (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                  buttons.length;
          buttons[next]?.focus();
        }
      }}
    >
      <small>{multi ? `已选 ${selectedCount} 项素材` : name}</small>
      {multi ? (
        <>
          {onAddSelected && (
            <button role="menuitem" onClick={() => action(onAddSelected)}>
              <Plus size={14} /> 将 {selectedCount} 项加入画布
            </button>
          )}
          {onPreview && (
            <button role="menuitem" onClick={() => action(onPreview)}>
              <Expand size={14} /> 放大查看当前项
            </button>
          )}
          {onRemove && (
            <>
              <div className="menu-separator" />
              <button
                role="menuitem"
                className="menu-danger"
                onClick={() => action(onRemove)}
              >
                <Trash2 size={14} /> 移除选中的 {selectedCount} 项素材
                <kbd>Del</kbd>
              </button>
            </>
          )}
        </>
      ) : (
        <>
          {onPreview && (
            <button role="menuitem" onClick={() => action(onPreview)}>
              <Expand size={14} /> 放大查看
            </button>
          )}
          {onQuickPrompt && (
            <>
              <button
                role="menuitem"
                onClick={() => action(() => onQuickPrompt(false))}
              >
                <Sparkles size={14} /> 快速反推
              </button>
              <button
                role="menuitem"
                onClick={() => action(() => onQuickPrompt(true))}
              >
                <UserRound size={14} /> 换人物
              </button>
              <div className="menu-separator" />
            </>
          )}
          {onEdit && (
            <button role="menuitem" onClick={() => action(onEdit)}>
              <Pencil size={14} /> 编辑名称、标签与提示词
            </button>
          )}
          {onArchive && (
            <button role="menuitem" onClick={() => action(onArchive)}>
              <Archive size={14} /> 保存到项目素材
            </button>
          )}
          {onAdd && (
            <button role="menuitem" onClick={() => action(onAdd)}>
              <Plus size={14} /> 加入画布
            </button>
          )}
          {asset && (
            <>
              <div className="menu-separator" />
              <button
                role="menuitem"
                disabled={!sourceIds.length}
                onClick={() =>
                  action(() => {
                    if (workflow) {
                      window.dispatchEvent(
                        new CustomEvent("canvas:locate-graph-references", {
                          detail: sourceIds,
                        }),
                      );
                    } else {
                      useStore.getState().select(sourceIds);
                      navigate("selection");
                    }
                  })
                }
              >
                <Focus size={14} />
                选择画布中的同源对象<kbd>{sourceIds.length}</kbd>
              </button>
              <button
                role="menuitem"
                disabled={!asset.metadata?.description}
                onClick={() =>
                  action(
                    () =>
                      void window.desktop
                        .copyText(asset.metadata!.description)
                        .catch((e) => useStore.getState().notify(String(e))),
                  )
                }
              >
                <Copy size={14} />
                复制素材提示词
              </button>
            </>
          )}
          {onRemove && (
            <>
              <div className="menu-separator" />
              <button
                role="menuitem"
                className="menu-danger"
                onClick={() => action(onRemove)}
              >
                <Trash2 size={14} /> 从项目素材移除<kbd>Del</kbd>
              </button>
            </>
          )}
        </>
      )}
    </div>,
    document.querySelector(".app") ?? document.body,
  );
}
