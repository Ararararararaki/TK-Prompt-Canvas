import { useEffect, useRef, useState } from "react";
import type { UpdateStatus } from "../../shared/bridge";
import { X } from "lucide-react";
import log from "../../CHANGELOG.md?raw";
import "./release-notes.css";

const releases = log
  .split(/^## /m)
  .slice(1)
  .map((entry) => {
    const [heading, ...changes] = entry.trim().split(/^- /m);
    const [tag, date] = heading.trim().split(" · ");
    return { tag, date, changes: changes.map((change) => change.trim()) };
  });
const key = "tk-release-notes-read";
const autoKey = "tk-check-on-notes";

function UpdatePanel() {
  const [auto, setAuto] = useState(
    () => localStorage.getItem(autoKey) !== "off",
  );
  const [status, setStatus] = useState<UpdateStatus>();
  const sequence = useRef(0);
  async function request(action: Parameters<typeof window.desktop.update>[0]) {
    const ticket = ++sequence.current;
    try {
      const result = await window.desktop.update(action);
      if (ticket === sequence.current) setStatus(result);
    } catch {
      setStatus({
        phase: "error",
        portable: false,
        message: "更新服务暂不可用，请重试。",
      });
    }
  }
  useEffect(() => {
    void request(auto ? "check" : "status");
  }, []);
  useEffect(() => {
    if (!status) return;
    if (auto && status.phase === "idle") void request("check");
    if (
      ["checking", "downloading", "extracting", "closing"].includes(
        status.phase,
      )
    ) {
      const id = setTimeout(() => void request("status"), 450);
      return () => clearTimeout(id);
    }
  }, [status, auto]);
  if (!status) return null;
  const { phase, progress, message, notes } = status;
  const available = phase === "available" && status.portable;
  return (
    <section className="tk-update">
      <div>
        <span role="status">
          {message}
          {progress != null && " " + progress + "%"}
        </span>
        {phase === "checking" || phase === "downloading" ? (
          <button onClick={() => request("cancel")}>取消</button>
        ) : (
          phase !== "extracting" &&
          phase !== "closing" && (
            <>
              <button onClick={() => request("check")}>
                {phase === "error" ? "重试" : "检查更新"}
              </button>
              {available && (
                <button
                  className="tk-install"
                  onClick={() => request("install")}
                >
                  一键更新并重启
                </button>
              )}
            </>
          )
        )}
      </div>
      {progress != null && <progress value={progress} max={100} />}
      {available && (
        <p>
          请等待任务结束。更新到公开版会保存项目并重启，定制功能不会合并。旧程序备份到
          TK-Update-*/previous。
        </p>
      )}
      {notes && <pre>{notes}</pre>}
      <label>
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => {
            setAuto(e.target.checked);
            localStorage.setItem(autoKey, e.target.checked ? "on" : "off");
          }}
        />
        打开此窗口时检查 GitHub 稳定版
      </label>
    </section>
  );
}

export function ReleaseNotes({ version }: { version: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(false);
  const [unread, setUnread] = useState(() => {
    try {
      return localStorage.getItem(key) !== version;
    } catch {
      return true;
    }
  });
  function open() {
    const el = dialog.current;
    if (!el) return;
    el.querySelectorAll("details").forEach(
      (row, index) => (row.open = index === 0),
    );
    el.showModal();
    setVisible(true);
    el.querySelector(".release-list")?.scrollTo(0, 0);
    setUnread(false);
    try {
      localStorage.setItem(key, version);
    } catch {
      /* Restricted storage still allows reading. */
    }
  }
  return (
    <>
      <button
        className="release-trigger"
        aria-haspopup="dialog"
        onClick={open}
        title="检查更新、下载新版或查看历史版本"
      >
        {unread && (
          <span className="release-unread" role="img" aria-label="未读" />
        )}
        更新日志 / 检查更新 <span>v{version}</span>
      </button>
      <dialog
        ref={dialog}
        onClose={() => setVisible(false)}
        className="release-notes"
        aria-labelledby="release-heading"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="release-head">
          <h2 id="release-heading">更新日志 · v{version}</h2>
          <button
            aria-label="关闭更新日志"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        {visible && <UpdatePanel />}
        <div className="release-list">
          {releases.map(({ tag, date, changes }) => (
            <details key={tag}>
              <summary>
                {tag} {tag === "v" + version && <span>当前版本</span>}
                <time>{date}</time>
              </summary>
              <ul>
                {changes.map((change) => {
                  const i = change.indexOf("：");
                  return (
                    <li key={change}>
                      <b>{change.slice(0, i)}</b>
                      <span>{change.slice(i + 1)}</span>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
        </div>
      </dialog>
    </>
  );
}
