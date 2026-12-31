import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Pause, Play, Square, X } from "lucide-react";
import type { ImportSummary } from "../../shared/imports";
import { useStore } from "../core/store";

export function useFolderImport() {
  const projectId = useStore((s) => s.project.id);
  const [job, setJob] = useState<ImportSummary | null>(null),
    [error, setError] = useState(""),
    [pending, setPending] = useState(false);
  const cursor = useRef({ id: "", offset: 0 }),
    queue = useRef(Promise.resolve());
  const reconcile = async (current: ImportSummary | null) => {
    if (useStore.getState().project.id !== projectId) return;
    if (current) {
      const state=useStore.getState().project.folderCheckpoint;
      if (cursor.current.id !== current.id)
        cursor.current = { id: current.id, offset: state?.id===current.id?state.assetOffset??0:0 };
      let dirOffset=state?.id===current.id?state.offset:0;
      while (current.imported > cursor.current.offset || (current.directories??0)>dirOffset) {
        const page = await window.desktop.folderPage(
          current.id,
          cursor.current.offset, dirOffset,
        );
        if (useStore.getState().project.id !== projectId) return;
        const existing = new Set(
          useStore.getState().project.assets.map((a) => a.id),
        );
        const assets = page.assets.filter((a) => !existing.has(a.id));
        const nextFolder=page.nextFolder??dirOffset;
        if (page.next <= cursor.current.offset && dirOffset===nextFolder) break;
        if(!useStore.getState().batch([
          ...(assets.length ? [{kind:"add" as const,assets,nodes:[]}] : []),
          {kind:"asset-folder-import",job:current.id,offset:nextFolder,assetOffset:page.next,folders:page.folders??[]}
        ]))throw Error("素材和目录未能归档，导入记录仍保留");
        dirOffset=nextFolder;
        cursor.current.offset = page.next;
      }
    }
    setJob(current);
  };
  const serial = (fn: () => Promise<void>) => {
    const task = queue.current.then(fn);
    queue.current = task.catch(() => {});
    return task;
  };
  useEffect(() => {
    let disposed = false,
      timer: ReturnType<typeof setTimeout>;
    cursor.current = { id: "", offset: 0 };
    setJob(null);
    setError("");
    const poll = async () => {
      try {
        await serial(async () => {
          if (!disposed)
            await reconcile(await window.desktop.folderStatus(projectId));
        });
      } catch (e) {
        if (!disposed) setError(String(e));
      }
      if (!disposed) timer = setTimeout(() => void poll(), 600);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [projectId]);
  const act = async (fn: () => Promise<ImportSummary | null>) => {
    setPending(true);
    setError("");
    try {
      await serial(async () => {
        // Drain the previous checkpoint before a new explicit import can replace it.
        await reconcile(await window.desktop.folderStatus(projectId));
        await reconcile(await fn());
      });
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  };
  const active = !!job && ["scanning", "importing"].includes(job.phase);
  return {
    job,
    error,
    pending,
    active,
    start: () => act(() => window.desktop.importFolders(projectId)),
    pause: () => act(() => window.desktop.folderPause()),
    resume: () =>
      job ? act(() => window.desktop.folderResume(job.id)) : Promise.resolve(),
    cancel: () =>
      job ? act(() => window.desktop.folderCancel(job.id)) : Promise.resolve(),
  };
}
export function FolderImportStatus({
  control,
}: {
  control: ReturnType<typeof useFolderImport>;
}) {
  const { job, error, pending, active } = control;
  const [dismissed, setDismissed] = useState(""),
    [expanded, setExpanded] = useState(false);
  if (!job && !error) return null;
  if (job?.id === dismissed && !active && !error) return null;
  const terminal = !!job && ["completed", "cancelled"].includes(job.phase);
  const label = job
    ? {
        scanning: "扫描目录",
        importing: "正在导入",
        paused: "已暂停",
        completed: "导入完成",
        cancelled: "已终止",
        failed: "导入中断",
      }[job.phase]
    : "导入失败";
  return (
    <div className="folder-status" data-testid="folder-progress">
      <div className="folder-status-line">
        <button
          className="import-detail-toggle"
          aria-label="导入详情"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <ChevronDown
            size={12}
            style={{ transform: expanded ? "rotate(180deg)" : undefined }}
          />
        </button>
        <span className={active ? "status-dot" : ""} />
        <strong>{label}</strong>
        {job && (
          <span
            className="import-count"
            title={`${job.imported} 张已归档；${job.processed} 张已处理；${job.errorCount} 项读取失败`}
          >
            {job.imported.toLocaleString()}
            <i> / {job.found.toLocaleString()}</i>
          </span>
        )}
        {!terminal && job && (
          <>
            <button
              className="icon-button"
              title={active ? "暂停导入" : "继续导入"}
              aria-label={active ? "暂停导入" : "继续导入"}
              disabled={pending}
              onClick={() => void (active ? control.pause() : control.resume())}
            >
              {active ? <Pause size={13} /> : <Play size={13} />}
            </button>
            <button
              className="icon-button stop-import"
              title="终止导入，保留已归档素材"
              aria-label="终止导入"
              disabled={pending}
              onClick={() => void control.cancel()}
            >
              <Square size={11} />
            </button>
          </>
        )}
        {terminal && (
          <>
            <Check size={12} />
            <button
              className="icon-button"
              aria-label="收起导入状态"
              onClick={() => setDismissed(job.id)}
            >
              <X size={12} />
            </button>
          </>
        )}
      </div>
      {job && !terminal && (
        <progress
          value={job.phase === "scanning" ? undefined : job.processed}
          max={Math.max(1, job.found)}
        />
      )}
      {(expanded || error) && (
        <div className="folder-status-details">
          <p>
            {pending
              ? "正在收尾当前操作…"
              : job?.current || job?.roots.join("\n")}
          </p>
          {job?.phase === "cancelled" && (
            <p>已导入素材保留；剩余文件未处理。</p>
          )}
          {job?.limited && (
            <p>已达到 20,000 张或 100,000 个目录上限，请拆分目录。</p>
          )}
          {job?.errorCount ? (
            <pre>
              {job.errorCount} 项失败：{job.errors.join("\n")}
            </pre>
          ) : null}
          {error && <p className="import-error">{error}</p>}
        </div>
      )}
    </div>
  );
}
