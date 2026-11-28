import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Workflow,
  AlertCircle,
  Square,
} from "lucide-react";
import { useStore } from "../core/store";
import { useAi } from "../core/ai";
import { compileScene } from "../../shared/moss/adapter";
import CanvasPromptView, { copyCompleteMoss } from "./CanvasPromptView";
import ViewportPopover from "./ViewportPopover";

export default function PromptDock({
  onGeneration,
}: {
  onAiSettings: () => void;
  onGeneration: () => void;
  onAgentReview: (id: string) => void;
}) {
  const p = useStore((s) => s.project),
    ready = useStore((s) => s.ready),
    config = useAi((s) => s.config),
    dirty = useAi((s) => s.dirty),
    jobs = useAi((s) => s.jobs),
    error = useAi((s) => s.error);
  const [tab, setTab] = useState("image"),
    [details, setDetails] = useState(false),
    [message, setMessage] = useState("");
  const issueTrigger = useRef<HTMLButtonElement>(null);
  const closeDetails = useCallback(() => setDetails(false), []);
  const expanded = !!p.workspace.dock;
  const relevant = jobs.filter((j) => j.projectId === p.id),
    running = relevant.filter((j) => ["queued", "running"].includes(j.status));
  const latest = relevant[0],
    result = compileScene(p, { clip: true });
  const failures = latest?.failures ?? [],
    // 自动修正过的输出不是失败：单独列出来，让用户知道「东西还在，只是被改过」。
    warnings = latest?.warnings ?? [],
    issues = result.issues.filter((issue) => issue.code !== "empty-output");
  const problemCount =
    failures.length + issues.length + (error || message ? 1 : 0);
  useEffect(() => {
    if (!ready) return;
    const poll = () =>
      void useAi
        .getState()
        .poll()
        .catch((e) => setMessage(String(e)));
    void useAi
      .getState()
      .initialize()
      .catch((e) => setMessage(String(e)));
    const timer = setInterval(poll, 1000);
    return () => clearInterval(timer);
  }, [ready]);
  useEffect(() => {
    if (!dirty || !config) return;
    const timer = setTimeout(
      () =>
        void useAi
          .getState()
          .save()
          .catch((e) => setMessage(String(e))),
      600,
    );
    return () => clearTimeout(timer);
  }, [config, dirty]);
  useEffect(() => {
    const show = () => {
      setTab("image");
      const s = useStore.getState();
      s.workspace({ dock: Math.max(250, s.project.workspace.dock) });
    };
    window.addEventListener("prompt:results", show);
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDetails(false);
    };
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("prompt:results", show);
      window.removeEventListener("keydown", close);
    };
  }, []);
  const open = (next: string) => {
    setTab(next);
    if (!expanded) useStore.getState().workspace({ dock: 280 });
  };
  return (
    <section
      className={`prompt-dock results-dock ${expanded ? "expanded" : "collapsed"}`}
      data-testid="prompt-workbench"
    >
      <header className="results-toolbar">
        <button
          className="results-toggle"
          aria-label="展开或收起提示词工作台"
          aria-expanded={expanded}
          onClick={() =>
            useStore.getState().workspace({ dock: expanded ? 0 : 280 })
          }
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          提示词结果
        </button>
        <button
          className={tab === "image" ? "active" : ""}
          aria-pressed={tab === "image"}
          onClick={() => open("image")}
        >
          图片结果
        </button>
        <button
          className={tab === "complete" ? "active" : ""}
          aria-pressed={tab === "complete"}
          onClick={() => open("complete")}
        >
          完整提示词
        </button>
        <span className="result-progress" role="status">
          {running.length
            ? `反推中 ${running.reduce((v, j) => v + j.done, 0)}/${running.reduce((v, j) => v + j.total, 0)}`
            : [
                `${result.draft.items.length} 个输出区域`,
                result.draftNodeIds.length
                  ? `${result.draftNodeIds.length} 个草稿`
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")}
        </span>
        {!!running.length && (
          <button
            aria-label="取消反推任务"
            onClick={() =>
              void Promise.all(
                running.map((j) => useAi.getState().cancel(j.id)),
              )
            }
          >
            <Square size={11} />
          </button>
        )}
        {!!problemCount && (
          <button
            className="issue-toggle"
            ref={issueTrigger}
            aria-label="查看结果问题详情"
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            <AlertCircle size={12} />
            {problemCount}
          </button>
        )}
        {!!warnings.length && (
          <button
            className="issue-toggle warning-toggle"
            aria-label="查看自动修正提示"
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            <AlertCircle size={12} />
            {warnings.length}
          </button>
        )}
        <button onClick={() => void copyCompleteMoss()} className="copy-moss">
          <Copy size={13} />
          复制完整 MOSS
        </button>
        <button
          onClick={() => {
            if (p.generation.positiveMode !== "moss")
              useStore.getState().command({
                kind: "generation",
                patch: { positiveMode: "moss" },
              });
            onGeneration();
          }}
        >
          <Workflow size={13} />
          生图工作流
        </button>
      </header>
      {expanded && <CanvasPromptView regional={tab === "complete"} />}
      {details && (
        <ViewportPopover anchor={issueTrigger} onClose={closeDetails}>
          <strong>
            结果问题 <button onClick={() => setDetails(false)}>关闭</button>
          </strong>
          {(error || message) && <p>{error || message}</p>}
          {failures.map((f) => (
            <p key={f.nodeId ?? f.assetId}>
              {p.assets.find((a) => a.id === f.assetId)?.name ??
                p.nodes.find((n) => n.id === f.nodeId)?.name ??
                "区域"}
              ：{f.error}
            </p>
          ))}
          {!!warnings.length && (
            <>
              <strong>已自动修正（内容仍可用于画布）</strong>
              {warnings.map((w, index) => (
                <p key={`w${index}`} className="result-warning">
                  {w}
                </p>
              ))}
            </>
          )}
          {issues.map((i, index) => (
            <button
              key={index}
              onClick={() => {
                if (i.nodeIds.length) useStore.getState().select(i.nodeIds);
                setDetails(false);
              }}
            >
              {i.level === "warning" ? "提示：" : "需处理："}
              {i.message}
            </button>
          ))}
          {!!failures.length && latest && (
            <button
              onClick={() => {
                const ids =
                  latest.requests
                    ?.filter((r) =>
                      failures.some((f) =>
                        f.nodeId
                          ? r.nodeIds.includes(f.nodeId)
                          : f.assetId === r.assetId,
                      ),
                    )
                    .flatMap((r) => r.nodeIds) ?? [];
                void useAi
                  .getState()
                  .start(latest.kind, ids, latest.task, latest.options)
                  .catch(() => {});
                setDetails(false);
              }}
            >
              重新反推失败图片
            </button>
          )}
        </ViewportPopover>
      )}
    </section>
  );
}
