import { useEffect, useState } from "react";
import { Copy, Gauge, ShieldCheck, Plug, History } from "lucide-react";
import type { AgentAudit, AgentPolicy } from "../../shared/agent";
import { useStore } from "../core/store";

const statusLabel: Record<AgentAudit["status"], string> = {
  applied: "已应用",
  preview: "仅预检",
  failed: "失败",
};

/** 直接执行授权 + MCP 接入 + 审计。授权只存在于本次运行，不写入配置。 */
export default function AgentPolicyPanel({
  policy,
  online,
  onChange,
}: {
  policy: (AgentPolicy & { bridge: boolean }) | null;
  online: boolean;
  onChange: (patch: Partial<AgentPolicy>) => Promise<void>;
}) {
  const [optimistic, setOptimistic] = useState<Partial<AgentPolicy>>({}),
    [audits, setAudits] = useState<AgentAudit[]>([]),
    [mcp, setMcp] = useState<{ json: string; dsh: string } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const list = await window.desktop.agentAudit(8);
        if (alive) setAudits(list);
      } catch (e) {
        if (alive) setError(String(e));
      }
    };
    void load();
    const timer = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  const copy = async (text: string, note: string) => {
      await window.desktop.copyText(text);
      useStore.getState().notify(note);
    },
    // 开关先本地生效再等主进程确认，避免授权点击有 1 秒延迟。
    view = { ...policy, ...optimistic },
    toggle = (patch: Partial<AgentPolicy>) => {
      setOptimistic((v) => ({ ...v, ...patch }));
      void onChange(patch).finally(() => setOptimistic({}));
    },
    direct = !!view.direct;
  const checked = (key: keyof AgentPolicy) => !!view[key];
  return (
    <div className="agent-policy" data-testid="agent-policy">
      <h4>
        <Gauge size={13} /> 直接执行
      </h4>
      <label className="switch">
        <input
          type="checkbox"
          data-testid="agent-direct"
          checked={direct}
          disabled={!view.bridge}
          onChange={(e) => toggle({ direct: e.target.checked })}
        />
        <span>
          允许 Agent 直接改画布
          <small>
            {policy?.bridge
              ? "关闭时只生成待审计划；打开后每次调用仍是一次可撤销操作。"
              : "桌面渲染桥未就绪，仅能生成计划。"}
          </small>
        </span>
      </label>
      <div className={direct ? "agent-policy-grid" : "agent-policy-grid off"}>
        <label>
          <input
            type="checkbox"
            checked={checked("allowDelete")}
            onChange={(e) => toggle({ allowDelete: e.target.checked })}
          />
          删除对象
        </label>
        <label>
          <input
            type="checkbox"
            checked={checked("allowCanvasResize")}
            onChange={(e) => toggle({ allowCanvasResize: e.target.checked })}
          />
          改画布尺寸
        </label>
        <label>
          <input
            type="checkbox"
            checked={checked("allowPromptWrite")}
            onChange={(e) => toggle({ allowPromptWrite: e.target.checked })}
          />
          写提示词及舞台
        </label>
        <label>
          <input
            type="checkbox"
            checked={checked("allowStageRun")}
            onChange={(e) => toggle({ allowStageRun: e.target.checked })}
          />
          允许舞台调用模型出词（需直接执行，可能计费）
        </label>
      </div>
      <p className="hint">
        <ShieldCheck size={12} />{" "}
        授权随本次运行失效；生成配置与项目名称始终禁止由 Agent 修改。
      </p>
      <h4>
        <Plug size={13} /> MCP 接入
      </h4>
      <div className="ai-actions">
        <button
          disabled={!online}
          onClick={() =>
            void (async () => {
              try {
                const info = await window.desktop.agentMcp();
                setMcp(info);
                await copy(info.json, "MCP 客户端配置已复制");
              } catch (e) {
                setError(String(e));
              }
            })()
          }
        >
          <Copy size={12} /> 复制 MCP 配置
        </button>
        <button
          disabled={!online}
          onClick={() =>
            void (async () => {
              try {
                const info = await window.desktop.agentMcp();
                setMcp(info);
                await copy(info.dsh, "DSH profile 片段已复制");
              } catch (e) {
                setError(String(e));
              }
            })()
          }
        >
          <Copy size={12} /> 复制 DSH 片段
        </button>
      </div>
      {mcp ? (
        <details>
          <summary>查看注册片段</summary>
          <pre>{mcp.json}</pre>
        </details>
      ) : (
        <p className="hint">
          启动 API 后可一键复制 stdio
          服务器配置（本机自动发现，重开后无需重配）。
        </p>
      )}
      <h4>
        <History size={13} /> 最近执行
      </h4>
      {audits.length ? (
        <ul className="agent-audit">
          {audits.map((entry) => (
            <li key={entry.id} className={entry.status}>
              <strong>{entry.summary}</strong>
              <small>
                {new Date(entry.at).toLocaleTimeString()} ·{" "}
                {statusLabel[entry.status] ?? entry.status} ·{" "}
                {entry.commands.length} 条 · {entry.transport.toUpperCase()}
              </small>
              <code>{entry.revisionBefore.slice(0, 12)}</code>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">还没有 Agent 执行记录。</p>
      )}
      {error && (
        <div className="ai-message error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
