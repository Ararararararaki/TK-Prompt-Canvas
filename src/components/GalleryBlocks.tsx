import { useId, useState } from "react";
import {
  blockTags,
  saveBlocks,
  useGalleryBlocks,
} from "../core/gallery-blocks";

export function GalleryBlocks({ hidden }: { hidden: number }) {
  const { enabled, tags } = useGalleryBlocks();
  const [draft, setDraft] = useState("");
  const id = useId();
  function add() {
    if (blockTags(draft)) setDraft("");
  }
  return (
    <>
      <button
        type="button"
        className="graph-button gallery-block-trigger"
        popoverTarget={id}
        aria-label="管理屏蔽词"
        title={"屏蔽词 " + tags.length + " 个 · 已隐藏 " + hidden + " 张"}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect(),
            panel = document.getElementById(id)!;
          panel.style.left =
            Math.max(8, Math.min(rect.left, innerWidth - 328)) + "px";
          panel.style.top =
            Math.max(8, Math.min(rect.bottom + 5, innerHeight - 370)) + "px";
        }}
      >
        屏蔽{!enabled ? " · 关" : tags.length ? " " + tags.length : ""}
      </button>
      <div id={id} popover="auto" className="gallery-block-panel">
        <header>
          <label>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => saveBlocks({ enabled: e.target.checked })}
            />
            启用屏蔽
          </label>
          <span>已隐藏 {hidden} 张</span>
          <button
            type="button"
            aria-label="关闭屏蔽词"
            popoverTarget={id}
            popoverTargetAction="hide"
          >
            ×
          </button>
        </header>
        <p>
          所有在线图源共用，按返回的完整标签匹配。空格转下划线，多词用逗号或换行分隔。无标签的图片无法识别。
        </p>
        <textarea
          rows={2}
          aria-label="输入屏蔽词"
          placeholder="例如 furry, long hair"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.stopPropagation();
              add();
            }
          }}
        />
        <div>
          <button
            type="button"
            className="graph-button graph-primary"
            disabled={!draft.trim()}
            onClick={add}
          >
            添加屏蔽词
          </button>
          {!!tags.length && (
            <button
              type="button"
              className="graph-button"
              onClick={() => {
                if (window.confirm("清空全部屏蔽词？"))
                  saveBlocks({ tags: [] });
              }}
            >
              清空
            </button>
          )}
        </div>
        <div className="gallery-tag-chips">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              title={"解除屏蔽 " + tag}
              onClick={() =>
                saveBlocks({ tags: tags.filter((t) => t !== tag) })
              }
            >
              {tag} ×
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function GalleryTagChips({
  tags,
  groups,
  search,
}: {
  tags: string[];
  groups?: Record<string, string[]>;
  search?: (tag: string, append: boolean) => void;
}) {
  const remaining = new Set(tags);
  const sections = Object.entries(groups ?? {}).map(([label, values]) => ({
    label,
    values: values.filter((t) => remaining.delete(t)),
  }));
  if (remaining.size)
    sections.push({
      label: sections.length ? "其他" : "",
      values: [...remaining],
    });
  return (
    <div className="gallery-tag-chips" aria-label="图片标签">
      {sections.map(
        ({ label, values }) =>
          !!values.length && (
            <div className="gallery-tag-section" key={label}>
              {label && <strong>{label}</strong>}
              {values.map((tag) => (
                <span key={tag}>
                  {search ? (
                    <button
                      type="button"
                      title={"搜索 " + tag + " · Ctrl 点击追加"}
                      onClick={(e) => search(tag, e.ctrlKey || e.metaKey)}
                    >
                      {tag}
                    </button>
                  ) : (
                    tag
                  )}
                  <button
                    type="button"
                    title={"屏蔽 " + tag}
                    aria-label={"屏蔽 " + tag}
                    onClick={() => blockTags(tag)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ),
      )}
    </div>
  );
}
