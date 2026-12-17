import { useState } from "react";
import {
  readLoraTags,
  copyLoraTags,
  type LoraItem,
  type LoraLibrary,
} from "../../shared/loras";

export function LoraPaste({
  library,
  stack,
  change,
}: {
  library?: LoraLibrary;
  stack: LoraItem[];
  change: (v: LoraItem[]) => void;
}) {
  const [draft, set] = useState<string | null>(null),
    [append, mode] = useState(false),
    [notice, status] = useState(""),
    [previous, undo] = useState<LoraItem[]>();
  const text = draft ?? copyLoraTags(stack);
  function apply(raw: string) {
    const { items, problems } = readLoraTags(raw, library?.resources ?? []);
    const next = append ? [...stack] : [];
    for (const v of items) {
      const i = next.findIndex((x) => x.path === v.path);
      if (i >= 0) next[i] = v;
      else next.push(v);
    }
    if (next.length > 64) {
      set(raw);
      status("合计超过 64 项，未修改列表");
      return;
    }
    if (items.length) {
      undo(stack);
      change(next);
      set(null);
    } else set(raw);
    status(
      [
        items.length
          ? "已读取 " +
            items.length +
            " 项，启用 " +
            items.filter((v) => v.enabled).length +
            " 项"
          : "未修改列表",
        ...problems,
      ].join(" · "),
    );
  }
  return (
    <div className="sl-paste">
      <textarea
        aria-label="LoRA 快捷读取"
        rows={2}
        value={text}
        disabled={!library}
        placeholder="粘贴 <lora:名称:权重> 自动替换列表，0 为停用"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(e.target.value)}
        onPaste={(e) => {
          const raw = e.clipboardData.getData("text/plain");
          e.preventDefault();
          e.stopPropagation();
          apply(raw);
        }}
      />
      <div>
        <label title="关闭时整串替换，开启后同名更新、其他追加">
          <input
            type="checkbox"
            checked={append}
            onChange={(e) => mode(e.target.checked)}
          />
          追加 / 更新同名
        </label>
        {draft !== null && (
          <>
            <button onClick={() => apply(text)}>读取输入</button>
            <button onClick={() => set(null)}>取消编辑</button>
          </>
        )}
        <button
          disabled={!stack.length}
          onClick={() =>
            window.desktop
              .copyText(copyLoraTags(stack))
              .then(() => status("已复制，停用项权重为 0"))
              .catch((e) => status(String(e)))
          }
        >
          复制标签
        </button>
        {previous && (
          <button
            onClick={() => {
              change(previous);
              undo(undefined);
              set(null);
              status("已恢复导入前的列表");
            }}
          >
            撤销导入
          </button>
        )}
        <small>{append ? "粘贴后合并" : "粘贴即替换"} · 0 停用</small>
      </div>
      {notice && <small role="status">{notice}</small>}
    </div>
  );
}
