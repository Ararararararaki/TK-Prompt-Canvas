import { useRef, useState } from "react";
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

export function ReleaseNotes({ version }: { version: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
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
        title={unread ? "查看新版变化" : "查看历史版本"}
      >
        {unread && (
          <span className="release-unread" role="img" aria-label="未读" />
        )}
        更新日志 <span>v{version}</span>
      </button>
      <dialog
        ref={dialog}
        className="release-notes"
        aria-labelledby="release-heading"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="release-head">
          <h2 id="release-heading">更新日志</h2>
          <button
            aria-label="关闭更新日志"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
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
