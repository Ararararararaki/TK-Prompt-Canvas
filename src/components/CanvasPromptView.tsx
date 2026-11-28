import { useEffect, useRef } from "react";
import { useStore } from "../core/store";
import { compileScene } from "../../shared/moss/adapter";
import { promptTarget } from "../../shared/scene/regions";
import { promptUpdate, parseTags } from "../core/prompts";
import { PromptField } from "./PromptInspector";
import ResultCanvasMap from "./ResultCanvasMap";
import { finalDescription } from "../../shared/prompt-content";
import { CHARACTER_LIBRARY } from "../../shared/characters";

export async function copyCompleteMoss() {
  const s = useStore.getState(),
    output = compileScene(s.project, { clip: true });
  if (!output.prompt) {
    const first = output.issues.find((i) => i.level === "error");
    if (first?.nodeIds.length) s.select(first.nodeIds);
    s.notify(first?.message ?? "尚无可复制的反推结果");
    return;
  }
  await window.desktop.copyText(output.prompt);
  s.notify(`已复制完整 MOSS · ${output.draft.items.length} 个区域`);
}
export default function CanvasPromptView({
  regional = false,
}: {
  regional?: boolean;
}) {
  const p = useStore((s) => s.project),
    selection = useStore((s) => s.selection),
    list = useRef<HTMLDivElement>(null);
  const selected =
    selection.length === 1 ? promptTarget(p, selection[0]) : undefined;
  const n = selected && selected.kind !== "group" ? selected : undefined;
  const result = compileScene(p, { clip: true });
  useEffect(() => {
    if (selection[0])
      list.current
        ?.querySelector(`[data-prompt-id="${CSS.escape(selection[0])}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [selection.join("\0")]);
  const wd = n?.analysis?.wd14;
  const characterAsset =
    p.assets.find((a) => a.id === n?.sourceAssetId)?.metadata?.provenance
      ?.library === CHARACTER_LIBRARY;
  const editInitial = (value: string) => {
    if (!n) return;
    const tags = parseTags(value),
      old = new Set(wd?.tags ?? []);
    useStore.getState().command(
      promptUpdate(p, n.id, {
        analysis: {
          ...n.analysis,
          wd14: {
            ...wd,
            tags,
            characters: (wd?.characters ?? []).filter((t) => tags.includes(t)),
            model: wd?.model ?? "",
            crop: n.crop,
            edited: true,
          },
        },
        tags: [...new Set([...n.tags.filter((t) => !old.has(t)), ...tags])],
      }),
    );
  };
  return (
    <div
      className={`result-workspace ${regional ? "complete" : "per-image"}`}
      data-testid="canvas-prompt-view"
    >
      <ResultCanvasMap />
      {regional ? (
        <div className="complete-result" ref={list}>
          <div className="complete-segments">
            {result.draft.items.map((item, i) => {
              const id = result.mapping[i]?.nodeIds[0];
              return (
                <button
                  key={id ?? i}
                  data-prompt-id={id}
                  className={selection.includes(id) ? "selected" : ""}
                  onClick={() => {
                    if (id) useStore.getState().select([id]);
                  }}
                >
                  <small>
                    #{i + 1} · {item.label} · {item.bbox.join(", ")}
                  </small>
                  <span>{item.caption}</span>
                </button>
              );
            })}
          </div>
          <textarea
            readOnly
            aria-label="完整 MOSS 提示词"
            value={result.prompt ?? ""}
            placeholder={
              result.issues.find((issue) => issue.level === "error")?.message ??
              "各图片反推或编辑完成后，这里自动汇总完整 MOSS。"
            }
          />
        </div>
      ) : n ? (
        <div
          className={`image-result-editors ${!n.sourceAssetId ? "creation-result-editors" : ""}`}
          key={n.id}
        >
          {n.sourceAssetId && (!characterAsset || wd) && (
            <section>
              <label className="result-editor-label">
                WD14 初步反推 <small>{wd?.tags.length ?? 0} 标签</small>
              </label>
              <PromptField
                label="WD14 初始标签"
                value={wd?.tags.join(", ") ?? ""}
                onCommit={editInitial}
                placeholder="WD14 完成后在此显示初始标签，可直接修改。"
              />
            </section>
          )}
          <section>
            <label className="result-editor-label">
              {characterAsset
                ? n.analysis?.resultId
                  ? "LLM 创作结果"
                  : "人物提示词"
                : n.sourceAssetId
                  ? "LLM 最终反推"
                  : "LLM 创作结果"}{" "}
              <small>{n.name}</small>
            </label>
            <PromptField
              label="LLM 最终反推"
              value={
                n.description.trim()
                  ? finalDescription(
                      n,
                      p.entities.find((e) => e.id === n.entityId)?.character,
                    )
                  : ""
              }
              onCommit={(description) =>
                useStore
                  .getState()
                  .command(promptUpdate(p, n.id, { description }))
              }
              placeholder="LLM 完成后直接显示结果，在这里编辑。"
            />
            <input
              aria-label="最终保留标签"
              className="final-tags"
              key={n.tags.join(",")}
              defaultValue={n.tags.join(", ")}
              placeholder="最终保留标签 · 逗号分隔"
              onBlur={(e) => {
                const tags = parseTags(e.target.value);
                if (JSON.stringify(tags) !== JSON.stringify(n.tags))
                  useStore.getState().command(promptUpdate(p, n.id, { tags }));
              }}
            />
          </section>
        </div>
      ) : (
        <div className="result-empty">
          点击画布或缩略图，查看和编辑该图的 WD14 与最终反推。
        </div>
      )}
    </div>
  );
}
